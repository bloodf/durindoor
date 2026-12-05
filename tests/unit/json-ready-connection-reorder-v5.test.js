/**
 * `persistConnectionOrder` on the shared JSON client: the real queue and the
 * real `api.put`, with synthetic replies at the `fetch` boundary only.
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import { persistConnectionOrder } from "@/shared/utils/connectionReorder";

const rows = (...ids) => ids.map((id) => ({ id }));
const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

/** A fetch whose requests stay open until the test answers or fails them. */
function heldFetch() {
  const requests = [];
  vi.stubGlobal("fetch", vi.fn((...args) => new Promise((resolve, reject) => {
    requests.push({ args, body: JSON.parse(args[1].body), resolve, reject });
  })));
  return requests;
}

/** A real Response whose body stays pending until the test finishes it. */
function pendingReply(status) {
  let controller;
  const response = new Response(new ReadableStream({ start: (c) => { controller = c; } }), { status });
  return {
    response,
    finish(text) {
      controller.enqueue(new TextEncoder().encode(text));
      controller.close();
    },
    fail: (error) => controller.error(error),
  };
}

/** Reports whether a write has settled without awaiting it. */
function track(promise) {
  const state = { settled: false };
  const mark = () => { state.settled = true; };
  promise.then(mark, mark);
  return state;
}

/** Sends one write and answers it with `response`. */
function writeAnswered(response) {
  vi.stubGlobal("fetch", vi.fn(async () => response));
  return persistConnectionOrder("openai", rows("b", "a"));
}

const rejection = (promise) => promise.then(
  () => { throw new Error("expected the write to reject"); },
  (error) => error,
);

afterEach(() => vi.unstubAllGlobals());

describe("persistConnectionOrder wire request", () => {
  it("sends one JSON PUT with the ids as ordered at call time, and resolves undefined", async () => {
    const requests = heldFetch();
    const sorted = rows("b", "a", "c");
    const write = persistConnectionOrder("openai", sorted);
    sorted.reverse();
    await flush();

    expect(requests).toHaveLength(1);
    expect(requests[0].args).toStrictEqual(["/api/providers/reorder", {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: '{"providerId":"openai","orderedIds":["b","a","c"]}',
    }]);
    requests[0].resolve(Response.json({ success: true, connections: [] }));
    await expect(write).resolves.toBeUndefined();
  });
});

describe("persistConnectionOrder accepted replies", () => {
  it.each([
    ["JSON object", 200, '{"success":true}'],
    ["JSON object with an error field", 200, '{"error":"ignored on success"}'],
    ["JSON null", 200, "null"],
    ["empty body", 200, ""],
    ["malformed body", 200, "<html>"],
    ["204", 204, null],
    ["205", 205, null],
  ])("reads the body and resolves for %s", async (_label, status, body) => {
    const response = new Response(body, { status });
    const json = vi.spyOn(response, "json");

    await expect(writeAnswered(response)).resolves.toBeUndefined();
    expect(json).toHaveBeenCalledTimes(1);
  });

  it("holds the write, and the move behind it, until the reply body is read", async () => {
    const requests = heldFetch();
    const first = persistConnectionOrder("openai", rows("b", "a"));
    const second = persistConnectionOrder("openai", rows("a", "b"));
    const firstState = track(first);
    await flush();

    const reply = pendingReply(200);
    requests[0].resolve(reply.response);
    await flush();
    expect(firstState.settled).toBe(false);
    expect(requests).toHaveLength(1);

    reply.finish('{"success":true}');
    await first;
    await flush();
    expect(requests.map((r) => r.body.orderedIds)).toEqual([["b", "a"], ["a", "b"]]);
    requests[1].resolve(Response.json({}));
    await second;
  });

  it("accepts an order whose reply body breaks off mid-read", async () => {
    const reply = pendingReply(200);
    const write = writeAnswered(reply.response);
    await flush();
    reply.fail(new DOMException("The operation was aborted.", "AbortError"));

    await expect(write).resolves.toBeUndefined();
  });
});

describe("persistConnectionOrder rejected replies", () => {
  it.each([
    ["server message", '{"error":"orderedIds must match"}', "orderedIds must match"],
    ["numeric error", '{"error":42}', "42"],
    ["object error", '{"error":{"code":"x"}}', "[object Object]"],
    ["empty error string", '{"error":""}', "Reorder failed (HTTP 409)"],
    ["no error field", '{"message":"nope"}', "Reorder failed (HTTP 409)"],
    ["JSON null", "null", "Reorder failed (HTTP 409)"],
    ["empty body", "", "Reorder failed (HTTP 409)"],
    ["malformed body", "<html>", "Reorder failed (HTTP 409)"],
  ])("rejects with a plain Error for %s", async (_label, body, message) => {
    const error = await rejection(writeAnswered(new Response(body, { status: 409, statusText: "Conflict" })));

    expect(error.constructor).toBe(Error);
    expect(error.message).toBe(message);
    expect(Object.keys(error)).toEqual([]);
  });

  it("waits for a rejected reply body before reporting its message", async () => {
    const reply = pendingReply(500);
    const write = writeAnswered(reply.response);
    const state = track(write);
    const failure = rejection(write);
    await flush();
    expect(state.settled).toBe(false);

    reply.finish('{"error":"late message"}');
    expect((await failure).message).toBe("late message");
  });

  it("keeps the status fallback when a rejected reply body breaks off", async () => {
    const reply = pendingReply(500);
    const failure = rejection(writeAnswered(reply.response));
    await flush();
    reply.fail(new TypeError("terminated"));

    expect((await failure).message).toBe("Reorder failed (HTTP 500)");
  });

  it("rejects the queued moves with the same error without sending them, then accepts new ones", async () => {
    const requests = heldFetch();
    const failures = [rows("b", "a"), rows("a", "b"), rows("b", "a")]
      .map((sorted) => rejection(persistConnectionOrder("openai", sorted)));
    await flush();
    requests[0].resolve(Response.json({ error: "nope" }, { status: 409 }));

    const [first, second, third] = await Promise.all(failures);
    expect(first.message).toBe("nope");
    expect(second).toBe(first);
    expect(third).toBe(first);
    expect(requests).toHaveLength(1);

    const next = persistConnectionOrder("openai", rows("a", "b"));
    await flush();
    expect(requests).toHaveLength(2);
    requests[1].resolve(Response.json({}));
    await next;
  });
});

describe("persistConnectionOrder transport failures", () => {
  it.each([
    ["network error", new TypeError("Failed to fetch")],
    ["abort", new DOMException("The operation was aborted.", "AbortError")],
  ])("passes a %s through unchanged to the write and the move behind it", async (_label, cause) => {
    const requests = heldFetch();
    const first = rejection(persistConnectionOrder("openai", rows("b", "a")));
    const second = rejection(persistConnectionOrder("openai", rows("a", "b")));
    await flush();
    requests[0].reject(cause);

    expect(await first).toBe(cause);
    expect(await second).toBe(cause);
    expect(requests).toHaveLength(1);
  });
});
