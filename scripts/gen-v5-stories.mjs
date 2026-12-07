import { mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync, renameSync, existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { parse } from '@babel/parser';
import { toId, storyNameFromExport } from 'storybook/internal/csf';
import { isMainModule } from './lib/is-main-module.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
const directory = path.join(root, 'src/shared/ui/v5/stories');
function walk(folder) {
  return readdirSync(folder, { withFileTypes: true }).flatMap((entry) => entry.isDirectory() ? walk(path.join(folder, entry.name)) : [path.join(folder, entry.name)]);
}
const slug = (value) => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');

/* ------------------------------------------------------------------ *
 * Static play-ness resolution.
 *
 * Storybook's static CSF indexer tags a story `play-fn` only when the
 * exported object literal carries a `play` property it can see. Every
 * generated review story is `{ ...reviewStory(original.X, {...}) }`, a
 * spread of a call, so the indexer reports `tags: []` while
 * review-parameters.js still attaches `play` at runtime. The wrapper must
 * therefore carry a literal `tags` array, and the generator has to know —
 * exactly, never by guessing — whether each original export runs play.
 *
 * The resolver below is an abstract interpreter over the parsed modules.
 * It tracks only the two properties that matter (`play` and `tags`) and
 * fails closed: anything it cannot prove becomes UNKNOWN, and an UNKNOWN
 * play-ness throws naming the file and the export.
 * ------------------------------------------------------------------ */

const UNKNOWN = Symbol('unknown');

const prim = (value) => ({ k: 'prim', value });
const unknown = { k: 'unknown' };
const arrVal = (items) => ({ k: 'arr', items });
const objVal = (play, tags) => ({ k: 'obj', play, tags });
const fnVal = (node, mod) => ({ k: 'fn', node, mod });
const nsVal = (mod) => ({ k: 'ns', mod });

function truthy(value) {
  switch (value.k) {
    case 'obj': case 'fn': case 'arr': case 'ns': return true;
    case 'prim': return value.value;
    default: return UNKNOWN;
  }
}

function mergePlay(a, b) {
  return a === b ? a : UNKNOWN;
}

function mergeTags(a, b) {
  if (a === UNKNOWN || b === UNKNOWN) return UNKNOWN;
  return a.length === b.length && a.every((item, index) => item === b[index]) ? a : UNKNOWN;
}

function merge(left, right) {
  if (left.k !== right.k) return unknown;
  if (left.k === 'obj') return objVal(mergePlay(left.play, right.play), mergeTags(left.tags, right.tags));
  if (left.k === 'prim') return left.value === right.value ? left : unknown;
  if (left.k === 'arr') {
    const items = mergeTags(left.items, right.items);
    return items === UNKNOWN ? unknown : arrVal(items);
  }
  if (left.k === 'fn') return left;
  if (left.k === 'ns') return left.mod === right.mod ? left : unknown;
  return unknown;
}

function tagsOf(value) {
  return value.k === 'arr' ? value.items : UNKNOWN;
}

function keyName(key, computed) {
  if (computed || !key) return null;
  if (key.type === 'Identifier') return key.name;
  if (key.type === 'StringLiteral') return key.value;
  if (key.type === 'NumericLiteral') return String(key.value);
  return null;
}

function memberProp(node) {
  return node.computed
    ? (node.property.type === 'StringLiteral' ? node.property.value : null)
    : keyName(node.property, false);
}

/* ------------------------------ modules ------------------------------ */

const moduleCache = new Map();

function resolveSpecifier(fromFile, specifier) {
  let base = null;
  if (specifier.startsWith('@/')) base = path.join(root, 'src', specifier.slice(2));
  else if (specifier.startsWith('./') || specifier.startsWith('../')) base = path.resolve(path.dirname(fromFile), specifier);
  else return null;
  const candidates = [base, `${base}.js`, `${base}.jsx`, `${base}.mjs`, `${base}.cjs`, path.join(base, 'index.js'), path.join(base, 'index.jsx')];
  return candidates.find((candidate) => existsSync(candidate) && !candidate.endsWith(path.sep)) || null;
}

function loadModule(file) {
  if (moduleCache.has(file)) return moduleCache.get(file);
  const source = readFileSync(file, 'utf8');
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  const mod = { file, ast, decls: new Map(), imports: new Map(), reexports: new Map(), exportAll: [] };
  moduleCache.set(file, mod);
  for (const node of ast.program.body) {
    const statement = node.type === 'ExportNamedDeclaration' && !node.source ? node.declaration : node;
    if (statement?.type === 'VariableDeclaration') {
      for (const declarator of statement.declarations) if (declarator.id.type === 'Identifier') mod.decls.set(declarator.id.name, declarator);
    } else if (statement?.type === 'FunctionDeclaration' || statement?.type === 'ClassDeclaration') {
      if (statement.id) mod.decls.set(statement.id.name, statement);
    } else if (node.type === 'ImportDeclaration') {
      const target = resolveSpecifier(file, node.source.value);
      for (const specifier of node.specifiers) {
        mod.imports.set(specifier.local.name, {
          target,
          imported: specifier.type === 'ImportDefaultSpecifier' ? 'default'
            : specifier.type === 'ImportNamespaceSpecifier' ? '*'
              : (specifier.imported.name ?? specifier.imported.value),
        });
      }
    } else if (node.type === 'ExportAllDeclaration') {
      const target = resolveSpecifier(file, node.source.value);
      if (target) mod.exportAll.push(target);
    } else if (node.type === 'ExportNamedDeclaration' && node.source) {
      const target = resolveSpecifier(file, node.source.value);
      for (const specifier of node.specifiers) {
        mod.reexports.set(specifier.exported.name ?? specifier.exported.value, {
          target,
          imported: specifier.local.name ?? specifier.local.value,
        });
      }
    }
  }
  return mod;
}

function moduleBinding(mod, name) {
  if (mod.decls.has(name)) return { kind: 'decl', node: mod.decls.get(name) };
  if (mod.imports.has(name)) return { kind: 'import', ...mod.imports.get(name) };
  return null;
}

function exportBinding(mod, name) {
  for (const node of mod.ast.program.body) {
    if (node.type !== 'ExportNamedDeclaration' || node.source) continue;
    const declaration = node.declaration;
    if (declaration?.type === 'VariableDeclaration') {
      for (const declarator of declaration.declarations) {
        if (declarator.id.type === 'Identifier' && declarator.id.name === name) return { kind: 'local', node: declarator };
      }
    } else if (declaration?.id?.name === name) {
      return { kind: 'local', node: declaration };
    } else if (!declaration) {
      for (const specifier of node.specifiers) {
        if ((specifier.exported.name ?? specifier.exported.value) === name) {
          return { kind: 'local', node: null, localName: specifier.local.name ?? specifier.local.value };
        }
      }
    }
  }
  if (mod.reexports.has(name)) return { kind: 'reexport', ...mod.reexports.get(name) };
  for (const target of mod.exportAll) {
    if (name === 'default') continue;
    const found = exportBinding(loadModule(target), name);
    if (found) return found;
  }
  return null;
}

/* --------------------------- interpretation -------------------------- */

let budget = 0;
const BUDGET = 400000;
function tick() {
  if (++budget > BUDGET) throw new Error('Static play-ness analysis exceeded its evaluation budget.');
}

function evalDeclNode(mod, node, stack) {
  if (node.type === 'VariableDeclarator') return node.init ? evalExpr(node.init, mod, null, stack) : prim(false);
  if (node.type === 'FunctionDeclaration') return fnVal(node, mod);
  return unknown;
}

function evalModuleBinding(mod, name, stack) {
  const key = `binding:${mod.file}\u0000${name}`;
  if (stack.has(key)) return unknown;
  const binding = moduleBinding(mod, name);
  if (!binding) return unknown;
  stack.add(key);
  let value;
  if (binding.kind === 'decl') value = evalDeclNode(mod, binding.node, stack);
  else value = evalImported(binding.target, binding.imported, stack);
  stack.delete(key);
  return value;
}

function evalImported(target, imported, stack) {
  if (!target) return unknown;
  const mod = loadModule(target);
  if (imported === '*') return nsVal(mod);
  if (imported === 'default') {
    for (const node of mod.ast.program.body) {
      if (node.type !== 'ExportDefaultDeclaration') continue;
      const declaration = node.declaration;
      if (declaration.type === 'Identifier') return evalModuleBinding(mod, declaration.name, stack);
      if (declaration.type === 'ObjectExpression' || declaration.type === 'CallExpression') return evalExpr(declaration, mod, null, stack);
      return unknown;
    }
    return unknown;
  }
  const binding = exportBinding(mod, imported);
  if (!binding) return unknown;
  if (binding.kind === 'local') {
    return binding.node ? evalDeclNode(mod, binding.node, stack) : evalModuleBinding(mod, binding.localName, stack);
  }
  return evalImported(binding.target, binding.imported, stack);
}

function evalObject(node, mod, env, stack) {
  let play = false;
  let tags = [];
  for (const property of node.properties) {
    tick();
    if (property.type === 'SpreadElement') {
      const value = evalExpr(property.argument, mod, env, stack);
      // Spreading a function copies only its own enumerable properties, and a
      // function declaration carries neither `play` nor `tags`.
      if (value.k === 'obj') { play = value.play; tags = value.tags; }
      else if (value.k === 'fn' || value.k === 'prim' || value.k === 'arr') { /* contributes nothing */ }
      else { play = UNKNOWN; tags = UNKNOWN; }
      continue;
    }
    const key = keyName(property.key, property.computed);
    if (key === null) { play = UNKNOWN; tags = UNKNOWN; continue; }
    if (property.type === 'ObjectMethod') {
      if (key === 'play') play = property.kind === 'method' ? true : UNKNOWN;
      else if (key === 'tags') tags = UNKNOWN;
      continue;
    }
    if (property.type !== 'ObjectProperty') { play = UNKNOWN; tags = UNKNOWN; continue; }
    if (key === 'play') play = truthy(evalExpr(property.value, mod, env, stack));
    else if (key === 'tags') tags = tagsOf(evalExpr(property.value, mod, env, stack));
  }
  return objVal(play, tags);
}

function evalMember(node, mod, env, stack) {
  const prop = memberProp(node);
  const target = evalExpr(node.object, mod, env, stack);
  if (target.k === 'ns') return prop === null ? unknown : evalImported(target.mod, prop, stack);
  if (target.k === 'obj') {
    if (prop === 'play') return target.play === UNKNOWN ? unknown : prim(target.play);
    if (prop === 'tags') return target.tags === UNKNOWN ? unknown : arrVal(target.tags);
  }
  return unknown;
}

function evalCall(node, mod, env, stack) {
  if (node.arguments.some((argument) => argument.type === 'SpreadElement')) return unknown;
  let callee = node.callee;
  while (callee.type === 'ParenthesizedExpression') callee = callee.expression;
  let fn = null;
  if (callee.type === 'ArrowFunctionExpression' || callee.type === 'FunctionExpression') fn = fnVal(callee, mod);
  else if (callee.type === 'Identifier') {
    const value = env?.has(callee.name) ? env.get(callee.name) : evalModuleBinding(mod, callee.name, stack);
    if (value.k === 'fn') fn = value;
  } else if (callee.type === 'MemberExpression') {
    const prop = memberProp(callee);
    const target = evalExpr(callee.object, mod, env, stack);
    if (target.k === 'ns' && prop !== null) {
      const value = evalImported(target.mod, prop, stack);
      if (value.k === 'fn') fn = value;
    }
  }
  if (!fn || !fn.node) return unknown;
  return callFunction(fn, node.arguments, mod, env, stack);
}

function evalExpr(node, mod, env, stack) {
  tick();
  if (!node) return prim(false);
  switch (node.type) {
    case 'ObjectExpression': return evalObject(node, mod, env, stack);
    case 'ArrayExpression': {
      const items = [];
      for (const element of node.elements) {
        if (!element || element.type !== 'StringLiteral') return arrVal(UNKNOWN);
        items.push(element.value);
      }
      return arrVal(items);
    }
    case 'ArrowFunctionExpression': case 'FunctionExpression': return fnVal(node, mod);
    case 'StringLiteral': return prim(node.value.length > 0);
    case 'NumericLiteral': return prim(Boolean(node.value));
    case 'BooleanLiteral': return prim(node.value);
    case 'NullLiteral': return prim(false);
    case 'RegExpLiteral': return prim(true);
    case 'TemplateLiteral': return prim(node.quasis.some((quasi) => quasi.value.cooked));
    case 'Identifier':
      if (node.name === 'undefined') return prim(false);
      if (env?.has(node.name)) return env.get(node.name);
      return evalModuleBinding(mod, node.name, stack);
    case 'CallExpression': case 'OptionalCallExpression': return evalCall(node, mod, env, stack);
    case 'MemberExpression': case 'OptionalMemberExpression': return evalMember(node, mod, env, stack);
    case 'ConditionalExpression': {
      const test = truthy(evalExpr(node.test, mod, env, stack));
      if (test === true) return evalExpr(node.consequent, mod, env, stack);
      if (test === false) return evalExpr(node.alternate, mod, env, stack);
      return merge(evalExpr(node.consequent, mod, env, stack), evalExpr(node.alternate, mod, env, stack));
    }
    case 'LogicalExpression': {
      const left = evalExpr(node.left, mod, env, stack);
      const leftTruth = truthy(left);
      if (node.operator === '&&') {
        if (leftTruth === false) return left;
        if (leftTruth === true) return evalExpr(node.right, mod, env, stack);
        return merge(left, evalExpr(node.right, mod, env, stack));
      }
      if (node.operator === '||') {
        if (leftTruth === true) return left;
        if (leftTruth === false) return evalExpr(node.right, mod, env, stack);
        return merge(left, evalExpr(node.right, mod, env, stack));
      }
      if (node.operator === '??') return merge(left, evalExpr(node.right, mod, env, stack));
      return unknown;
    }
    case 'UnaryExpression': {
      if (node.operator === '!') {
        const value = truthy(evalExpr(node.argument, mod, env, stack));
        return value === UNKNOWN ? unknown : prim(!value);
      }
      if (node.operator === 'void') return prim(false);
      if (node.operator === 'typeof') return prim(true);
      return unknown;
    }
    case 'SequenceExpression': return evalExpr(node.expressions.at(-1), mod, env, stack);
    case 'ParenthesizedExpression': case 'TSAsExpression': case 'TSSatisfiesExpression': case 'TSNonNullExpression':
      return evalExpr(node.expression, mod, env, stack);
    default: return unknown;
  }
}

function bindPatternValue(pattern, value, env) {
  if (!pattern) return;
  switch (pattern.type) {
    case 'Identifier': env.set(pattern.name, value); return;
    case 'AssignmentPattern': bindPatternValue(pattern.left, value, env); return;
    case 'ObjectPattern': {
      for (const property of pattern.properties) {
        if (property.type === 'RestElement') { bindPatternValue(property.argument, unknown, env); continue; }
        const key = keyName(property.key, property.computed);
        let sub = unknown;
        if (value.k === 'obj' && key === 'play') sub = value.play === UNKNOWN ? unknown : prim(value.play);
        else if (value.k === 'obj' && key === 'tags') sub = value.tags === UNKNOWN ? unknown : arrVal(value.tags);
        bindPatternValue(property.value, sub, env);
      }
      return;
    }
    case 'ArrayPattern': for (const element of pattern.elements) bindPatternValue(element, unknown, env); return;
    case 'RestElement': bindPatternValue(pattern.argument, unknown, env); return;
    default: return;
  }
}

function bindParameter(pattern, argumentNode, callerMod, callerEnv, fnMod, env, stack) {
  if (pattern.type === 'AssignmentPattern') {
    if (argumentNode) bindParameter(pattern.left, argumentNode, callerMod, callerEnv, fnMod, env, stack);
    else bindPatternValue(pattern.left, evalExpr(pattern.right, fnMod, env, stack), env);
    return;
  }
  if (argumentNode) bindPatternValue(pattern, evalExpr(argumentNode, callerMod, callerEnv, stack), env);
  else bindPatternValue(pattern, prim(false), env);
}

function subtreeTouchesTracked(node) {
  let hit = false;
  const visit = (current) => {
    if (hit || !current) return;
    if (Array.isArray(current)) { current.forEach(visit); return; }
    // Only Babel AST nodes carry a `type`; scalar child values do not.
    if (!current.type) return;
    if (current.type === 'ArrowFunctionExpression' || current.type === 'FunctionExpression'
      || current.type === 'FunctionDeclaration' || current.type === 'ObjectMethod') return;
    if (current.type === 'ReturnStatement') { hit = true; return; }
    if (current.type === 'AssignmentExpression') {
      const left = current.left;
      if (left.type === 'MemberExpression') {
        const prop = memberProp(left);
        if (prop === null || prop === 'play' || prop === 'tags') { hit = true; return; }
      } else if (left.type === 'Identifier' || left.type === 'ObjectPattern' || left.type === 'ArrayPattern') {
        hit = true;
        return;
      }
    }
    for (const key of Object.keys(current)) {
      if (key === 'loc' || key === 'leadingComments' || key === 'trailingComments') continue;
      visit(current[key]);
    }
  };
  visit(node);
  return hit;
}

function applyAssignment(node, mod, env, stack, state) {
  const left = node.left;
  if (left.type === 'MemberExpression') {
    const prop = memberProp(left);
    if (prop !== 'play' && prop !== 'tags') return;
    const target = evalExpr(left.object, mod, env, stack);
    const value = evalExpr(node.right, mod, env, stack);
    if (target.k === 'obj') {
      if (prop === 'play') target.play = truthy(value);
      else target.tags = tagsOf(value);
      return;
    }
    state.poisoned = true;
    return;
  }
  if (left.type === 'Identifier') {
    const value = evalExpr(node.right, mod, env, stack);
    if (env.has(left.name)) { env.set(left.name, value); return; }
    state.poisoned = true;
    return;
  }
  state.poisoned = true;
}

function applyExpressionStatement(expression, mod, env, stack, state) {
  if (!expression) return;
  if (expression.type === 'SequenceExpression') {
    for (const item of expression.expressions) applyExpressionStatement(item, mod, env, stack, state);
    return;
  }
  if (expression.type === 'AssignmentExpression') applyAssignment(expression, mod, env, stack, state);
  // Any other statement-level expression cannot assign `play` or `tags`.
}

function execStatements(list, mod, env, stack, state) {
  for (const statement of list) {
    if (state.returned) return;
    execStatement(statement, mod, env, stack, state);
  }
}

function execStatement(statement, mod, env, stack, state) {
  tick();
  switch (statement.type) {
    case 'VariableDeclaration':
      for (const declarator of statement.declarations) {
        const value = declarator.init ? evalExpr(declarator.init, mod, env, stack) : prim(false);
        bindPatternValue(declarator.id, value, env);
      }
      return;
    case 'ExpressionStatement':
      applyExpressionStatement(statement.expression, mod, env, stack, state);
      return;
    case 'IfStatement': {
      const test = truthy(evalExpr(statement.test, mod, env, stack));
      if (test === true) { execStatement(statement.consequent, mod, env, stack, state); return; }
      if (test === false) { if (statement.alternate) execStatement(statement.alternate, mod, env, stack, state); return; }
      const envA = new Map(env);
      const envB = new Map(env);
      const stateA = { returns: [], returned: false, poisoned: false };
      const stateB = { returns: [], returned: false, poisoned: false };
      execStatement(statement.consequent, mod, envA, stack, stateA);
      if (statement.alternate) execStatement(statement.alternate, mod, envB, stack, stateB);
      for (const key of new Set([...envA.keys(), ...envB.keys()])) {
        env.set(key, merge(envA.get(key) ?? prim(false), envB.get(key) ?? prim(false)));
      }
      state.returns.push(...stateA.returns, ...stateB.returns);
      state.poisoned = state.poisoned || stateA.poisoned || stateB.poisoned;
      state.returned = stateA.returned && stateB.returned;
      return;
    }
    case 'ReturnStatement':
      state.returns.push(evalExpr(statement.argument, mod, env, stack));
      state.returned = true;
      return;
    case 'BlockStatement': execStatements(statement.body, mod, env, stack, state); return;
    case 'FunctionDeclaration': if (statement.id) env.set(statement.id.name, fnVal(statement, mod)); return;
    case 'ClassDeclaration': if (statement.id) env.set(statement.id.name, unknown); return;
    case 'EmptyStatement': case 'ThrowStatement': return;
    case 'ImportDeclaration': case 'ExportNamedDeclaration': case 'ExportDefaultDeclaration': case 'ExportAllDeclaration': return;
    default:
      if (subtreeTouchesTracked(statement)) state.poisoned = true;
      return;
  }
}

function callFunction(fn, args, callerMod, callerEnv, stack) {
  const key = `call:${fn.mod.file}\u0000${fn.node.start}`;
  if (stack.has(key)) return unknown;
  stack.add(key);
  const env = new Map();
  const params = fn.node.params;
  for (let index = 0; index < params.length; index++) {
    bindParameter(params[index], index < args.length ? args[index] : null, callerMod, callerEnv, fn.mod, env, stack);
  }
  const state = { returns: [], returned: false, poisoned: false };
  if (fn.node.body.type === 'BlockStatement') execStatements(fn.node.body.body, fn.mod, env, stack, state);
  else state.returns.push(evalExpr(fn.node.body, fn.mod, env, stack));
  stack.delete(key);
  if (state.poisoned) return unknown;
  if (!state.returns.length) return prim(false);
  return state.returns.reduce(merge);
}

function defaultExportTags(mod) {
  for (const node of mod.ast.program.body) {
    if (node.type !== 'ExportDefaultDeclaration') continue;
    const declaration = node.declaration;
    const value = declaration.type === 'Identifier'
      ? evalModuleBinding(mod, declaration.name, new Set())
      : evalExpr(declaration, mod, null, new Set());
    return value.k === 'obj' ? value.tags : UNKNOWN;
  }
  return null;
}

/**
 * Resolve the review tags a single original export must carry on its wrapper.
 * Throws when play-ness or an original story-level `tags` literal cannot be
 * proven statically.
 */
export function resolveReviewTags(file, exportName) {
  const relative = path.relative(root, file);
  const mod = loadModule(file);
  const binding = exportBinding(mod, exportName);
  if (!binding) throw new Error(`Cannot resolve export ${exportName} in ${relative}`);
  budget = 0;
  const stack = new Set();
  const value = binding.kind === 'local'
    ? (binding.node ? evalDeclNode(mod, binding.node, stack) : evalModuleBinding(mod, binding.localName, stack))
    : evalImported(binding.target, binding.imported, stack);
  if (value.k === 'unknown') throw new Error(`Cannot prove play-ness for ${exportName} in ${relative}`);
  if (value.k === 'obj') {
    if (value.play === UNKNOWN) throw new Error(`Cannot prove play-ness for ${exportName} in ${relative}`);
    if (value.tags === UNKNOWN) throw new Error(`Cannot prove the story-level tags of ${exportName} in ${relative}`);
    const tags = [...value.tags];
    if (value.play && !tags.includes('play-fn')) tags.push('play-fn');
    return { play: value.play, tags };
  }
  // A function, primitive or array export spreads to an object with no own
  // `play`, so reviewStory attaches nothing at runtime.
  return { play: false, tags: [] };
}

function metaPlayFnLocation(file) {
  const relative = path.relative(root, file);
  const mod = loadModule(file);
  const tags = defaultExportTags(mod);
  if (tags === null || tags === UNKNOWN || !tags.includes('play-fn')) return null;
  for (const node of mod.ast.program.body) {
    if (node.type !== 'ExportDefaultDeclaration') continue;
    return { relative, line: node.loc?.start?.line ?? 0 };
  }
  return { relative, line: 0 };
}

/**
 * Resolve the review tags for every named export of one original story file.
 * A meta-level `tags: ["play-fn"]` is an author expectation, not evidence: when
 * the file declares it but an export resolves to no play function, that is a
 * contradiction and the generator fails closed instead of guessing.
 */
export function resolveReviewTagsForFile(file, names) {
  const metaPlayFn = metaPlayFnLocation(file);
  return names.map((name) => {
    const tags = resolveReviewTags(file, name);
    if (metaPlayFn && !tags.play) {
      throw new Error(`${metaPlayFn.relative}:${metaPlayFn.line} declares meta tags ["play-fn"] but export ${name} resolves to no play function.`);
    }
    return { name, ...tags };
  });
}

function exportNames(source) {
  const ast = parse(source, { sourceType: 'module', plugins: ['jsx'] });
  return ast.program.body.filter((node) => node.type === 'ExportNamedDeclaration')
    .flatMap((node) => node.declaration?.type === 'VariableDeclaration' ? node.declaration.declarations.map((declaration) => declaration.id.name) : node.declaration?.id ? [node.declaration.id.name] : node.specifiers.map((specifier) => specifier.exported.name));
}

function sourceStoryFiles() {
  return [
    ...walk(path.join(root, 'src/app')).filter((file) => /\.stories\.jsx$/.test(file) && !file.includes('/landing/')),
    ...walk(path.join(root, 'src/shared/components')).filter((file) => /\.stories\.jsx$/.test(file)),
    ...walk(path.join(root, 'src/shared/ui/components')).filter((file) => /\.stories\.jsx$/.test(file)),
    ...['preservation', 'usage', 'routes', 'combos', 'dashboards', 'login', 'providers', 'motion'].flatMap((folder) => existsSync(path.join(root, 'src/shared/ui/v5', folder)) ? walk(path.join(root, 'src/shared/ui/v5', folder)).filter((file) => /\.stories\.jsx$/.test(file)) : []),
  ].sort();
}

/**
 * Build every generated artefact plus the resolved tag plan. Exported so the
 * regression test can assert the static indexer agrees with the generator.
 */
export function buildReviewStories() {
  const files = sourceStoryFiles();
  const generated = new Map();
  const manifest = [];
  const plan = [];
  for (const file of files) {
    const relative = path.relative(root, file);
    const source = readFileSync(file, 'utf8');
    const excluded = [...(source.match(/excludeStories:\s*\[([^\]]*)\]/)?.[1] || "").matchAll(/["']([^"']+)["']/g)].map((match) => match[1]);
    const names = exportNames(source).filter((name) => !excluded.includes(name));
    if (!names.length) throw new Error(`No explicit CSF exports: ${relative}`);
    const resolved = resolveReviewTagsForFile(file, names);
    const originalTitle = source.match(/title:\s*["']([^"']+)/)?.[1] || relative;
    const group = relative.startsWith('src/app/') ? 'Pages' : relative.includes('/preservation/') || relative.includes('/usage/') ? 'Scenarios' : relative.includes('/ui/components/') ? 'Components' : 'Workflows';
    const label = originalTitle.replace(/^(?:Durin DS\/)?Production(?: Pages)?\//, '').replace(/^Preservation\//, '');
    const title = `V5 review/${group}/${label}`;
    const key = slug(relative.replace(/\.stories\.jsx$/, ''));
    const pathname = source.match(/pathname:\s*["']([^"']+)/)?.[1] || '';
    const appRoute = relative.startsWith('src/app/') ? relative.replace(/^src\/app\//, '').replace(/^\(dashboard\)\//, '').replace(/\/[^/]+\.stories\.jsx$/, '') : '';
    const explicitRoute = source.match(/reviewRoute:\s*["']([^"']+)/)?.[1];
    const routePattern = explicitRoute || (appRoute && !appRoute.endsWith('components') ? `/${appRoute.replace(/\[[^\]]+\]/g, '[^/]+')}` : null);
    const standalone = /^\/(?:login|callback)/.test(pathname) || /\/layouts\//.test(relative) || /\/shell\//.test(originalTitle);
    const defaultName = names.find((name) => ['Default', 'Overview', 'Inventory', 'Loaded', 'Ready'].includes(name)) || names[0];
    const storyId = toId(title, storyNameFromExport(defaultName));
    const importPath = path.relative(directory, file).split(path.sep).join('/');
    const usageOverride = relative === 'src/app/(dashboard)/dashboard/usage/page.stories.jsx' && existsSync(path.join(root, 'src/shared/ui/v5/usage/ReviewUsagePage.jsx'));
    // The review usage composition needs reset, live sessions and key-limit routes beyond the original empty overview fixture.
    const usageParameters = usageOverride ? '{ ...originalMeta.parameters, storyFixture: usageFixture }' : 'originalMeta.parameters';
    const exports = resolved.map(({ name, tags }) => `export const ${name} = { ...reviewStory(original.${name}, ${JSON.stringify({source: relative, standalone})})${usageOverride ? `, parameters: reviewParameters({ ...originalMeta.parameters, ...original.${name}.parameters, storyFixture: usageFixture }, ${JSON.stringify({ source: relative, standalone })}), render: () => <ReviewUsagePage />` : ''}, tags: ${JSON.stringify(tags)} };`).join('\n');
    const code = `// Generated from the actual component stories. Do not edit; run node scripts/gen-v5-stories.mjs.\nimport React from 'react';\nimport originalMeta, * as original from ${JSON.stringify(importPath)};\nimport { reviewDecorator } from '../ReviewFrame.jsx';\nimport { reviewParameters, reviewStory } from '../review-parameters.js';\n${usageOverride ? "import ReviewUsagePage from '../usage/ReviewUsagePage.jsx';\nimport { usageFixture } from '../usage/fixtures.js';\n" : ''}const meta = { ...originalMeta, title: ${JSON.stringify(title)}, parameters: reviewParameters(${usageParameters}, ${JSON.stringify({ source: relative, standalone })}), decorators: [...(originalMeta.decorators || []), reviewDecorator] };\nexport default meta;\n${exports}\n`;
    const output = `${key}.stories.jsx`;
    generated.set(path.join(directory, output), code);
    manifest.push({ source: relative, title, storyId, states: names, storyIds: names.map((name) => toId(title, storyNameFromExport(name))), pathname, routePattern, routePriority: explicitRoute ? 1 : 0, standalone });
    for (const { name, tags, play } of resolved) {
      plan.push({ source: relative, wrapper: path.join(directory, output), exportName: name, storyId: toId(title, storyNameFromExport(name)), play, tags });
    }
  }
  const manifestPath = path.join(root, 'src/shared/ui/v5/review-manifest.js');
  generated.set(manifestPath, `// Generated by scripts/gen-v5-stories.mjs. Each entry retains its original CSF behavior.\nexport const REVIEW_SURFACES = ${JSON.stringify(manifest, null, 2)};\n`);
  const obsolete = existsSync(directory) ? readdirSync(directory)
    .filter((file) => file.endsWith('.stories.jsx') && !generated.has(path.join(directory, file)))
    .map((file) => path.join(directory, file)) : [];
  return { generated, manifest, plan, obsolete };
}

function main() {
  const check = process.argv.includes('--check');
  const { generated, manifest, obsolete } = buildReviewStories();
  if (check) {
    const changes = [...generated].flatMap(([file, content]) => !existsSync(file)
      ? [`create ${path.relative(root, file)}`]
      : readFileSync(file, 'utf8') !== content ? [`change ${path.relative(root, file)}`] : []);
    changes.push(...obsolete.map((file) => `delete ${path.relative(root, file)}`));
    if (changes.length) {
      console.error(changes.sort().join('\n'));
      process.exitCode = 1;
    } else {
      console.log('V5 stories are up to date.');
    }
  } else {
    mkdirSync(directory, { recursive: true });
    // Atomic replacements keep a running Storybook from indexing truncated CSF.
    for (const [file, content] of generated) {
      writeFileSync(`${file}.tmp`, content);
      renameSync(`${file}.tmp`, file);
    }
    for (const file of obsolete) rmSync(file);
    console.log(`Generated ${manifest.length} source-backed review surfaces with ${manifest.reduce((total, surface) => total + surface.states.length, 0)} scenarios.`);
  }
}

// Canonical comparison: a run through a symlinked checkout must still execute (OmniRoute #20678).
if (isMainModule(import.meta.url)) main();
