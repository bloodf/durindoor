// An HTTP 503 answering a billable Soniox send (the speech POST or the
// transcription job create) does not say the work was not done, so it is
// accepted work of unknown cost and must not be retried on another account
// (#2034). The free file upload and the status and transcript reads keep their
// previous meaning.
//
// Closed network: every test drives the adapters' default transport, the real
// proxyAwareFetch, and the physical send under it is a mock. No socket, proxy
// or provider is contacted and every key is synthetic.
//
// The module is staged and unregistered. The route tests therefore add, inside
// this test file only, the wiring ../../open-sse/services/providerParity/
// native-soniox-tts-stt/registration.json describes (a TTS_ADAPTERS entry, a
// handleSttCore branch, a provider entry and model parsing). The route handlers,
// account loop, account selection, account health and usage ledger are real, on
// a private SQLite directory.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/sse/services/model.js", async (original) => ({
  ...await original(),
  getModelInfo: async (value) => {
    const [provider, ...model] = value.split("/");
    return { provider, model: model.join("/") };
  },
  getComboModels: async () => null,
}));
vi.mock("open-sse/handlers/sttCore.js", async (original) => {
  const real = await original();
  const { sonioxSttAdapter } = await import("../../open-sse/services/providerParity/native-soniox-tts-stt/index.js");
  return {
    ...real,
    handleSttCore: (args) => (args.provider === "soniox" ? sonioxSttAdapter.transcribe(args) : real.handleSttCore(args)),
  };
});

import {
  __clearProxyDispatchersForTesting,
  __setOriginalFetchForTesting,
  __setProxyDispatcherForTesting,
} from "../../open-sse/utils/proxyFetch.js";
import { MAX_RATE_LIMIT_COOLDOWN_MS } from "../../open-sse/config/errorConfig.js";
import {
  SONIOX_FILES_URL,
  SONIOX_PROVIDER_DEFINITION,
  SONIOX_TRANSCRIPTIONS_URL,
  SONIOX_TTS_URL,
  createSonioxSttAdapter,
  createSonioxTtsAdapter,
  sonioxTtsAdapter,
} from "../../open-sse/services/providerParity/native-soniox-tts-stt/index.js";

const PROXY_A = "http://legacy-proxy-a.invalid:8080";
const PROXY_B = "http://legacy-proxy-b.invalid:8080";
const KEY_A = "soniox-SYNTHETIC-503-a-0001";
const KEY_B = "soniox-SYNTHETIC-503-b-0002";
const BODY_SECRET = "upstream-private-detail /srv/soniox/internal";
const MP3 = Buffer.concat([Buffer.from("ID3"), Buffer.alloc(200, 7)]);
const STATUS_URL = `${SONIOX_TRANSCRIPTIONS_URL}/job-1`;
const TRANSCRIPT_URL = `${STATUS_URL}/transcript`;

const json = (value, status = 200, headers = {}) =>
  new Response(JSON.stringify(value), { status, headers: { "content-type": "application/json", ...headers } });
const audio = () => new Response(MP3, { status: 200, headers: { "content-type": "audio/mpeg" } });
const uploaded = () => json({ id: "file-1" });
const created = () => json({ id: "job-1", status: "queued" });
const completed = () => json({ status: "completed" });
const transcript = () => json({ text: "soniox result", tokens: [{ text: "soniox result", start_ms: 0, end_ms: 1500 }] });
/** A refusal whose body echoes the sent key and private detail, which must never surface. */
const refusal = (status, headers = {}) => () =>
  json({ error: { message: `${BODY_SECRET} ${KEY_A} ${KEY_B}` } }, status, headers);
/** A 503 whose body starts and then never ends. `cancel` observes the adapter releasing it. */
const openBody = (cancel, onRead) => () => new Response(new ReadableStream({
  start(controller) { controller.enqueue(new TextEncoder().encode(`${BODY_SECRET} ${KEY_A}`)); },
  pull() { onRead?.(); },
  cancel,
}), { status: 503, headers: { "retry-after": "9" } });

const connection = (apiKey, proxyUrl) => ({
  apiKey,
  providerSpecificData: proxyUrl
    ? { proxyMode: "legacy", connectionProxyEnabled: true, connectionProxyUrl: proxyUrl, strictProxy: false }
    : { disableEnvProxy: true },
});
const CRED_A = connection(KEY_A, PROXY_A);
const DIRECT_A = connection(KEY_A, null);

let dispatchers;
let sends;
let steps;
let restoreFetch;

const legOf = (init) => {
  if (init?.dispatcher === dispatchers.a) return "proxy-a";
  if (init?.dispatcher === dispatchers.b) return "proxy-b";
  return "direct";
};
const physical = async (url, init) => {
  sends.push({ url: String(url), leg: legOf(init), auth: new Headers(init?.headers).get("authorization") });
  const step = steps.shift();
  if (!step) throw new Error(`Unexpected physical send: ${url}`);
  return step(String(url), init);
};
const serve = (...list) => { steps = list; };
const route = () => sends.map((s) => [s.leg, s.url]);
// Lets a late fallback or replay started after the result show up.
const settle = () => new Promise((resolve) => setTimeout(resolve, 30));

beforeEach(() => {
  sends = [];
  steps = [];
  dispatchers = { a: { dispatch: vi.fn() }, b: { dispatch: vi.fn() } };
  restoreFetch = __setOriginalFetchForTesting(physical);
  __setProxyDispatcherForTesting(PROXY_A, dispatchers.a);
  __setProxyDispatcherForTesting(PROXY_B, dispatchers.b);
  for (const level of ["log", "debug", "warn", "error"]) vi.spyOn(console, level).mockImplementation(() => {});
});

afterEach(() => {
  restoreFetch();
  __clearProxyDispatchersForTesting();
  vi.restoreAllMocks();
});

const fastWait = () => new Promise((resolve) => setTimeout(resolve, 0));
const stt = (extra = {}) => createSonioxSttAdapter({ wait: fastWait, totalTimeoutMs: 2_000, ...extra });
const form = () => {
  const fd = new FormData();
  fd.append("file", new File([Buffer.from("RIFFfakeaudio")], "clip.wav", { type: "audio/wav" }));
  return fd;
};

/** The two billable sends, each with the physical answers that precede it. */
const BILLABLE = [
  {
    modality: "tts",
    url: SONIOX_TTS_URL,
    before: [],
    sent: [SONIOX_TTS_URL],
    run: ({ credentials = CRED_A, signal } = {}) =>
      createSonioxTtsAdapter().synthesize("Hello there.", "tts-rt-v2", credentials, "mp3", { signal }),
  },
  {
    modality: "stt",
    url: SONIOX_TRANSCRIPTIONS_URL,
    before: [uploaded],
    sent: [SONIOX_FILES_URL, SONIOX_TRANSCRIPTIONS_URL],
    run: ({ credentials = CRED_A, signal } = {}) =>
      stt().transcribe({ model: "stt-async-v5", formData: form(), credentials, kind: "transcription", signal }),
  },
];

const expectNoLeak = (text) => {
  for (const secret of [BODY_SECRET, "/srv/soniox", KEY_A, KEY_B]) expect(text).not.toContain(secret);
};
const expectNoLeakInResult = async (result) =>
  expectNoLeak(`${JSON.stringify(result)}\n${await result.response.clone().text()}`);

/** Native 503, accepted work of unknown cost, and no success usage or invented job id. */
const expectUncertain503 = (result, modality) => {
  expect(result).toMatchObject({ success: false, status: 503 });
  expect(result.response.status).toBe(503);
  expect(result.accounting).toBeUndefined();
  expect(result.base64).toBeUndefined();
  expect(result.acceptedJob).toMatchObject({
    modality, tokens: {}, nativeUnits: {}, cost: null, costStatus: "unknown", costSource: "accepted-job",
  });
  expect(result.acceptedJob.meta).toEqual({ jobState: "submit-unknown" });
};

describe.each(BILLABLE)("Soniox billable $modality 503 through the default transport", ({ modality, url, before, sent, run }) => {
  it("is uncertain accepted work: native status and Retry-After, one send, no direct replay", async () => {
    // A success is queued so that any second send would be visible.
    serve(...before, refusal(503, { "retry-after": "7" }), modality === "tts" ? audio : created);
    const startedAt = Date.now();
    const result = await run();
    await settle();
    expect(route()).toEqual(sent.map((target) => ["proxy-a", target]));
    expect(steps).toHaveLength(1);
    expectUncertain503(result, modality);
    expect(result.resetsAtMs).toBeGreaterThanOrEqual(startedAt + 7_000);
    expect(result.resetsAtMs).toBeLessThanOrEqual(Date.now() + 7_000);
    expect(result.rateLimitEvidence).toMatchObject({ source: "retry_after", resetAtMs: result.resetsAtMs });
    expect(Number(result.response.headers.get("retry-after"))).toBeGreaterThanOrEqual(6);
    expect(Number(result.response.headers.get("retry-after"))).toBeLessThanOrEqual(7);
    await expectNoLeakInResult(result);
  });

  it("is the same on a connection without a proxy", async () => {
    serve(...before, refusal(503));
    const result = await run({ credentials: DIRECT_A });
    await settle();
    expect(route()).toEqual(sent.map((target) => ["direct", target]));
    expectUncertain503(result, modality);
  });

  it.each([
    ["absent", null],
    ["zero", "0"],
    ["negative", "-5"],
    ["not a delay or date", "soon"],
    ["a past date", "Thu, 01 Jan 1970 00:00:00 GMT"],
    ["beyond the cooldown ceiling", String(Math.floor(MAX_RATE_LIMIT_COOLDOWN_MS / 1000) + 1)],
    ["absurdly large", "999999999999999999"],
    ["overlong", "9".repeat(4_000)],
  ])("drops a Retry-After that is %s and stays accepted work", async (_label, header) => {
    serve(...before, refusal(503, header === null ? {} : { "retry-after": header }));
    const result = await run();
    expectUncertain503(result, modality);
    expect(result.resetsAtMs).toBeUndefined();
    expect(result.rateLimitEvidence).toBeUndefined();
    expect(result.response.headers.get("retry-after")).toBeNull();
  });

  it("keeps a Retry-After at the cooldown ceiling", async () => {
    const seconds = Math.floor(MAX_RATE_LIMIT_COOLDOWN_MS / 1000);
    serve(...before, refusal(503, { "retry-after": String(seconds) }));
    const result = await run();
    expect(result.resetsAtMs - Date.now()).toBeGreaterThan((seconds - 5) * 1000);
    expect(result.resetsAtMs - Date.now()).toBeLessThanOrEqual(seconds * 1000);
  });

  it("stays accepted work when the caller cancels while the 503 body is open, with no second send", async () => {
    const controller = new AbortController();
    const cancel = vi.fn();
    serve(...before, openBody(cancel, () => setTimeout(() => controller.abort(), 5)), modality === "tts" ? audio : created);
    const result = await run({ signal: controller.signal });
    await settle();
    expect(controller.signal.aborted).toBe(true);
    expect(sends.map((s) => s.url)).toEqual(sent);
    expect(steps).toHaveLength(1);
    expect(cancel).toHaveBeenCalled();
    expectUncertain503(result, modality);
    await expectNoLeakInResult(result);
  });

  it("stays accepted work when the 503 body stalls past the drain bound, with no second send", async () => {
    const cancel = vi.fn();
    serve(...before, openBody(cancel), modality === "tts" ? audio : created);
    const startedAt = Date.now();
    const result = await run();
    await settle();
    expect(Date.now() - startedAt).toBeLessThan(10_000);
    expect(sends.filter((s) => s.url === url)).toHaveLength(1);
    expect(sends.map((s) => s.url)).toEqual(sent);
    expect(cancel).toHaveBeenCalled();
    expectUncertain503(result, modality);
    await expectNoLeakInResult(result);
  });

  it("leaves a 429 as a plain refusal with its Retry-After", async () => {
    serve(...before, refusal(429, { "retry-after": "7" }));
    const result = await run();
    expect(result).toMatchObject({ success: false, status: 429 });
    expect(result.acceptedJob).toBeUndefined();
    expect(result.resetsAtMs).toBeGreaterThan(Date.now());
    await expectNoLeakInResult(result);
  });
});

describe("Soniox 503 outside the billable sends", () => {
  const transcribe = () =>
    stt().transcribe({ model: "stt-async-v5", formData: form(), credentials: CRED_A, kind: "transcription" });

  it("keeps a free upload 503 free of accepted work and creates no job", async () => {
    serve(refusal(503, { "retry-after": "7" }), uploaded);
    const result = await transcribe();
    await settle();
    expect(route()).toEqual([["proxy-a", SONIOX_FILES_URL]]);
    expect(result).toMatchObject({ success: false, status: 503 });
    expect(result.acceptedJob).toBeUndefined();
    expect(result.accounting).toBeUndefined();
    expect(result.resetsAtMs).toBeGreaterThan(Date.now());
    await expectNoLeakInResult(result);
  });

  it("keeps a status read 503 transient: the same job is read again and succeeds", async () => {
    serve(uploaded, created, refusal(503), completed, transcript);
    const result = await transcribe();
    expect(result.success).toBe(true);
    expect(result.acceptedJob).toBeUndefined();
    expect(sends.map((s) => s.url)).toEqual([SONIOX_FILES_URL, SONIOX_TRANSCRIPTIONS_URL, STATUS_URL, STATUS_URL, TRANSCRIPT_URL]);
  });

  it("keeps the created job's tracking when the transcript read answers 503", async () => {
    serve(uploaded, created, completed, refusal(503, { "retry-after": "7" }));
    const result = await transcribe();
    await settle();
    expect(sends.filter((s) => s.url === SONIOX_TRANSCRIPTIONS_URL)).toHaveLength(1);
    expect(result).toMatchObject({ success: false, status: 503 });
    expect(result.acceptedJob.meta).toEqual({ jobState: "accepted", jobId: "job-1" });
    expect(result.resetsAtMs).toBeGreaterThan(Date.now());
    await expectNoLeakInResult(result);
  });
});

// ── Route and account-loop boundary ──────────────────────────────────────
describe("Soniox 503 through the route account loop", () => {
  const SIGNALS = ["beforeExit", "SIGINT", "SIGTERM", "exit"];
  const saved = {};
  let directory;
  let db;
  let connections;
  let ids;
  let handleTts;
  let handleStt;
  let ACCEPTED_JOB_HEADER;
  let unwire;

  beforeAll(async () => {
    saved.dataDir = process.env.DATA_DIR;
    saved.engine = process.env.DURINDOOR_DATABASE_ENGINE;
    saved.envSource = process.env.DURINDOOR_DATABASE_ENV_SOURCE_JSON;
    saved.adapter = global._dbAdapter;
    saved.listeners = new Map(SIGNALS.map((signal) => [signal, new Set(process.listeners(signal))]));
    // The data directory is read when the database modules are first imported.
    directory = fs.mkdtempSync(path.join(os.tmpdir(), "soniox-503-"));
    process.env.DATA_DIR = directory;
    process.env.DURINDOOR_DATABASE_ENGINE = "sqlite";
    delete global._dbAdapter;

    const { TTS_ADAPTERS } = await import("open-sse/handlers/ttsProviders/index.js");
    const { AI_PROVIDERS } = await import("@/shared/constants/providers");
    expect(TTS_ADAPTERS.soniox?.adapter).toBe(sonioxTtsAdapter);
    expect(AI_PROVIDERS.soniox).toBeUndefined();
    TTS_ADAPTERS.soniox = { adapter: sonioxTtsAdapter };
    AI_PROVIDERS.soniox = { ...SONIOX_PROVIDER_DEFINITION };
    unwire = () => {
      delete TTS_ADAPTERS.soniox;
      delete AI_PROVIDERS.soniox;
    };

    ({ handleTts } = await import("@/sse/handlers/tts.js"));
    ({ handleStt } = await import("@/sse/handlers/stt.js"));
    ({ ACCEPTED_JOB_HEADER } = await import("open-sse/services/combo.js"));
    connections = await import("@/lib/db/repos/connectionsRepo.js");
    db = await (await import("@/lib/db/driver.js")).getAdapter();
  }, 60_000);

  beforeEach(async () => {
    db.run("DELETE FROM providerConnections");
    db.run("DELETE FROM usageHistory");
    ids = {};
    for (const [name, apiKey, proxyUrl, priority] of [["a", KEY_A, PROXY_A, 1], ["b", KEY_B, PROXY_B, 2]]) {
      const row = await connections.createProviderConnection({
        provider: "soniox", authType: "apikey", name: `soniox-${name}`, priority, isActive: true,
        ...connection(apiKey, proxyUrl),
      });
      ids[name] = row.id;
    }
  });

  afterAll(async () => {
    unwire?.();
    await global._dbAdapter?.instance?.close?.();
    if (saved.adapter === undefined) delete global._dbAdapter; else global._dbAdapter = saved.adapter;
    for (const [key, value] of [["DATA_DIR", saved.dataDir], ["DURINDOOR_DATABASE_ENGINE", saved.engine], ["DURINDOOR_DATABASE_ENV_SOURCE_JSON", saved.envSource]]) {
      if (value === undefined) delete process.env[key]; else process.env[key] = value;
    }
    for (const signal of SIGNALS) {
      for (const listener of process.listeners(signal)) if (!saved.listeners.get(signal).has(listener)) process.removeListener(signal, listener);
    }
    fs.rmSync(directory, { recursive: true, force: true });
  });

  const speechRequest = (signal) => new Request("http://localhost/v1/audio/speech", {
    method: "POST", body: JSON.stringify({ model: "soniox/tts-rt-v2", input: "Hello there." }), signal,
  });
  const transcriptionRequest = (signal) => {
    const body = form();
    body.set("model", "soniox/stt-async-v5");
    return new Request("http://localhost/v1/audio/transcriptions", { method: "POST", body, signal });
  };
  const ROUTES = [
    {
      modality: "tts", endpoint: "/v1/audio/speech", model: "tts-rt-v2", before: [], sent: [SONIOX_TTS_URL],
      success: [audio], call: (signal) => handleTts(speechRequest(signal)),
    },
    {
      modality: "stt", endpoint: "/v1/audio/transcriptions", model: "stt-async-v5", before: [uploaded],
      sent: [SONIOX_FILES_URL, SONIOX_TRANSCRIPTIONS_URL], success: [created, completed, transcript],
      call: (signal) => handleStt(transcriptionRequest(signal)),
    },
  ];
  const receipts = () => db.all("SELECT * FROM usageHistory").map((row) => ({ ...row, meta: JSON.parse(row.meta) }));
  /** Account health writes a cooldown lock or an unavailable status on the account it penalises. */
  const health = async (id) => {
    const row = (await connections.getProviderConnections({ provider: "soniox" })).find((c) => c.id === id);
    return { testStatus: row.testStatus ?? null, locked: Object.entries(row).some(([key, value]) => key.startsWith("modelLock_") && value) };
  };
  const expectOneUnknownReceipt = ({ modality, endpoint, model }) => {
    const [row, ...others] = receipts();
    expect(others).toEqual([]);
    expect(row).toMatchObject({ provider: "soniox", model, connectionId: ids.a, endpoint, status: "accepted", cost: null });
    expect(row.meta).toMatchObject({ modality, costStatus: "unknown", costSource: "accepted-job", jobState: "submit-unknown" });
    expectNoLeak(JSON.stringify(row));
  };

  describe.each(ROUTES)("$modality", (target) => {
    it("billable 503: one send on the first account, one unknown-cost receipt, no next-account replay", async () => {
      // The second account would succeed if the loop reached it.
      serve(...target.before, refusal(503, { "retry-after": "7" }), ...target.success);
      const response = await target.call();
      await settle();
      expect(route()).toEqual(target.sent.map((url) => ["proxy-a", url]));
      expect(sends.every((s) => s.auth === `Bearer ${KEY_A}`)).toBe(true);
      expect(steps).toHaveLength(target.success.length);
      expect(response.status).toBe(503);
      expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
      expect(Number(response.headers.get("retry-after"))).toBeGreaterThanOrEqual(6);
      expect(Number(response.headers.get("retry-after"))).toBeLessThanOrEqual(7);
      expectNoLeak(await response.text());
      expectOneUnknownReceipt(target);
      expect((await health(ids.a)).locked).toBe(true);
      expect((await health(ids.b)).locked).toBe(false);
    });

    it.each([
      ["the caller cancels", true],
      ["it stalls past the drain bound", false],
    ])("billable 503 with an open body when %s: one send and one receipt", async (_label, cancels) => {
      const controller = new AbortController();
      const cancel = vi.fn();
      const onRead = cancels ? () => setTimeout(() => controller.abort(), 5) : undefined;
      serve(...target.before, openBody(cancel, onRead), ...target.success);
      const response = await target.call(controller.signal);
      await settle();
      expect(controller.signal.aborted).toBe(cancels);
      expect(route()).toEqual(target.sent.map((url) => ["proxy-a", url]));
      expect(cancel).toHaveBeenCalled();
      expect(response.status).toBe(503);
      expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBe("1");
      expectNoLeak(await response.text());
      expectOneUnknownReceipt(target);
    });

    it("plain 429 still moves to the next account and records only its success", async () => {
      serve(...target.before, refusal(429, { "retry-after": "7" }), ...target.before, ...target.success);
      const response = await target.call();
      expect(response.status).toBe(200);
      expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
      expect(route()).toEqual([
        ...target.sent.map((url) => ["proxy-a", url]),
        ...target.sent.map((url) => ["proxy-b", url]),
        ...(target.modality === "stt" ? [["proxy-b", STATUS_URL], ["proxy-b", TRANSCRIPT_URL]] : []),
      ]);
      await response.arrayBuffer();
      const [row, ...others] = receipts();
      expect(others).toEqual([]);
      expect(row).toMatchObject({ connectionId: ids.b, status: "ok" });
    });
  });

  it("free upload 503 still moves to the next account without an accepted-job receipt", async () => {
    serve(refusal(503), uploaded, created, completed, transcript);
    const response = await handleStt(transcriptionRequest());
    expect(response.status).toBe(200);
    expect(response.headers.get(ACCEPTED_JOB_HEADER)).toBeNull();
    expect(route()).toEqual([
      ["proxy-a", SONIOX_FILES_URL],
      ["proxy-b", SONIOX_FILES_URL],
      ["proxy-b", SONIOX_TRANSCRIPTIONS_URL],
      ["proxy-b", STATUS_URL],
      ["proxy-b", TRANSCRIPT_URL],
    ]);
    const [row, ...others] = receipts();
    expect(others).toEqual([]);
    expect(row).toMatchObject({ connectionId: ids.b, status: "ok" });
  });
});
