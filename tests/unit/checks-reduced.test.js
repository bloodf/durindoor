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
