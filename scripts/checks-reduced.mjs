import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { isMainModule } from './lib/is-main-module.mjs';

/** Fail closed before any product gate when its pinned identity is unavailable. */
export function validateInputs(env, actualHead) {
  for (const key of ['ORQ_BASE_SHA', 'ORQ_HEAD_SHA', 'ORQ_PR_TITLE']) {
    if (!env[key]?.trim()) throw new Error(`missing ${key}`);
  }
  for (const key of ['ORQ_BASE_SHA', 'ORQ_HEAD_SHA']) {
    if (!/^[a-f0-9]{40}$/.test(env[key])) throw new Error(`invalid ${key}: expected full SHA`);
  }
  if (actualHead !== env.ORQ_HEAD_SHA) throw new Error('HEAD drift');
  return { base: env.ORQ_BASE_SHA, head: env.ORQ_HEAD_SHA, title: env.ORQ_PR_TITLE };
}

export function requireTypecheck(manifest) {
  if (!manifest.scripts?.typecheck) {
    throw new Error('BLOCKED: no existing root typecheck checker identified; build is not typecheck');
  }
}


import { mkdtempSync, mkdirSync, writeFileSync, existsSync } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { runSupervised, readFreshReport, validateVitestExecution } from '../tests/__baseline__/run-ci.mjs';
import { mandatoryTestInventory, missingFromDiscovery, partitionInventory } from '../tests/__baseline__/full-batches.mjs';
import { selectChecks } from './checks-select.mjs';

/** Injectable child boundary permits exercising orchestration without product gates. */
export async function runReduced({ env = process.env, cwd = process.cwd(), supervise = runSupervised,
  query = (args) => execFileSync('git', args, { cwd, encoding: 'utf8', timeout: 300000 }),
  checker, manifest = JSON.parse(readFileSync(path.join(cwd, 'package.json'), 'utf8')) } = {}) {
  const identity = validateInputs(env, query(['rev-parse', 'HEAD']).trim());
  if (!checker) { requireTypecheck(manifest); checker = ['pnpm', ['run', 'typecheck']]; }
  const temporary = mkdtempSync(path.join(os.tmpdir(), 'reduced-gate-'));
  const childEnv = Object.fromEntries(['PATH', 'LANG', 'LC_ALL', 'TZ', 'SystemRoot'].filter(k => env[k] !== undefined).map(k => [k, env[k]]));
  for (const [key, name] of Object.entries({ HOME: 'home', DATA_DIR: 'data', XDG_CACHE_HOME: 'cache', npm_config_cache: 'npm', PNPM_HOME: 'pnpm' })) {
    childEnv[key] = path.join(temporary, name); mkdirSync(childEnv[key], { mode: 0o700 });
  }
  childEnv.CI = 'true'; childEnv.BASELINE_BASE_REF = identity.base;
  const steps = [];
  const save = () => writeFileSync(path.join(temporary, 'steps.json'), JSON.stringify({ ...identity, steps }, null, 2));
  const run = async (command, args, directory = cwd) => {
    validateInputs(env, query(['rev-parse', 'HEAD']).trim());
    const result = await supervise(command, args, { cwd: directory, env: childEnv, timeoutMs: 300000 });
    steps.push({ command, args, ...result }); save();
    if (result.timedOut || result.error || result.signal || result.code !== 0) throw new Error(`child failure: ${command}; timeout=${!!result.timedOut}; code=${result.code}; signal=${result.signal}`);
    validateInputs(env, query(['rev-parse', 'HEAD']).trim());
    return result;
  };
  for (const directory of [cwd, path.join(cwd, 'cli'), path.join(cwd, 'tests')]) await run('pnpm', ['install', '--frozen-lockfile'], directory);
  for (const script of ['lint', 'build', 'check:agent-index', 'check:postgres-migrations', 'check:registry-index', 'check:docs', 'check:provider-catalog', 'check:v5-stories']) await run('pnpm', ['run', script]);
  await run(...checker);
  await run('pnpm', ['-C', 'cli', 'run', 'build']);
  await run('node', ['scripts/check-storybook-coverage.mjs', '--manifest', 'tests/e2e/storybook-surfaces.json', '--mode', 'inventory']);
  const tests = path.join(cwd, 'tests');
  const bin = path.join(tests, 'node_modules/vitest/vitest.mjs');
  const inventoryFile = path.join(temporary, 'inventory.json');
  await run('node', [bin, 'list', '--filesOnly', `--json=${inventoryFile}`], tests);
  const inventory = partitionInventory(JSON.parse(readFileSync(inventoryFile, 'utf8')), tests, 1).flat();
  const mandatory = mandatoryTestInventory(query(['ls-tree', '-r', '--name-only', identity.head, '--', 'tests']).split('\n'), { hasCloud: existsSync(path.join(cwd, 'cloud')) });
  if (missingFromDiscovery([inventory], mandatory).length) throw new Error('missing suites in discovery');
  const changed = query(['diff', '--name-only', '-z', '--no-renames', identity.base, identity.head]).split('\0').filter(Boolean);
  const deleted = query(['diff', '--name-only', '-z', '--no-renames', '--diff-filter=D', identity.base, identity.head]).split('\0').filter(Boolean);
  const relatedFile = path.join(temporary, 'related.json');
  await run('node', [bin, 'list', '--changed', identity.base, '--filesOnly', `--json=${relatedFile}`], tests);
  const relatedEntries = JSON.parse(readFileSync(relatedFile, 'utf8'));
  const related = relatedEntries.length ? partitionInventory(relatedEntries, tests, 1).flat() : [];
  const textual = selectChecks(changed, deleted);
  const selected = [...new Set([...related, ...textual.tests, ...textual.related, ...changed.filter(f => f.startsWith('tests/')).map(f => f.slice(6))])].filter(f => inventory.includes(f)).sort();
  if (!selected.length) throw new Error('empty selection');
  const reportFile = path.join(temporary, 'results.json');
  const result = await run('node', [bin, 'run', ...selected, '--maxWorkers=2', '--pool=forks', '--isolate', '--reporter=json', `--outputFile=${reportFile}`], tests);
  const report = readFreshReport(reportFile, result.startedAt);
  validateVitestExecution(report, result.code, result.signal);
  const collected = new Set(report.testResults.filter(s => s.assertionResults?.some(a => a.status === 'passed')).map(s => path.relative(tests, s.name)));
  if (selected.some(f => !collected.has(f))) throw new Error('missing suites in execution');
  if (report.testResults.some(s => s.assertionResults?.some(a => a.status === 'failed'))) throw new Error('failed assertions');
  const baseline = 'tests/__baseline__/known-fails.txt';
  if (readFileSync(path.join(cwd, baseline), 'utf8').trim() || query(['diff', identity.base, '--', baseline]).trim()) throw new Error('baseline changed or nonempty');
  const tool = path.join(temporary, 'commitlint'); mkdirSync(tool, { mode: 0o700 });
  writeFileSync(path.join(tool, 'package.json'), '{"private":true}');
  const config = path.join(tool, '.commitlintrc.cjs'); writeFileSync(config, readFileSync(path.join(cwd, '.commitlintrc.cjs')));
  await run('pnpm', ['--dir', tool, 'add', '@commitlint/cli@18.6.1', '@commitlint/config-conventional@18.6.3'], tool);
  const common = [path.join(tool, 'node_modules/@commitlint/cli/cli.js'), '--config', config, '--cwd', cwd];
  await run('node', [...common, '--from', identity.base, '--to', identity.head, '--verbose']);
  const title = path.join(temporary, 'title.txt'); writeFileSync(title, `${identity.title}\n`);
  await run('node', [...common, '--edit', title, '--verbose']);
  return { ...identity, selected, temporary };
}

if (isMainModule(import.meta.url)) runReduced().then(result => console.log(JSON.stringify(result))).catch(error => { console.error(error.message); process.exitCode = 1; });
