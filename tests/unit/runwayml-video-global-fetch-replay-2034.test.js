// Global-fetch transport guard for the Runway video adapter (#2034). The
// adapter calls the ambient global `fetch`; the app installs proxyFetch.js's
// patchedFetch there by importing the module. Each test drives that real
// installed patch (and the real proxyAwareFetch beneath it) with every
// physical send captured by a mocked originalFetch and fixture dispatchers:
// no real proxy, socket or network, and every key is synthetic.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import adapter, { createRunwayVideoAdapter } from '../../open-sse/services/providerParity/native-runwayml-video/index.js';
import patchedFetch, {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from '../../open-sse/utils/proxyFetch.js';

const BASE = 'https://api.dev.runwayml.com/v1';
const PROXY_A = 'http://legacy-proxy-a.invalid:8080';
const PROXY_B = 'http://legacy-proxy-b.invalid:8080';
const KEY_A = 'runway-SYNTHETIC-a-0001';
const KEY_B = 'runway-SYNTHETIC-b-0002';
const ARTIFACT = 'https://cdn.example.org/video.mp4';

const json = value => new Response(JSON.stringify(value), { status: 200, headers: { 'content-type': 'application/json' } });
const transportError = (code, message = 'fetch failed') =>
  Object.assign(new TypeError(message), { cause: Object.assign(new Error(`socket ${code}`), { code }) });
const brokenBody = () => new Response(new ReadableStream({
  start(controller) { controller.error(transportError('ECONNRESET', 'terminated')); },
}), { status: 200, headers: { 'content-type': 'application/json' } });
const accepted = (id = 'task1') => json({ id });
const running = () => json({ status: 'RUNNING' });
const done = () => json({ status: 'SUCCEEDED', output: [ARTIFACT] });

const connection = (apiKey, proxyUrl, extra = {}) => ({
  apiKey,
  providerSpecificData: proxyUrl
    ? { proxyMode: 'legacy', connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false, ...extra }
    : { disableEnvProxy: true, ...extra },
});

let dispatchers;
let sends;
let steps;
let restoreFetch;

const transport = vi.fn(async (url, init) => {
  const leg = init?.dispatcher === dispatchers.a ? 'proxyA' : init?.dispatcher === dispatchers.b ? 'proxyB' : 'direct';
  sends.push({ url: String(url), init, leg, method: init?.method ?? 'GET' });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${url}`);
  return typeof step === 'function' ? step(String(url), init) : step;
});
const serve = (...list) => { steps = list.flat(); };
const reject = error => () => Promise.reject(error);
const hang = () => (_url, init) => new Promise((_, rejectSend) => {
  if (init.signal.aborted) return rejectSend(init.signal.reason);
  init.signal.addEventListener('abort', () => rejectSend(init.signal.reason), { once: true });
});
const settle = () => new Promise(resolve => setTimeout(resolve, 30));
const legs = () => sends.map(s => `${s.method} ${s.leg}`);
const fast = (extra = {}) => createRunwayVideoAdapter({ pollIntervalMs: 1, requestTimeoutMs: 2000, timeoutMs: 5000, ...extra });
const run = (runner, { credentials = connection(KEY_A, PROXY_A), signal } = {}) =>
  runner.generate({ model: 'gen4.5', body: { prompt: 'a river' }, credentials, signal });

const expectUncertain = result => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({ costSource: 'accepted-job', cost: null, costStatus: 'unknown', meta: { jobState: 'outcome-unknown' } });
};
const expectUnsent = result => {
  expect(result.success).not.toBe(true);
  expect(result.accounting).toBeUndefined();
  expect(result.acceptedJob).toBeUndefined();
};

beforeEach(() => {
  sends = [];
  steps = [];
  transport.mockClear();
  dispatchers = { a: { dispatch: vi.fn() }, b: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(transport);
  __setProxyDispatcherForTesting(PROXY_A, dispatchers.a);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers.b);
  vi.spyOn(console, 'debug').mockImplementation(() => {});
  vi.spyOn(console, 'warn').mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

describe('Runway video through the installed global fetch', () => {
  it('uses the real patched global fetch, not an injected transport', () => {
    expect(globalThis.fetch).toBe(patchedFetch);
  });

  it('submits once through the selected legacy proxy, polls there, and reports usage', async () => {
    serve(accepted(), running(), done());
    const result = await run(fast());
    expect(result.success).toBe(true);
    expect(result.accounting).toMatchObject({ nativeUnits: { videos: 1 }, cost: null, costStatus: 'unknown' });
    expect(await result.response.json()).toMatchObject({ data: [{ url: ARTIFACT, format: 'mp4' }] });
    expect(legs()).toEqual(['POST proxyA', 'GET proxyA', 'GET proxyA']);
    expect(sends[0].url).toBe(`${BASE}/text_to_video`);
    expect(JSON.parse(sends[0].init.body)).toEqual({ model: 'gen4.5', promptText: 'a river', ratio: '1280:720', duration: 5 });
    expect(sends[1].url).toBe(`${BASE}/tasks/task1`);
    for (const send of sends) {
      expect(send.init.redirect).toBe('manual');
      expect(send.init.headers.Authorization).toBe(`Bearer ${KEY_A}`);
      // Both guards are consumed by the shared transport and never reach the wire.
      expect(send.init).not.toHaveProperty('proxyOptions');
      expect(send.init).not.toHaveProperty('noTransportReplay');
    }
  });

  it('default module export takes the same route', async () => {
    serve(accepted(), done());
    expect((await run(adapter)).success).toBe(true);
    expect(legs()).toEqual(['POST proxyA', 'GET proxyA']);
  });

  it('submits once directly when the connection has no proxy', async () => {
    serve(accepted(), done());
    expect((await run(fast(), { credentials: connection(KEY_A, null) })).success).toBe(true);
    expect(legs()).toEqual(['POST direct', 'GET direct']);
  });

  it.each(['ECONNRESET', 'EPIPE', 'UND_ERR_SOCKET'])('never resends the billable submit directly after a legacy proxy %s', async code => {
    serve(reject(transportError(code)), accepted(), done());
    const result = await run(fast());
    await settle();
    expect(legs()).toEqual(['POST proxyA']);
    expectUncertain(result);
    expect(result.status).toBe(502);
  });

  it('never resends after a per-request deadline on the submit', async () => {
    serve(hang(), accepted(), done());
    const result = await run(fast({ requestTimeoutMs: 15 }));
    await settle();
    expect(legs()).toEqual(['POST proxyA']);
    expect(sends[0].init.signal.aborted).toBe(true);
    expectUncertain(result);
  });

  it('never resends after a failed 2xx submit body', async () => {
    serve(brokenBody, accepted(), done());
    const result = await run(fast());
    await settle();
    expect(legs()).toEqual(['POST proxyA']);
    expectUncertain(result);
  });

  it('keeps a strict proxy failure on the proxy leg', async () => {
    serve(reject(transportError('ECONNRESET')), accepted());
    const result = await run(fast(), { credentials: connection(KEY_A, PROXY_A, { strictProxy: true }) });
    await settle();
    expect(legs()).toEqual(['POST proxyA']);
    expectUncertain(result);
  });

  it('distinguishes proven-unsent submit failures from uncertain ones', async () => {
    serve(reject(transportError('ECONNREFUSED', 'connect ECONNREFUSED')), accepted());
    const viaProxy = await run(fast());
    await settle();
    expect(legs()).toEqual(['POST proxyA']);
    expectUnsent(viaProxy);
    expect(viaProxy.status).toBe(502);

    sends = [];
    serve(reject(transportError('ENOTFOUND', 'getaddrinfo ENOTFOUND')));
    const direct = await run(fast(), { credentials: connection(KEY_A, null) });
    expect(legs()).toEqual(['POST direct']);
    expectUnsent(direct);

    sends = [];
    const strictNoRoute = await run(fast(), {
      credentials: { apiKey: KEY_A, providerSpecificData: { strictProxy: true, disableEnvProxy: true } },
    });
    expect(sends).toEqual([]);
    expectUnsent(strictNoRoute);
  });

  it('keeps each selected connection on its own key and proxy', async () => {
    const runner = fast();
    serve(reject(transportError('ECONNRESET')), accepted('taskB'), done());
    expectUncertain(await run(runner, { credentials: connection(KEY_A, PROXY_A) }));
    await settle();
    expect(legs()).toEqual(['POST proxyA']);
    serve(accepted('taskB'), done());
    const okB = await run(runner, { credentials: connection(KEY_B, PROXY_B) });
    expect(okB.success).toBe(true);
    expect(legs()).toEqual(['POST proxyA', 'POST proxyB', 'GET proxyB']);
    expect(sends.slice(1).map(s => s.init.headers.Authorization)).toEqual([`Bearer ${KEY_B}`, `Bearer ${KEY_B}`]);
    expect(sends[2].url).toBe(`${BASE}/tasks/taskB`);
  });
});

describe('free status reads after acceptance', () => {
  it('lets a legacy status poll fall back directly without another submit', async () => {
    serve(accepted(), reject(transportError('ECONNRESET')), done());
    const result = await run(fast());
    expect(result.success).toBe(true);
    expect(legs()).toEqual(['POST proxyA', 'GET proxyA', 'GET direct']);
    expect(sends.filter(s => s.method === 'POST')).toHaveLength(1);
  });

  it('keeps an accepted job uncertain when polling fails and never resubmits', async () => {
    serve(accepted(), json({ status: 'FAILED' }), accepted());
    const result = await run(fast());
    await settle();
    expect(legs()).toEqual(['POST proxyA', 'GET proxyA']);
    expectUncertain(result);
  });

  it('aborts an in-flight poll without another submit', async () => {
    serve(accepted(), hang(), accepted());
    const result = await run(fast({ requestTimeoutMs: 15 }));
    await settle();
    expect(legs()).toEqual(['POST proxyA', 'GET proxyA']);
    expectUncertain(result);
  });
});

describe('caller aborts', () => {
  it('sends nothing for a pre-send abort', async () => {
    const controller = new AbortController();
    controller.abort();
    const result = await run(fast(), { signal: controller.signal });
    expect(sends).toEqual([]);
    expect(result.status).toBe(499);
    expectUnsent(result);
  });

  it('keeps an in-flight submit abort uncertain with no fallback', async () => {
    const controller = new AbortController();
    serve((_url, init) => { controller.abort(); return hang()(_url, init); }, accepted());
    const result = await run(fast(), { signal: controller.signal });
    await settle();
    expect(legs()).toEqual(['POST proxyA']);
    expect(result.status).toBe(499);
    expectUncertain(result);
  });
});
