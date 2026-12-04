// @vitest-environment happy-dom
/** Mounted production MitmToolCard with the real shared JSON client; fetch is an inert mock. */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import MitmToolCard from "@/app/(dashboard)/dashboard/cli-tools/components/MitmToolCard.js";

// The picker and the image loader are unrelated to this card's transport.
vi.mock("@/shared/components", async () => {
  const { createElement } = await import("react");
  return {
    ModelSelectModal: ({ isOpen, onSelect }) =>
      isOpen ? createElement("button", { type: "button", onClick: () => onSelect({ value: "p/picked" }) }, "Pick model") : null,
  };
});
vi.mock("next/image", () => ({ default: () => null }));

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const DNS_URL = "/api/cli-tools/antigravity-mitm";
const ALIAS_URL = `${DNS_URL}/alias`;
const SECRET = "s3cret-sudo";

const reply = (body, status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn(async () => body) });
// A real Response rejects json() on an empty body, so empty 204/205 replies are modelled this way too.
const unreadable = (status = 200) => ({ ok: status >= 200 && status < 300, status, json: vi.fn(async () => { throw new SyntaxError("bad JSON"); }) });
const json = (method, body) => ({ method, headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
const deferred = () => {
  let resolve;
  const promise = new Promise((done) => { resolve = done; });
  return { promise, resolve };
};

const kiro = { id: "kiro", name: "Kiro", image: "/kiro.png", defaultModels: [{ alias: "auto", name: "Auto" }] };
const cursor = { ...kiro, id: "cursor", name: "Cursor" };

let root, container, fetchMock, props, consoleSpies;

const render = (next = {}) => {
  props = { ...props, ...next };
  return act(async () => root.render(React.createElement(MitmToolCard, props)));
};
const byText = (text) => [...document.body.querySelectorAll("button")].find((button) => button.textContent.includes(text));
const click = (text) => act(async () => { byText(text).click(); });
const modelInput = () => container.querySelector("#mitm-model-auto");
const passwordInput = () => document.body.querySelector('input[type="password"]');
const type = (input, value) => act(async () => {
  Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, "value").set.call(input, value);
  input.dispatchEvent(new window.Event("input", { bubbles: true }));
});
const commit = async (value) => {
  await act(async () => { modelInput().focus(); });
  await type(modelInput(), value);
  await act(async () => { modelInput().blur(); });
};
const calls = (method) => fetchMock.mock.calls.filter(([, init]) => init?.method === method);

beforeEach(() => {
  props = {
    tool: kiro,
    isExpanded: true,
    onToggle: vi.fn(),
    serverRunning: true,
    dnsActive: false,
    hasCachedPassword: false,
    needsSudoPassword: false,
    isWin: false,
    apiKeys: [],
    activeProviders: [],
    hasActiveProviders: true,
    onDnsChange: vi.fn(),
  };
  fetchMock = vi.fn(async () => reply({ aliases: {} }));
  vi.stubGlobal("fetch", fetchMock);
  consoleSpies = ["log", "info", "warn", "error"].map((level) => vi.spyOn(console, level));
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  document.body.innerHTML = "";
  // The sudo password never reaches the console on any path.
  expect(JSON.stringify(consoleSpies.flatMap((spy) => spy.mock.calls.map((args) => args.map(String))))).not.toContain(SECRET);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("model mapping read", () => {
  it("does not read while collapsed, then reads with a bare request when expanded", async () => {
    fetchMock.mockResolvedValue(reply({ aliases: { auto: { model: "p/saved" } } }));
    await render({ isExpanded: false });
    expect(fetchMock).not.toHaveBeenCalled();
    await render({ isExpanded: true });
    expect(fetchMock.mock.calls).toEqual([[`${ALIAS_URL}?tool=kiro`]]);
    expect(modelInput().value).toBe("p/saved");
  });

  it.each([{}, { aliases: null }])("clears mappings for a readable success without aliases (%#)", async (body) => {
    fetchMock.mockResolvedValueOnce(reply({ aliases: { auto: { model: "p/saved" } } })).mockResolvedValueOnce(reply(body));
    await render();
    await render({ isExpanded: false });
    await render({ isExpanded: true });
    expect(modelInput().value).toBe("");
  });

  it.each([
    ["JSON null", () => reply(null)],
    ["malformed", () => unreadable()],
    ["empty 204", () => unreadable(204)],
    ["empty 205", () => unreadable(205)],
    ["HTTP error", () => reply({ aliases: { auto: { model: "p/from-error" } } }, 500)],
  ])("keeps the current mappings on a %s reply and reads again on the next expand", async (_name, bad) => {
    fetchMock
      .mockResolvedValueOnce(reply({ aliases: { auto: { model: "p/saved" } } }))
      .mockResolvedValueOnce(bad())
      .mockResolvedValueOnce(reply({ aliases: { auto: { model: "p/retried" } } }));
    await render();
    await render({ isExpanded: false });
    await render({ isExpanded: true });
    expect(modelInput().value).toBe("p/saved");
    await render({ isExpanded: false });
    await render({ isExpanded: true });
    expect(modelInput().value).toBe("p/retried");
    expect(fetchMock).toHaveBeenCalledTimes(3);
  });

  it("never reads the body of a failed response", async () => {
    const failed = reply({ error: "nope" }, 403);
    fetchMock.mockResolvedValue(failed);
    await render();
    expect(failed.json).not.toHaveBeenCalled();
    expect(modelInput().value).toBe("");
  });

  it.each([new TypeError("offline"), new DOMException("aborted", "AbortError")])("stays quiet when the read rejects with %s", async (failure) => {
    fetchMock.mockRejectedValue(failure);
    await render();
    expect(modelInput().value).toBe("");
    expect(fetchMock).toHaveBeenCalledOnce();
  });

  it("ignores a late reply for the previously shown tool", async () => {
    const late = deferred();
    fetchMock.mockReturnValueOnce(late.promise).mockResolvedValueOnce(reply({ aliases: { auto: { model: "p/cursor" } } }));
    await render();
    await render({ tool: cursor });
    await act(async () => { late.resolve(reply({ aliases: { auto: { model: "p/stale" } } })); });
    expect(modelInput().value).toBe("p/cursor");
  });
});

describe("model mapping save", () => {
  it("writes the trimmed mapping on blur, from the picker and on clear", async () => {
    await render({ dnsActive: true });
    await commit("  p/typed  ");
    await click("Select");
    await click("Pick model");
    await act(async () => { container.querySelector('[aria-label="Clear model mapping for Auto"]').click(); });
    expect(calls("PUT")).toEqual([
      [ALIAS_URL, json("PUT", { tool: "kiro", mappings: { auto: { model: "p/typed" } } })],
      [ALIAS_URL, json("PUT", { tool: "kiro", mappings: { auto: { model: "p/picked" } } })],
      [ALIAS_URL, json("PUT", { tool: "kiro", mappings: {} })],
    ]);
  });

  it.each([
    ["HTTP error", async () => reply({ error: "DNS must be enabled" }, 403)],
    ["unreadable error", async () => unreadable(500)],
    ["unreadable success", async () => unreadable()],
    ["empty success", async () => unreadable(204)],
    ["network", async () => { throw new TypeError("offline"); }],
    ["abort", async () => { throw new DOMException("aborted", "AbortError"); }],
  ])("keeps the typed mapping after a %s failure and sends the next edit", async (_name, outcome) => {
    await render({ dnsActive: true });
    fetchMock.mockImplementationOnce(outcome);
    await commit("p/first");
    expect(modelInput().value).toBe("p/first");
    await commit("p/second");
    expect(calls("PUT").map(([, init]) => JSON.parse(init.body).mappings.auto.model)).toEqual(["p/first", "p/second"]);
    expect(modelInput().value).toBe("p/second");
  });

  // The alias write is status-only: its reply is never used, so no read of that reply may gate it.
  // The cases above prove a failed or unreadable reply keeps the local edit; they cannot tell a save
  // that reads the body apart from one that does not. A body that never completes can: a parsing
  // client would hold the write open forever, so counting body reads proves the save ended at the
  // header boundary.
  it.each([["200", 200], ["non-OK", 403]])(
    "ends a %s write at the header boundary while the reply body never completes",
    async (_name, status) => {
      const reads = [];
      const stalled = (name) => vi.fn(() => { reads.push(name); return new Promise(() => {}); });
      const hanging = {
        ok: status >= 200 && status < 300,
        status,
        json: stalled("json"),
        text: stalled("text"),
        arrayBuffer: stalled("arrayBuffer"),
        blob: stalled("blob"),
        get body() { reads.push("body"); return { getReader: () => ({ read: stalled("read") }) }; },
      };
      await render({ dnsActive: true });
      // Only writes get the stalled reply; reads stay readable so a refresh can still finish.
      fetchMock.mockImplementation(async (url, init) => init?.method === "PUT" ? hanging : reply({ aliases: { auto: { model: "p/second" } } }));

      await commit("  p/first  ");
      await act(async () => {}); // Drain the write: nothing may still be waiting on the body.
      expect(reads).toEqual([]);
      expect(modelInput().value).toBe("p/first");
      expect(calls("PUT")).toEqual([[ALIAS_URL, json("PUT", { tool: "kiro", mappings: { auto: { model: "p/first" } } })]]);

      await commit("p/second");
      await act(async () => {});
      expect(reads).toEqual([]);
      expect(calls("PUT").map(([, init]) => JSON.parse(init.body).mappings.auto.model)).toEqual(["p/first", "p/second"]);
      expect(modelInput().value).toBe("p/second");

      // A refresh still completes while the write body is still open.
      await render({ isExpanded: false });
      await render({ isExpanded: true });
      expect(fetchMock.mock.calls.filter(([url]) => url.startsWith(`${ALIAS_URL}?`))).toHaveLength(2);
      expect(modelInput().value).toBe("p/second");
      expect(reads).toEqual([]);

      // A rejected transport stays swallowed and the next edit is still sent.
      fetchMock.mockImplementationOnce(async () => { throw new TypeError("offline"); });
      await commit("p/third");
      expect(calls("PUT")).toHaveLength(3);
      expect(modelInput().value).toBe("p/third");
      expect(reads).toEqual([]);
    },
  );
});

describe("DNS toggle", () => {
  const status = { success: true, dnsStatus: { kiro: true } };
  const restart = () => document.body.textContent.includes("Restart Kiro to apply changes");

  it("sends the original request, blocks a second one while pending and reports the new status", async () => {
    const pending = deferred();
    await render();
    fetchMock.mockReturnValueOnce(pending.promise);
    await click("Start DNS");
    expect(byText("Start DNS").disabled).toBe(true);
    await click("Start DNS");
    expect(calls("PATCH")).toEqual([[DNS_URL, json("PATCH", { tool: "kiro", action: "enable", sudoPassword: "" })]]);
    await act(async () => { pending.resolve(reply(status)); });
    expect(props.onDnsChange).toHaveBeenCalledExactlyOnceWith(status);
    expect(restart()).toBe(true);
    expect(byText("Start DNS").disabled).toBe(false);
  });

  it("disables without asking for a restart", async () => {
    await render({ dnsActive: true });
    fetchMock.mockResolvedValueOnce(reply({ success: true, dnsStatus: {} }));
    await click("Stop DNS");
    expect(calls("PATCH")).toEqual([[DNS_URL, json("PATCH", { tool: "kiro", action: "disable", sudoPassword: "" })]]);
    expect(props.onDnsChange).toHaveBeenCalledExactlyOnceWith({ success: true, dnsStatus: {} });
    expect(restart()).toBe(false);
  });

  it("passes a JSON null success through instead of replacing it", async () => {
    await render();
    fetchMock.mockResolvedValueOnce(reply(null));
    await click("Start DNS");
    expect(props.onDnsChange).toHaveBeenCalledExactlyOnceWith(null);
    expect(restart()).toBe(true);
  });

  it.each([
    ["malformed success", async () => unreadable()],
    ["empty 204", async () => unreadable(204)],
    ["empty 205", async () => unreadable(205)],
    ["HTTP error", async () => reply({ error: "Missing sudoPassword" }, 400)],
    ["null HTTP error", async () => reply(null, 500)],
    ["unreadable HTTP error", async () => unreadable(502)],
    ["network", async () => { throw new TypeError("offline"); }],
    ["abort", async () => { throw new DOMException("aborted", "AbortError"); }],
  ])("reports nothing for a %s reply, clears loading and allows a retry", async (_name, outcome) => {
    await render();
    fetchMock.mockImplementationOnce(outcome);
    await click("Start DNS");
    expect(props.onDnsChange).not.toHaveBeenCalled();
    expect(restart()).toBe(false);
    expect(byText("Start DNS").disabled).toBe(false);
    fetchMock.mockResolvedValueOnce(reply(status));
    await click("Start DNS");
    expect(props.onDnsChange).toHaveBeenCalledExactlyOnceWith(status);
    expect(calls("PATCH")).toHaveLength(2);
  });

  it.each([
    ["HTTP error", () => reply({ error: "wrong password" }, 403)],
    ["malformed success", () => unreadable()],
    ["empty 204", () => unreadable(204)],
  ])("keeps the sudo prompt after a %s reply and forgets the password once DNS changes", async (_name, bad) => {
    await render({ needsSudoPassword: true });
    await click("Start DNS");
    await click("Confirm");
    expect(document.body.textContent).toContain("Sudo password is required");
    expect(calls("PATCH")).toEqual([]);

    await type(passwordInput(), SECRET);
    fetchMock.mockResolvedValueOnce(bad());
    await click("Confirm");
    expect(calls("PATCH")).toEqual([[DNS_URL, json("PATCH", { tool: "kiro", action: "enable", sudoPassword: SECRET })]]);
    expect(passwordInput().value).toBe(SECRET);
    expect(byText("Cancel").disabled).toBe(false);
    expect(props.onDnsChange).not.toHaveBeenCalled();
    expect(document.body.textContent).not.toContain("wrong password");

    await click("Cancel");
    expect(passwordInput()).toBeNull();
    await click("Start DNS");
    expect(passwordInput().value).toBe("");
    await type(passwordInput(), SECRET);
    fetchMock.mockResolvedValueOnce(reply(status));
    await click("Confirm");
    expect(calls("PATCH")[1]).toEqual(calls("PATCH")[0]);
    expect(passwordInput()).toBeNull();
    expect(props.onDnsChange).toHaveBeenCalledExactlyOnceWith(status);
    await click("Start DNS");
    expect(passwordInput().value).toBe("");
  });
});
