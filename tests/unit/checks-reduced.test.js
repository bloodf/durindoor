import { describe, expect, it } from 'vitest';
import { validateInputs, requireTypecheck } from '../../scripts/checks-reduced.mjs';

const head = 'a'.repeat(40);
const env = { ORQ_BASE_SHA: 'b'.repeat(40), ORQ_HEAD_SHA: head, ORQ_PR_TITLE: 'ci: reduced gate' };
describe('reduced gate preflight', () => {
  it.each(Object.keys(env))('rejects missing %s', key => {
    expect(() => validateInputs({ ...env, [key]: '' }, head)).toThrow(`missing ${key}`);
  });
  it('rejects SHA drift', () => {
    expect(() => validateInputs(env, 'c'.repeat(40))).toThrow('HEAD drift');
  });
  it('accepts explicit pinned identity', () => {
    expect(validateInputs(env, head)).toEqual({ base: env.ORQ_BASE_SHA, head, title: env.ORQ_PR_TITLE });
  });
  it('reports missing typecheck as a prerequisite', () => {
    expect(() => requireTypecheck({ scripts: { build: 'next build' } })).toThrow('BLOCKED');
  });
});

import { runReduced } from '../../scripts/checks-reduced.mjs';
import { writeFileSync } from 'node:fs';
import path from 'node:path';

const cwd = path.resolve(import.meta.dirname, '../..');
const file = 'unit/checks-reduced.test.js';
function fixture(failure) {
  const calls = [];
  const query = args => args[0] === 'rev-parse' ? head : args[0] === 'ls-tree' ? `tests/${file}` : args.includes('--diff-filter=D') || args.at(-1) === 'tests/__baseline__/known-fails.txt' ? '' : `tests/${file}\0`;
  const supervise = async (command, args) => {
    calls.push([command, args]);
    if (failure === 'timeout') return { code: null, timedOut: true };
    if (failure === 'child') return { code: 2 };
    const json = args.find(a => a.startsWith('--json='));
    if (json) writeFileSync(json.slice(7), JSON.stringify([{ file: path.join(cwd, 'tests', file) }]));
    const output = args.find(a => a.startsWith('--outputFile='));
    if (output) writeFileSync(output.slice(13), JSON.stringify({ success: true, testResults: failure === 'empty' ? [] : [{ name: path.join(cwd, 'tests', file), status: 'passed', assertionResults: [{ status: 'passed' }] }] }));
    return { code: 0, startedAt: Date.now(), signal: null };
  };
  return { options: { env, cwd, query, supervise, checker: ['synthetic-checker', []] }, calls };
}
it.each(['timeout', 'child', 'empty'])('rejects pipeline %s', async failure => {
  const { options } = fixture(failure);
  await expect(runReduced(options)).rejects.toThrow(failure === 'empty' ? 'zero test suites' : 'child failure');
});
it('runs the complete synthetic pipeline without product gates', async () => {
  const { options, calls } = fixture();
  const result = await runReduced(options);
  expect(result.selected).toEqual([file]);
  expect(calls.some(([, args]) => args.includes('--maxWorkers=2'))).toBe(true);
  expect(calls.some(([, args]) => args.includes('--from') && args.includes(env.ORQ_BASE_SHA))).toBe(true);
  expect(calls.some(([, args]) => args.includes('check:v5-stories'))).toBe(true);
});
it('rejects drift after a child completes', async () => {
  const { options } = fixture();
  let reads = 0;
  const query = options.query;
  options.query = args => args[0] === 'rev-parse' && ++reads > 2 ? 'c'.repeat(40) : query(args);
  await expect(runReduced(options)).rejects.toThrow('HEAD drift');
});
