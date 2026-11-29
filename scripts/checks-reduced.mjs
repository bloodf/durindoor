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

if (isMainModule(import.meta.url)) {
  try {
    validateInputs(process.env, execFileSync('git', ['rev-parse', 'HEAD'], { encoding: 'utf8' }).trim());
    requireTypecheck(JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')));
    throw new Error('BLOCKED: reduced execution pipeline is not implemented');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
