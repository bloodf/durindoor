/**
 * #2034: a Blackbox chat body that breaks after the billable POST is terminal unknown work.
 * The public answer is a fixed message; the socket error text never reaches the client,
 * the console or a usage row. Synthetic transport only: nothing here is live Blackbox behavior.
 */
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cookiePublicFlow2034 } from "./helpers/cookiePublicFlow2034.js";

const ORIGIN = "https://app.blackbox.ai", NAME = "next-auth.session-token";
const SESSION = `${ORIGIN}/api/auth/session`, CHAT = `${ORIGIN}/api/chat`;
const A = "synthetic-redaction-account-a", B = "synthetic-redaction-account-b";
const SOCKET = "synthetic socket detail 7f3c", PARTIAL = "synthetic partial 7f3c";
const FIXED = "Blackbox Web chat outcome is unknown; the request was not replayed";
const matrix = [false, true].flatMap((anthropic) => [false, true].map((stream) => [anthropic, stream]));

describe("blackbox-web broken chat body after dispatch (#2034)", () => {
  let flow;
  beforeEach(async () => { flow = await cookiePublicFlow2034("blackbox-web"); });
  afterEach(async () => { await flow?.close(); flow = undefined; });

  async function accounts() {
    const a = await flow.imported({ action: "create", name: "Redaction A" }, { origin: ORIGIN, cookies: [{ name: NAME, value: A }] });
    const b = await flow.imported({ action: "create", name: "Redaction B" }, { origin: ORIGIN, cookies: [{ name: NAME, value: B }] });
    await flow.db.updateProviderConnection(a.id, { priority: 1 });
    await flow.db.updateProviderConnection(b.id, { priority: 2 });
    const key = await flow.db.createApiKey("blackbox-redaction", "synthetic-machine", [], null, null, { providerConnectionIds: [a.id, b.id] });
    await flow.db.updateSettings({ requireApiKey: true });
    return { a, b, da: await flow.bind(a.id, "a"), key, headers: { authorization: `Bearer ${key.key}` } };
  }
  const brokenBody = () => new Response(new ReadableStream({
    start(controller) { controller.enqueue(new TextEncoder().encode(PARTIAL)); controller.error(new Error(SOCKET)); },
  }));
  const urls = () => flow.network.mock.calls.map(([url]) => String(url));
  const consoleText = () => JSON.stringify(flow.logs.flatMap((spy) => spy.mock.calls.map((args) => args.map(String))));
  const rows = () => flow.usage.mock.calls.map(([row]) => row);

  it.each(matrix)("answers a fixed redacted error for the admitted key anthropic=%s stream=%s", async (anthropic, stream) => {
    const { da, key, headers } = await accounts();
    flow.network.mockImplementation((url) => String(url).endsWith("/api/auth/session") ? Response.json({}) : brokenBody());
    const response = await flow.dispatch({ model: "blackbox-web/gpt-4", anthropic, stream, headers });
    const text = await response.text();
    expect(response.status, text).toBe(502);
    expect(text).toContain(FIXED);
    // One billable POST on the first account; neither account B nor the outer retry replays it.
    expect(urls()).toEqual([SESSION, CHAT]);
    for (const [, init] of flow.network.mock.calls) {
      expect(init.headers.Cookie).toBe(`${NAME}=${A}`);
      expect(init.dispatcher).toBe(da);
    }
    for (const secret of [SOCKET, PARTIAL, A, B, key.key]) {
      expect(text).not.toContain(secret);
      expect(JSON.stringify([...response.headers])).not.toContain(secret);
      expect(consoleText()).not.toContain(secret);
      expect(JSON.stringify(rows())).not.toContain(secret);
    }
    expect(text).not.toContain("[DONE]");
    expect(text).not.toContain('"finish_reason":"stop"');
    expect(text).not.toContain('"stop_reason":"end_turn"');
    expect(rows().filter((row) => row?.status !== "error")).toEqual([]);
    expect(rows().length).toBeLessThanOrEqual(1);
  });

  it.each(matrix)("keeps a client abort mid-body terminal with no duplicate usage anthropic=%s stream=%s", async (anthropic, stream) => {
    const { headers } = await accounts();
    const controller = new AbortController();
    let sent;
    const dispatched = new Promise((resolve) => { sent = resolve; });
    flow.network.mockImplementation((url) => String(url).endsWith("/api/auth/session") ? Response.json({}) :
      new Response(new ReadableStream({ start(body) { body.enqueue(new TextEncoder().encode(PARTIAL)); sent(); } })));
    const pending = flow.dispatch({ model: "blackbox-web/gpt-4", anthropic, stream, headers, signal: controller.signal });
    await dispatched;
    controller.abort();
    const response = await pending;
    const text = await response.text();
    expect(response.status).toBeGreaterThanOrEqual(400);
    expect(urls()).toEqual([SESSION, CHAT]);
    for (const secret of [PARTIAL, A, B]) {
      expect(text).not.toContain(secret);
      expect(consoleText()).not.toContain(secret);
    }
    expect(rows().filter((row) => row?.status !== "error")).toEqual([]);
    expect(rows().length).toBeLessThanOrEqual(1);
  });
});
