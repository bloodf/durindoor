import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getExecutor, hasSpecializedExecutor } from "../../open-sse/executors/index.js";
import { GigaChatExecutor } from "../../open-sse/executors/gigachat.js";
import { STAGED_PROVIDERS } from "../../open-sse/providers/staged.js";
import { __setOriginalFetchForTesting } from "../../open-sse/utils/proxyFetch.js";
import { ROLE } from "../../open-sse/translator/schema/index.js";

const oauth = "https://ngw.devices.sberbank.ru:9443/api/v2/oauth";
const chat = "https://api.giga.chat/v1/chat/completions";
const input = (stream = false) => ({ model: "GigaChat-2-Max", body: { messages: [{ role: ROLE.USER, content: "hello" }] }, stream, credentials: { apiKey: "synthetic-basic-key" }, proxyOptions: { disableEnvProxy: true } });
let network;
let restore;
let executor;
beforeEach(() => {
  executor = getExecutor("gigachat");
  executor.tokenCache?.clear();
  network = vi.fn(async () => { throw new Error("unexpected provider request"); });
  restore = __setOriginalFetchForTesting(network);
});
afterEach(() => restore());

describe("registered GigaChat production dispatch", () => {
  it("selects the token-exchanging executor and removes its staged marker", () => {
    expect(executor).toBeInstanceOf(GigaChatExecutor);
    expect(hasSpecializedExecutor("gigachat")).toBe(true);
    expect(STAGED_PROVIDERS.gigachat).toBeUndefined();
  });
  it.each([false, true])("exchanges Basic only at OAuth and sends Bearer to chat (stream=%s)", async stream => {
    network.mockImplementation(async (url, options) => {
      if (String(url) === oauth) {
        expect(options.headers.Authorization).toBe("Basic synthetic-basic-key");
        expect(options.redirect).toBe("error");
        expect(options.body.get("scope")).toBe("GIGACHAT_API_PERS");
        return Response.json({ access_token: "synthetic-access-token", expires_in: 3600 });
      }
      expect(String(url)).toBe(chat);
      expect(options.headers.Authorization).toBe("Bearer synthetic-access-token");
      expect(options.headers.Authorization).not.toContain("synthetic-basic-key");
      return Response.json({ choices: [] });
    });
    const result = await executor.execute(input(stream));
    expect(result.response.status).toBe(200);
    expect(network).toHaveBeenCalledTimes(2);
    expect(network.mock.calls.map(([url]) => String(url))).toEqual([oauth, chat]);
  });
  it("never dispatches chat when OAuth refuses the credential", async () => {
    network.mockResolvedValue(Response.json({ error: "denied" }, { status: 401 }));
    await expect(executor.execute(input())).rejects.toThrow("GigaChat token exchange failed with HTTP 401");
    expect(network).toHaveBeenCalledTimes(1);
    expect(String(network.mock.calls[0][0])).toBe(oauth);
  });
  it("reuses only the exchanged token for a repeated credential", async () => {
    network.mockImplementation(async url => String(url) === oauth ? Response.json({ access_token: "cached-access", expires_in: 3600 }) : Response.json({ choices: [] }));
    await executor.execute(input());
    await executor.execute(input());
    expect(network.mock.calls.map(([url]) => String(url))).toEqual([oauth, chat, chat]);
    expect(network.mock.calls.slice(1).every(([, options]) => options.headers.Authorization === "Bearer cached-access")).toBe(true);
  });
  it("does not start OAuth for an already cancelled request", async () => {
    await expect(executor.execute({ ...input(), signal: AbortSignal.abort() })).rejects.toMatchObject({ name: "AbortError" });
    expect(network).not.toHaveBeenCalled();
  });
  it("passes the caller signal through the OAuth exchange", async () => {
    const controller = new AbortController();
    network.mockImplementation(async (url, options) => {
      if (String(url) === oauth) {
        expect(options.signal).toBe(controller.signal);
        controller.abort();
        options.signal.throwIfAborted();
      }
      throw new Error("chat must not dispatch after abort");
    });
    await expect(executor.execute({ ...input(), signal: controller.signal })).rejects.toMatchObject({ name: "AbortError" });
    expect(network).toHaveBeenCalledTimes(1);
  });
});
