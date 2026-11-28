// #2034 — bounded executable proof of the preserved frozen #5141 policy.
//
// Upstream decolua/9router#5141 (cached pinned diff
// 5141-78127501f43fe96eeb2a0ba265ba1db0f1cca41a.diff) adds two rules to
// open-sse/executors/codex.js:
//
//   1. FOREIGN_REASONING_ID — a UUID-shaped `rs_<uuid>` id marks reasoning
//      another provider sealed.
//   2. OPENAI_SEALED_REASONING — a sealed blob opens with "gAAAAA", so a blob
//      that does not is foreign.
//
// The fork's preservation decision (decision38-frozen-identity, #2034) keeps
// rule 1 and EXCLUDES rule 2: the blob is opaque ciphertext, so a prefix
// convention is not an exhaustive safe-format guarantee. Reasoning whose
// provenance cannot be established locally therefore survives the initial
// transform, and the one-shot 400 invalid_encrypted_content recovery owns a
// stale sealed blob instead.
//
// Every assertion below reads shipped behavior: the real transform, the real
// executor and the real public path. Only the transport is mocked. There is no
// test-only re-implementation of either rule.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";

const transport = vi.hoisted(() => ({ fetch: vi.fn() }));
vi.mock("../../open-sse/utils/proxyFetch.js", async (original) => ({ ...(await original()), proxyAwareFetch: transport.fetch }));

import { CodexExecutor, dropForeignReasoningItems } from "../../open-sse/executors/codex.js";

// ── fixtures ────────────────────────────────────────────────────────────────
// rs_<hex> is OpenAI's own reasoning id; rs_<uuid> is the shape another
// provider (Grok Build) uses. The blob shapes are deliberately arbitrary:
// nothing here is read as a prefix convention.
const OPENAI_ID = "rs_68c0f1e2a3b4c5d6e7f8091a2b3c4d5e";
const FOREIGN_ID = "rs_aca4e4a2-50fa-9d40-a12a-cb7e1f0d2c3b";
const UNKNOWN_ID = "rs_not-a-uuid";
const SEALED_BLOB = "gAAAAABsealed-openai-blob";
const OPAQUE_IDLESS = "opaque-idless-blob";
const OPAQUE_UNKNOWN_ID = "opaque-unknown-id-blob";
const FOREIGN_BLOB = "opaque-foreign-blob";
// Distinctive markers so a leak into a log line or an error body is visible.
const CIPHERTEXT_MARKER = "CIPHERTEXT-MARKER-5141";
const TOKEN_MARKER = "FIXTURE-ACCESS-TOKEN-5141";

const credentials = {
  connectionId: "fixture-connection",
  accessToken: TOKEN_MARKER,
  providerSpecificData: { workspaceId: "fixture-workspace" },
};

const user = (text) => ({ type: "message", role: "user", content: [{ type: "input_text", text }] });
const assistant = (text) => ({ type: "message", role: "assistant", content: [{ type: "output_text", text }] });
const sealedReasoning = (id, blob) => ({
  type: "reasoning",
  ...(id === undefined ? {} : { id }),
  summary: [{ type: "summary_text", text: `summary of ${blob}` }],
  encrypted_content: blob,
});

const transform = (input) => new CodexExecutor().transformRequest(
  "gpt-6.1-sol",
  { model: "gpt-6.1-sol", input },
  true,
  credentials,
);

const executorFor = () => {
  const executor = new CodexExecutor();
  executor.config = { ...executor.config, baseUrl: "https://api.openai.test/v1/responses", baseUrls: undefined };
  return executor;
};

const invalidEncryptedContent = () => Response.json({
  error: {
    code: "invalid_encrypted_content",
    message: "The encrypted content could not be verified. Reason: Encrypted content could not be decrypted or parsed.",
  },
}, { status: 400 });

const sseOk = () => new Response(new ReadableStream({
  start(controller) {
    controller.enqueue(new TextEncoder().encode("event: response.output_text.delta\n"));
    controller.enqueue(new TextEncoder().encode(
      `data: ${JSON.stringify({ type: "response.output_text.delta", delta: "hi" })}\n\n`,
    ));
    controller.close();
  },
}), { status: 200, headers: { "Content-Type": "text/event-stream" } });

// A finished Codex turn that carries output. The public path benches an
// account whose stream ends without content, so the public-path fixtures must
// deliver a content frame or they would measure the empty-stream rule
// instead of this policy.
const sseCompleted = () => {
  const response = {
    id: "resp_1",
    object: "response",
    status: "completed",
    model: "gpt-6.1-sol",
    output: [{ type: "message", id: "msg_1", role: "assistant", content: [{ type: "output_text", text: "ok" }] }],
    usage: { input_tokens: 3, output_tokens: 1, total_tokens: 4 },
  };
  const delta = `event: response.output_text.delta\ndata: ${JSON.stringify({ type: "response.output_text.delta", delta: "ok" })}\n\n`;
  const completed = `event: response.completed\ndata: ${JSON.stringify({ type: "response.completed", response })}\n\n`;
  return new Response(`${delta}${completed}`, {
    status: 200,
    headers: { "Content-Type": "text/event-stream" },
  });
};

const sentBodies = () => transport.fetch.mock.calls.map(([, init]) => JSON.parse(init.body));
const headerOf = (call, name) => {
  const headers = call?.[1]?.headers;
  if (!headers) return undefined;
  if (typeof headers.get === "function") return headers.get(name);
  const wanted = name.toLowerCase();
  const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === wanted);
  return key === undefined ? undefined : headers[key];
};

const UNIT_DIR = path.dirname(fileURLToPath(import.meta.url));
const FROZEN_PROOF_FILES = [
  "codex-opaque-recovery-policy-5141.test.js",
  "glm-frozen-budget-policy-4774.test.js",
  "codex-foreign-reasoning-5141.test.js",
  "glm-always-on-thinking.test.js",
  "glm-5-3-flash-thinking-cannot-disable.test.js",
  "omni-glm-anthropic-thinking-budget.test.js",
];

afterEach(() => {
  transport.fetch.mockReset();
  vi.restoreAllMocks();
});

describe("#2034 frozen #5141 proof set", () => {
  it("keeps the two new proofs and the four immutable controls on disk", () => {
    for (const file of FROZEN_PROOF_FILES) {
      expect(fs.existsSync(path.join(UNIT_DIR, file)), file).toBe(true);
    }
  });
});

describe("#2034 frozen #5141 — initial transform keeps unknown-provenance reasoning", () => {
  it("keeps the sealed OpenAI item, the idless blob, the unknown id and the plain summary", () => {
    const body = transform([
      user("first"),
      sealedReasoning(OPENAI_ID, SEALED_BLOB),
      sealedReasoning(FOREIGN_ID, FOREIGN_BLOB),
      sealedReasoning(undefined, OPAQUE_IDLESS),
      sealedReasoning(UNKNOWN_ID, OPAQUE_UNKNOWN_ID),
      { type: "reasoning", summary: [{ type: "summary_text", text: "plain summary" }] },
      assistant("from codex"),
      user("next"),
    ]);

    const reasoning = body.input.filter((item) => item.type === "reasoning");
    // Only the UUID-identified foreign item leaves; every other reasoning
    // item survives the initial transform.
    expect(reasoning).toHaveLength(4);
    expect(reasoning.map((item) => item.encrypted_content))
      .toEqual([SEALED_BLOB, OPAQUE_IDLESS, OPAQUE_UNKNOWN_ID, undefined]);
    expect(reasoning.find((item) => item.summary?.[0]?.text === "plain summary")).toBeTruthy();
  });

  it("drops the UUID-identified foreign item before the ids are normalized away", () => {
    const raw = {
      input: [
        user("first"),
        sealedReasoning(OPENAI_ID, SEALED_BLOB),
        sealedReasoning(FOREIGN_ID, FOREIGN_BLOB),
        sealedReasoning(undefined, OPAQUE_IDLESS),
        sealedReasoning(UNKNOWN_ID, OPAQUE_UNKNOWN_ID),
        { type: "reasoning", summary: [{ type: "summary_text", text: "plain summary" }] },
      ],
    };

    expect(dropForeignReasoningItems(raw)).toBe(1);
    expect(raw.input.some((item) => item.id === FOREIGN_ID)).toBe(false);

    const body = transform([
      user("first"),
      sealedReasoning(OPENAI_ID, SEALED_BLOB),
      sealedReasoning(FOREIGN_ID, FOREIGN_BLOB),
      sealedReasoning(undefined, OPAQUE_IDLESS),
      sealedReasoning(UNKNOWN_ID, OPAQUE_UNKNOWN_ID),
      { type: "reasoning", summary: [{ type: "summary_text", text: "plain summary" }] },
    ]);
    const reasoning = body.input.filter((item) => item.type === "reasoning");

    // The foreign item is gone, with its summary, not merely its blob.
    expect(reasoning.some((item) => item.id === FOREIGN_ID)).toBe(false);
    expect(reasoning.some((item) => item.summary?.[0]?.text === `summary of ${FOREIGN_BLOB}`)).toBe(false);
    // The retained OpenAI item still carries its id in the transformed body,
    // so the identifying id was intact when the drop ran: the drop happens
    // before any id normalization, not after it.
    expect(reasoning[0].id).toBe(OPENAI_ID);
    expect(reasoning[0].encrypted_content).toBe(SEALED_BLOB);
  });

  it("keeps the messages and the tool call/output pair", () => {
    const body = transform([
      user("first"),
      { type: "function_call", id: "fc_1", call_id: "call_1", name: "get_weather", arguments: "{}" },
      { type: "function_call_output", call_id: "call_1", output: "sunny" },
      assistant("from codex"),
      user("next"),
    ]);

    const texts = body.input.filter((item) => item.type === "message").map((item) => item.content[0].text);
    expect(texts).toEqual(expect.arrayContaining(["first", "from codex", "next"]));

    const call = body.input.find((item) => item.type === "function_call");
    const output = body.input.find((item) => item.type === "function_call_output");
    expect(call.call_id).toBe("call_1");
    expect(call.name).toBe("get_weather");
    expect(output.call_id).toBe("call_1");
    expect(output.output).toBe("sunny");
  });
});

describe("#2034 frozen #5141 — one-shot invalid_encrypted_content recovery", () => {
  const replayBody = () => ({
    model: "gpt-6.1-sol",
    input: [
      user("first"),
      sealedReasoning(OPENAI_ID, CIPHERTEXT_MARKER),
      assistant("from codex"),
      user("next"),
    ],
  });

  it("retries once with the ciphertext stripped, on the same account", async () => {
    transport.fetch.mockResolvedValueOnce(invalidEncryptedContent()).mockResolvedValueOnce(sseOk());

    const result = await executorFor().execute({
      model: "gpt-6.1-sol",
      body: replayBody(),
      stream: true,
      credentials,
      requestContext: { compact: false },
    });
    await result.response.text();

    expect(result.response.status).toBe(200);
    expect(transport.fetch).toHaveBeenCalledTimes(2);

    const [first, second] = sentBodies();
    expect(first.input.some((item) => item.encrypted_content === CIPHERTEXT_MARKER)).toBe(true);
    // The stripped retry keeps the reasoning item and its summary; only the
    // unverifiable ciphertext is removed.
    const stripped = second.input.find((item) => item.type === "reasoning");
    expect(stripped).toBeTruthy();
    expect(stripped.encrypted_content).toBeUndefined();
    expect(stripped.summary[0].text).toBe(`summary of ${CIPHERTEXT_MARKER}`);

    // Same account on both attempts: identical credential and account binding.
    expect(headerOf(transport.fetch.mock.calls[0], "authorization"))
      .toBe(headerOf(transport.fetch.mock.calls[1], "authorization"));
    expect(headerOf(transport.fetch.mock.calls[0], "chatgpt-account-id")).toBe("fixture-workspace");
    expect(headerOf(transport.fetch.mock.calls[1], "chatgpt-account-id")).toBe("fixture-workspace");
  });

  it("does not attempt a third recovery when the stripped retry is refused again", async () => {
    transport.fetch.mockResolvedValue(invalidEncryptedContent());

    const result = await executorFor().execute({
      model: "gpt-6.1-sol",
      body: replayBody(),
      stream: true,
      credentials,
      requestContext: { compact: false },
    });
    const errorText = await result.response.text();

    expect(transport.fetch).toHaveBeenCalledTimes(2);
    expect(result.response.status).toBe(400);
    expect(errorText).not.toContain(CIPHERTEXT_MARKER);
  });

  it("does not recover from an unrelated refusal", async () => {
    transport.fetch.mockResolvedValue(Response.json({
      error: { code: "invalid_request_error", message: "unrelated refusal" },
    }, { status: 400 }));

    const result = await executorFor().execute({
      model: "gpt-6.1-sol",
      body: replayBody(),
      stream: true,
      credentials,
      requestContext: { compact: false },
    });
    await result.response.text();

    expect(transport.fetch).toHaveBeenCalledTimes(1);
    expect(result.response.status).toBe(400);
  });

  it("does not recover from an unrelated server error", async () => {
    transport.fetch.mockResolvedValue(new Response("upstream exploded", { status: 500 }));

    const result = await executorFor().execute({
      model: "gpt-6.1-sol",
      body: replayBody(),
      stream: true,
      credentials,
      requestContext: { compact: false },
    });
    await result.response.text();

    expect(transport.fetch).toHaveBeenCalledTimes(1);
    expect(result.response.status).toBe(500);
  });

  it("does not retry when the refused request had no encrypted reasoning to strip", async () => {
    transport.fetch.mockResolvedValue(invalidEncryptedContent());

    const result = await executorFor().execute({
      model: "gpt-6.1-sol",
      body: { model: "gpt-6.1-sol", input: [user("first"), assistant("from codex"), user("next")] },
      stream: true,
      credentials,
      requestContext: { compact: false },
    });
    await result.response.text();

    expect(transport.fetch).toHaveBeenCalledTimes(1);
    expect(result.response.status).toBe(400);
  });

  it("respects a cancellation that arrives with the refusal", async () => {
    const controller = new AbortController();
    transport.fetch.mockImplementation(async () => {
      controller.abort(new Error("cancelled by the client"));
      return invalidEncryptedContent();
    });

    const error = await executorFor().execute({
      model: "gpt-6.1-sol",
      body: replayBody(),
      stream: true,
      credentials,
      signal: controller.signal,
      requestContext: { compact: false },
    }).then(() => null, (reason) => reason);

    // The cancellation surfaces as an abort instead of a retry.
    expect(error?.name).toBe("AbortError");
    // The refusal was seen, but the cancelled request never reached the
    // stripped retry.
    expect(transport.fetch).toHaveBeenCalledTimes(1);
  });

  it("keeps the ciphertext and the credential out of the logs and the error body", async () => {
    const log = { info: vi.fn(), warn: vi.fn(), debug: vi.fn(), error: vi.fn() };
    const consoleSpy = vi.spyOn(console, "log").mockImplementation(() => {});
    transport.fetch.mockResolvedValueOnce(invalidEncryptedContent()).mockResolvedValueOnce(sseOk());

    const result = await executorFor().execute({
      model: "gpt-6.1-sol",
      body: replayBody(),
      stream: true,
      credentials,
      log,
      requestContext: { compact: false },
    });
    const responseText = await result.response.text();

    const logged = [
      ...log.info.mock.calls, ...log.warn.mock.calls, ...log.debug.mock.calls, ...log.error.mock.calls,
    ].flat().filter((value) => typeof value === "string").join("\n");
    const printed = consoleSpy.mock.calls.flat().filter((value) => typeof value === "string").join("\n");

    for (const text of [logged, printed, responseText]) {
      expect(text).not.toContain(CIPHERTEXT_MARKER);
      expect(text).not.toContain(TOKEN_MARKER);
    }
    // The recovery still happened, so the absence is a real redaction and not
    // a skipped code path.
    expect(transport.fetch).toHaveBeenCalledTimes(2);
  });
});

// ── public path ─────────────────────────────────────────────────────────────
// The public handler is the shipped /v1/responses entry. It runs the same
// executor, so the account-switch rule is observable end to end: ciphertext
// is bound to the account that sealed it, so a request that moves to another
// account must not carry it.
const originalDataDir = process.env.DATA_DIR;
const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-5141-policy-"));
let db;
let handleChat;

beforeAll(async () => {
  process.env.DATA_DIR = tempDir;
  vi.stubGlobal("fetch", transport.fetch);
  db = await import("../../src/lib/db/index.js");
  await db.initDb();
  await db.updateSettings({ requireApiKey: false });
  for (const [name, priority] of [["first", 1], ["second", 2]]) {
    await db.createProviderConnection({
      provider: "codex",
      authType: "apikey",
      apiKey: `synthetic-${name}-account`,
      name,
      priority,
    });
  }
  ({ handleChat } = await import("../../src/sse/handlers/chat.js"));
});

afterAll(() => {
  vi.unstubAllGlobals();
  fs.rmSync(tempDir, { recursive: true, force: true });
  if (originalDataDir === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = originalDataDir;
});

const publicRequest = (input) => new Request("http://localhost/v1/responses", {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ model: "codex/gpt-6.1-sol", stream: true, store: false, input }),
});

describe("#2034 frozen #5141 — public path", () => {
  it("strips the ciphertext and retries once on the same account", async () => {
    transport.fetch.mockImplementation(async () => (
      transport.fetch.mock.calls.length === 1 ? invalidEncryptedContent() : sseCompleted()
    ));

    const result = await handleChat(publicRequest([
      user("first"),
      sealedReasoning(OPENAI_ID, CIPHERTEXT_MARKER),
      user("next"),
    ]));
    expect(result.status).toBe(200);
    await result.text();

    expect(transport.fetch).toHaveBeenCalledTimes(2);
    const [first, second] = sentBodies();
    expect(first.input.some((item) => item.encrypted_content === CIPHERTEXT_MARKER)).toBe(true);
    expect(second.input.some((item) => item.encrypted_content === CIPHERTEXT_MARKER)).toBe(false);
    // One account served both attempts.
    expect(new Set(transport.fetch.mock.calls.map((call) => headerOf(call, "authorization"))).size).toBe(1);
  });

  it("strips the ciphertext before a request moves to another account", async () => {
    transport.fetch.mockImplementation(async () => (
      transport.fetch.mock.calls.length === 1
        ? Response.json({ error: { type: "usage_limit_reached", message: "The usage limit has been reached" } }, { status: 429 })
        : sseCompleted()
    ));

    const result = await handleChat(publicRequest([
      user("first"),
      sealedReasoning(OPENAI_ID, CIPHERTEXT_MARKER),
      user("next"),
    ]));
    expect(result.status).toBe(200);
    await result.text();

    expect(transport.fetch).toHaveBeenCalledTimes(2);
    const [first, second] = sentBodies();
    expect(first.input.some((item) => item.encrypted_content === CIPHERTEXT_MARKER)).toBe(true);
    expect(second.input.some((item) => item.encrypted_content === CIPHERTEXT_MARKER)).toBe(false);
    // A different account served the second attempt.
    expect(new Set(transport.fetch.mock.calls.map((call) => headerOf(call, "authorization"))).size).toBe(2);
  });
});
