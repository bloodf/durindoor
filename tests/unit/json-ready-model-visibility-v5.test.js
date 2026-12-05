// @vitest-environment happy-dom
/**
 * Mounted proof for the model visibility controls on the shared JSON client.
 *
 * The component, the client and the settings store are the shipped modules; only fetch is
 * synthetic. The client spies call through, so each assertion on the wire is an assertion on
 * what the real client sent.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import api from "@/shared/utils/api.js";
import useSettingsStore from "@/store/settingsStore.js";
import ModelVisibilityControls from "../../src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx";

const URL_OPENAI = "/api/provider-models?provider=openai";
const LOADING = "Loading model visibility...";
const NULL_BODY = "Cannot read properties of null (reading 'error')";
const MODELS = [{ id: "gpt-a" }, { id: "gpt-b" }];

let host;
let root;
let fetchMock;
let get;
let patch;

const reply = (body, status = 200, statusText = "") => new Response(body, { status, statusText });
const json = (data, status = 200) => reply(JSON.stringify(data), status);
const snapshot = (records = {}, providerCombosOnly = false) => ({ records: { openai: records }, providerCombosOnly });

function deferred() {
  let resolve;
  let reject;
  const promise = new Promise((res, rej) => { resolve = res; reject = rej; });
  return { promise, resolve, reject };
}

/** A response whose headers have arrived and whose body is still on the way. */
function pendingBody(status = 200) {
  const body = deferred();
  const read = vi.fn(() => body.promise);
  return { response: { ok: status >= 200 && status < 300, status, statusText: "", json: read }, body, read };
}

/** Each entry answers one fetch, in order. An unexpected extra request never settles. */
function answer(...replies) {
  for (const next of replies) fetchMock.mockImplementationOnce(() => Promise.resolve(next));
}

const flush = () => act(async () => { await new Promise((resolve) => setTimeout(resolve, 0)); });
async function render(provider = "openai") {
  await act(async () => root.render(React.createElement(ModelVisibilityControls, { provider, models: MODELS, customModels: [] })));
  await flush();
}
async function settle(step) {
  await act(async () => { step(); });
  await flush();
}

const select = (id) => host.querySelector(`[aria-label="Visibility for ${id}"]`);
const checkbox = () => host.querySelector('input[type="checkbox"]');
const alertText = () => host.querySelector('[role="alert"]')?.firstChild.textContent ?? null;
const notices = () => [...host.querySelectorAll('[role="status"]')].map((node) => node.textContent);

async function choose(element, value) {
  await act(async () => {
    element.value = value;
    element.dispatchEvent(new Event("change", { bubbles: true }));
  });
  await flush();
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  fetchMock = vi.fn(() => new Promise(() => {}));
  vi.stubGlobal("fetch", fetchMock);
  get = vi.spyOn(api, "get");
  patch = vi.spyOn(api, "patch");
  useSettingsStore.getState().invalidate();
  useSettingsStore.setState({ settings: null, error: null });
  host = document.createElement("div");
  document.body.append(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("model visibility requests", () => {
  it("loads with a bare, abortable, no-store GET on the encoded provider", async () => {
    answer(json({ records: {}, providerCombosOnly: false }));
    await render("custom node&1");

    expect(get).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls).toStrictEqual([
      ["/api/provider-models?provider=custom%20node%261", { cache: "no-store", signal: expect.any(AbortSignal) }],
    ]);
    expect(select("gpt-a")).toBeTruthy();
  });

  it("patches one model with its modality, then reloads and reports the save", async () => {
    answer(json(snapshot()), json({}), json(snapshot({ "gpt-a": { visibilityModalities: { chat: "hidden" } } })));
    await render();
    await choose(host.querySelector('[aria-label="Visibility scope"]'), "chat");
    await choose(select("gpt-a"), "hidden");

    expect(patch).toHaveBeenCalledTimes(1);
    expect(get).toHaveBeenCalledTimes(2);
    expect(fetchMock.mock.calls.slice(1)).toStrictEqual([
      [URL_OPENAI, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ modelIds: ["gpt-a"], visibilityMode: "hidden", modality: "chat" }),
      }],
      [URL_OPENAI, { cache: "no-store", signal: undefined }],
    ]);
    expect(select("gpt-a").value).toBe("hidden");
    expect(select("gpt-a").disabled).toBe(false);
    expect(notices()).toEqual(["Saved visibility for gpt-a."]);
    expect(alertText()).toBeNull();
  });

  it("omits the modality for the all-modalities scope", async () => {
    answer(json(snapshot()), json({}), json(snapshot()));
    await render();
    await choose(select("gpt-b"), "combos_only");

    expect(fetchMock.mock.calls[1][1].body).toBe(JSON.stringify({ modelIds: ["gpt-b"], visibilityMode: "combos_only" }));
  });
});

const REFUSALS = [
  ["the server error", () => json({ error: "Visibility denied" }, 403), "Visibility denied"],
  ["an object without error", () => reply("{}", 503, "Service Unavailable"), "Request failed (503)"],
  ["an empty error", () => json({ error: "" }, 409), "Request failed (409)"],
  ["a malformed body", () => reply("<html>", 502, "Bad Gateway"), "Request failed (502)"],
  ["an empty body", () => reply("", 500, "Internal Server Error"), "Request failed (500)"],
  ["a JSON null body", () => reply("null", 500, "Internal Server Error"), NULL_BODY],
];

describe("HTTP refusals", () => {
  it.each(REFUSALS)("shows %s for a refused load and reloads on retry", async (_name, refusal, message) => {
    answer(refusal(), json(snapshot()));
    await render();

    expect(alertText().trim()).toBe(message);
    expect(select("gpt-a")).toBeNull();

    await settle(() => host.querySelector('[role="alert"] button').click());
    expect(alertText()).toBeNull();
    expect(select("gpt-a")).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it.each(REFUSALS)("shows %s for a refused save without reloading", async (_name, refusal, message) => {
    answer(json(snapshot()), refusal());
    await render();
    await choose(select("gpt-a"), "hidden");

    expect(alertText().trim()).toBe(message);
    expect(notices()).toEqual([]);
    expect(select("gpt-a").value).toBe("");
    expect(select("gpt-a").disabled).toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("reports a refused reload after an accepted save and keeps the previous snapshot", async () => {
    answer(json(snapshot()), json({}), json({ error: "Reload denied" }, 500));
    await render();
    await choose(select("gpt-a"), "hidden");

    expect(alertText().trim()).toBe("Reload denied");
    expect(notices()).toEqual([]);
    expect(select("gpt-a").value).toBe("");
    expect(select("gpt-a").disabled).toBe(false);
  });
});

const UNREADABLE = [
  ["malformed 200", () => reply("<html>")],
  ["empty 200", () => reply("")],
  ["204", () => reply(null, 204)],
  ["205", () => reply(null, 205)],
];

describe("successful bodies", () => {
  it.each(UNREADABLE)("treats a %s load as an empty snapshot", async (_name, unreadable) => {
    answer(unreadable());
    await render();

    expect(alertText()).toBeNull();
    expect(notices()).toEqual([]);
    expect(checkbox().checked).toBe(false);
    expect(select("gpt-a").value).toBe("");
  });

  it.each([204, 205])("still parses a %i load that has a readable body", async (status) => {
    const { response, body, read } = pendingBody(status);
    body.resolve(snapshot({}, true));
    answer(response);
    await render();

    expect(read).toHaveBeenCalledTimes(1);
    expect(checkbox().checked).toBe(true);
  });

  it("keeps a parsed null load as no snapshot", async () => {
    answer(reply("null"));
    await render();

    expect(alertText()).toBeNull();
    expect(notices()).toEqual([LOADING]);
    expect(select("gpt-a")).toBeNull();
  });

  it.each([...UNREADABLE, ["null 200", () => reply("null")]])("reloads and reports a save answered by a %s", async (_name, accepted) => {
    answer(json(snapshot()), accepted(), json(snapshot({ "gpt-a": { visibilityMode: "hidden" } })));
    await render();
    await choose(select("gpt-a"), "hidden");

    expect(select("gpt-a").value).toBe("hidden");
    expect(notices()).toEqual(["Saved visibility for gpt-a."]);
    expect(alertText()).toBeNull();
  });

  it("returns to loading when the reload after a save parses null", async () => {
    answer(json(snapshot()), json({}), reply("null"));
    await render();
    await choose(select("gpt-a"), "hidden");

    expect(select("gpt-a")).toBeNull();
    expect(notices()).toEqual(["Saved visibility for gpt-a.", LOADING]);
  });
});

describe("pending bodies", () => {
  it("stays busy until both the save body and the reload body have been read", async () => {
    const saved = pendingBody();
    const reloaded = pendingBody();
    answer(json(snapshot()), saved.response, reloaded.response);
    await render();
    await choose(select("gpt-a"), "hidden");

    expect(saved.read).toHaveBeenCalledTimes(1);
    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(select("gpt-a").disabled).toBe(true);
    expect(host.textContent).toContain("Saving...");

    await settle(() => saved.body.resolve({}));
    expect(fetchMock).toHaveBeenCalledTimes(3);
    expect(select("gpt-a").disabled).toBe(true);
    expect(notices()).toEqual([]);

    await settle(() => reloaded.body.resolve(snapshot({ "gpt-a": { visibilityMode: "hidden" } })));
    expect(select("gpt-a").disabled).toBe(false);
    expect(select("gpt-a").value).toBe("hidden");
    expect(notices()).toEqual(["Saved visibility for gpt-a."]);
  });

  it("waits for a refusal body before reporting a refused save", async () => {
    const refused = pendingBody(500);
    answer(json(snapshot()), refused.response);
    await render();
    await choose(select("gpt-a"), "hidden");

    expect(alertText()).toBeNull();
    expect(select("gpt-a").disabled).toBe(true);

    await settle(() => refused.body.resolve({ error: "Late refusal" }));
    expect(alertText().trim()).toBe("Late refusal");
    expect(select("gpt-a").disabled).toBe(false);
  });
});

describe("transport failures", () => {
  const failures = [
    ["a network error", () => new TypeError("Failed to fetch"), "Failed to fetch"],
    ["an abort the component did not ask for", () => new DOMException("Request aborted upstream", "AbortError"), "Request aborted upstream"],
    ["a non-HTTP error that has a status", () => Object.assign(new Error("Proxy refused"), { status: 407 }), "Proxy refused"],
  ];

  it.each(failures)("passes %s through for load and save", async (_name, failure, message) => {
    fetchMock.mockImplementationOnce(() => Promise.reject(failure()));
    await render();
    expect(alertText().trim()).toBe(message);

    answer(json(snapshot()));
    await settle(() => host.querySelector('[role="alert"] button').click());
    fetchMock.mockImplementationOnce(() => Promise.reject(failure()));
    await choose(select("gpt-a"), "hidden");

    expect(alertText().trim()).toBe(message);
    expect(notices()).toEqual([]);
    expect(select("gpt-a").disabled).toBe(false);
  });

  it("uses the load and save labels for a failure without a message", async () => {
    fetchMock.mockImplementationOnce(() => Promise.reject(new Error("")));
    await render();
    expect(alertText().trim()).toBe("Could not load model visibility.");

    answer(json(snapshot()));
    await settle(() => host.querySelector('[role="alert"] button').click());
    fetchMock.mockImplementationOnce(() => Promise.reject(new Error("")));
    await choose(select("gpt-a"), "hidden");
    expect(alertText().trim()).toBe("Could not save model visibility. Try again.");
  });
});

describe("superseded loads", () => {
  const current = () => json({ records: { anthropic: {} }, providerCombosOnly: false });

  it("never reads or publishes a response that arrives after the provider changed", async () => {
    const stale = deferred();
    const late = pendingBody();
    fetchMock.mockImplementationOnce(() => stale.promise);
    await render();
    answer(current());
    await render("anthropic");

    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    expect(fetchMock.mock.calls[1][1].signal.aborted).toBe(false);

    await settle(() => stale.resolve(late.response));
    expect(late.read).not.toHaveBeenCalled();
    expect(checkbox().checked).toBe(false);
    expect(alertText()).toBeNull();
  });

  it.each([
    ["a stale snapshot", 200, (body) => body.resolve(snapshot({ "stale-model": {} }, true))],
    ["a body read that aborted", 200, (body) => body.reject(new DOMException("aborted", "AbortError"))],
    ["a late refusal", 500, (body) => body.resolve({ error: "Stale refusal" })],
  ])("ignores %s read after the provider changed", async (_name, status, finish) => {
    const stale = pendingBody(status);
    answer(stale.response, current());
    await render();
    expect(stale.read).toHaveBeenCalledTimes(1);
    await render("anthropic");

    await settle(() => finish(stale.body));
    expect(select("gpt-a")).toBeTruthy();
    expect(select("stale-model")).toBeNull();
    expect(checkbox().checked).toBe(false);
    expect(alertText()).toBeNull();
  });

  it("aborts the in-flight load on unmount", async () => {
    const stale = deferred();
    fetchMock.mockImplementationOnce(() => stale.promise);
    await render();
    await act(async () => root.unmount());

    expect(fetchMock.mock.calls[0][1].signal.aborted).toBe(true);
    await settle(() => stale.reject(new DOMException("aborted", "AbortError")));
    expect(host.textContent).toBe("");
    root = createRoot(host);
  });
});

describe("provider default save", () => {
  /** The settings endpoints answer by URL; the visibility reads are scripted. */
  function serve(...reads) {
    fetchMock.mockImplementation(async (url, init = {}) => {
      if (url === "/api/settings") return json({ combosOnlyProviders: init.method === "PATCH" ? ["openai"] : [] });
      if (url === "/api/provider-nodes") return json({ nodes: [] });
      return reads.shift();
    });
  }
  const visibilityReads = () => fetchMock.mock.calls.filter(([url]) => url === URL_OPENAI);

  it("reloads through the shared client after the settings store accepts it", async () => {
    serve(json(snapshot()), json(snapshot({}, true)));
    await render();
    await settle(() => checkbox().click());

    expect(visibilityReads()[1]).toStrictEqual([URL_OPENAI, { cache: "no-store", signal: undefined }]);
    expect(patch.mock.calls.map(([url]) => url)).toEqual(["/api/settings"]);
    expect(checkbox().checked).toBe(true);
    expect(notices()).toEqual(["Provider default saved."]);
  });

  it("reports a refused reload and releases the controls", async () => {
    serve(json(snapshot()), reply("", 503, "Service Unavailable"));
    await render();
    await settle(() => checkbox().click());

    expect(alertText().trim()).toBe("Request failed (503)");
    expect(notices()).toEqual([]);
    expect(checkbox().disabled).toBe(false);
  });
});
