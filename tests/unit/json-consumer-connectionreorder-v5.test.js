// persistConnectionOrder over the shared JSON client: the real module and the
// real client run against an inert fetch.
import { afterEach, describe, expect, it, vi } from "vitest";

import { persistConnectionOrder } from "@/shared/utils/connectionReorder";

const rows = (...ids) => ids.map((id) => ({ id }));
const stubFetch = (implementation) => {
  const fetchMock = vi.fn(implementation);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
};
const reply = (text, status = 200, statusText = "") => async () => new Response(text, { status, statusText });

/** The rejection itself, so its exact message and identity can be asserted. */
const rejectionOf = (promise) => promise.then(
  () => { throw new Error("expected the write to be rejected"); },
  (error) => error,
);

afterEach(() => vi.unstubAllGlobals());

describe("connection reorder JSON flow", () => {
  it("sends one same-origin PUT with the JSON body and content type only", async () => {
    const fetchMock = stubFetch(reply('{"ok":true}'));

    await expect(persistConnectionOrder("openai", rows("b", "a"))).resolves.toBeUndefined();

    expect(fetchMock.mock.calls).toEqual([["/api/providers/reorder", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: '{"providerId":"openai","orderedIds":["b","a"]}',
    }]]);
  });

  it.each(["", "{not json", "null"])("accepts a 200 reply whose body is %j", async (text) => {
    stubFetch(reply(text));

    await expect(persistConnectionOrder("openai", rows("a"))).resolves.toBeUndefined();
  });

  it.each([204, 205])("accepts a %i reply without reading a body", async (status) => {
    const json = vi.fn();
    stubFetch(async () => ({ ok: true, status, json }));

    await expect(persistConnectionOrder("openai", rows("a"))).resolves.toBeUndefined();

    expect(json).not.toHaveBeenCalled();
  });

  it("throws the server's error message for a rejected order", async () => {
    stubFetch(reply('{"error":"Order conflict"}', 409, "Conflict"));

    const error = await rejectionOf(persistConnectionOrder("openai", rows("a")));

    expect(error.message).toBe("Order conflict");
  });

  it.each(["", "<html>oops</html>", "null", "{}", '{"error":""}'])(
    "keeps the fixed label, not the status text, for a rejection with body %j",
    async (text) => {
      stubFetch(reply(text, 500, "Internal Server Error"));

      const error = await rejectionOf(persistConnectionOrder("openai", rows("a")));

      expect(error.message).toBe("Reorder failed (HTTP 500)");
    },
  );

  it.each([
    ["a network failure", new TypeError("fetch failed")],
    ["an abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("passes %s through unchanged", async (_label, failure) => {
    stubFetch(async () => { throw failure; });

    await expect(persistConnectionOrder("openai", rows("a"))).rejects.toBe(failure);
  });

  it("sends a retry after a network failure", async () => {
    const fetchMock = stubFetch(reply('{"ok":true}'));
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));

    await expect(persistConnectionOrder("openai", rows("b", "a"))).rejects.toThrow("fetch failed");
    await expect(persistConnectionOrder("openai", rows("b", "a"))).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
