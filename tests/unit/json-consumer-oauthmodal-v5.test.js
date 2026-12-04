// @vitest-environment happy-dom
/**
 * OAuthModal's same-origin JSON flows, mounted over an inert synthetic
 * transport. The shared client owns the hosted-mode read and the bounded
 * stop request; the OAuth payload contract stays with `oauthResponse.js`.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

vi.mock("@/shared/ui/components/Modal", () => ({
  default: ({ open, title, children }) => open ? React.createElement(
    "section",
    null,
    React.createElement("h2", null, title),
    children
  ) : null
}));
vi.mock("@/shared/ui/components/Button", () => ({
  default: ({ children, ...props }) => React.createElement("button", props, children)
}));
vi.mock("@/shared/ui/components/Input", () => ({
  default: (props) => React.createElement("input", props)
}));
vi.mock("@/shared/ui/components/Select", () => ({
  default: ({ value, onChange, options, ...props }) => React.createElement(
    "select",
    { ...props, value, onChange: (event) => onChange(event.target.value) },
    options.map((option) => React.createElement("option", { key: option.value, value: option.value }, option.label))
  )
}));
vi.mock("@/shared/ui/components/IconButton", () => ({
  default: ({ label, ...props }) => React.createElement("button", { ...props, "aria-label": label })
}));
vi.mock("@/shared/hooks/useCopyToClipboard", () => ({
  useCopyToClipboard: () => ({ copied: null, copy: vi.fn() })
}));

import OAuthModal from "@/shared/components/OAuthModal.js";
import api from "@/shared/utils/api";

const MODE = "/api/deployment-mode";
const AUTHORIZE = "/api/oauth/codex/authorize";
const STOP = "/api/oauth/codex/stop-proxy";
const DEVICE_CODE = "/api/oauth/github/device-code";
const POLL = "/api/oauth/github/poll";

const STATE = "generated-state";
const FLOW_ID = "flow-1";
const AUTH_URL = "https://auth.openai.com/oauth/authorize?state=generated-state";

const reply = (body, status = 200) => () => new Response(JSON.stringify(body), { status });
const rawReply = (body, status = 200) => () => new Response(body, { status });
const offline = () => Promise.reject(new TypeError("synthetic network down"));

let container;
let root;
let fetchMock;
let routes;
let onSuccess;
let onClose;

const element = (provider) => React.createElement(OAuthModal, {
  isOpen: true,
  provider,
  providerInfo: { name: provider },
  onClose,
  onSuccess,
  proxyPoolsReady: true
});
const settle = () => act(async () => { await vi.advanceTimersByTimeAsync(0); });
const mount = async (provider = "codex") => {
  await act(async () => { root.render(element(provider)); });
  await settle();
  await settle();
};
const advance = (ms) => act(async () => { await vi.advanceTimersByTimeAsync(ms); });
const text = () => container.textContent;
const calls = (url) => fetchMock.mock.calls.filter(([target]) => target === url);
const button = (label) => Array.from(container.querySelectorAll("button")).find((node) => node.textContent === label);
const click = async (label) => {
  await act(async () => { button(label).click(); });
  await settle();
};

beforeEach(() => {
  vi.useFakeTimers();
  window.happyDOM.setURL("https://dashboard.example/providers");
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  routes = {
    [MODE]: reply({ hosted: false }),
    [AUTHORIZE]: reply({ authUrl: AUTH_URL, flowId: FLOW_ID, state: STATE }),
    [STOP]: reply({ success: true }),
    [DEVICE_CODE]: reply({
      flowId: FLOW_ID,
      user_code: "SYNTHETIC-CODE",
      verification_uri: "https://example.invalid/device",
      interval: 1,
      expires_in: 60
    }),
    [POLL]: reply({ success: true })
  };
  fetchMock = vi.fn(async (url) => routes[url]());
  vi.stubGlobal("fetch", fetchMock);
  vi.spyOn(window, "open").mockReturnValue({ closed: false, close: vi.fn() });
  onSuccess = vi.fn();
  onClose = vi.fn();
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.useRealTimers();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe("OAuthModal shared JSON client reads", () => {
  it("reads the hosted mode through the shared client with an unchanged bare request", async () => {
    const get = vi.spyOn(api, "get");
    await mount();

    expect(get).toHaveBeenCalledTimes(1);
    expect(get.mock.calls[0][0]).toBe(MODE);
    expect(get.mock.calls[0][1]).toEqual({
      cache: "no-store",
      defaultHeaders: false,
      skipErrorBody: true,
      signal: expect.anything()
    });
    // The read stays a bare same-origin GET: no explicit method, no JSON header.
    const [url, init] = calls(MODE)[0];
    expect(url).toBe(MODE);
    expect(init.cache).toBe("no-store");
    expect(init.method).toBeUndefined();
    expect(init.headers).toBeUndefined();
    expect(calls(AUTHORIZE)).toHaveLength(1);
    expect(text()).toContain("Paste callback URL manually");
  });

  it("keeps the local flow when the mode reply is rejected and never reads its body", async () => {
    const response = new Response(JSON.stringify({ hosted: true }), { status: 500 });
    const json = vi.spyOn(response, "json");
    routes[MODE] = () => response;
    await mount();

    expect(json).not.toHaveBeenCalled();
    expect(calls(AUTHORIZE)).toHaveLength(1);
    expect(text()).toContain("Paste callback URL manually");
  });

  it("keeps the local flow when the mode body is malformed", async () => {
    routes[MODE] = rawReply("<html>");
    await mount();

    expect(calls(AUTHORIZE)).toHaveLength(1);
    expect(text()).toContain("Paste callback URL manually");
    expect(text()).not.toContain("Connection failed");
  });

  it("fails the flow when the mode read is a transport failure", async () => {
    routes[MODE] = offline;
    await mount();

    expect(calls(AUTHORIZE)).toHaveLength(0);
    expect(text()).toContain("Connection failed");
    expect(text()).toContain("synthetic network down");
  });

  it("retries the flow after a failed mode read", async () => {
    routes[MODE] = offline;
    await mount();
    expect(text()).toContain("Connection failed");

    routes[MODE] = reply({ hosted: false });
    await click("Try again");

    expect(calls(MODE)).toHaveLength(2);
    expect(calls(AUTHORIZE)).toHaveLength(1);
    expect(text()).toContain("Paste callback URL manually");
  });
});

describe("OAuthModal shared JSON client writes", () => {
  it("sends the bounded stop request through the shared client", async () => {
    const post = vi.spyOn(api, "post");
    await mount();
    await click("Cancel");

    expect(post).toHaveBeenCalledTimes(1);
    expect(post.mock.calls[0][0]).toBe(STOP);
    expect(post.mock.calls[0][1]).toEqual({ flowId: FLOW_ID, state: STATE });
    expect(post.mock.calls[0][2]).toEqual({ signal: expect.anything() });
    const [url, init] = calls(STOP)[0];
    expect(url).toBe(STOP);
    expect(init.method).toBe("POST");
    expect(init.headers["Content-Type"]).toBe("application/json");
    expect(JSON.parse(init.body)).toEqual({ flowId: FLOW_ID, state: STATE });
    expect(onClose).toHaveBeenCalled();
  });

  it("swallows a rejected stop reply and still closes the modal", async () => {
    routes[STOP] = reply({ error: "flow already consumed" }, 409);
    await mount();
    await click("Cancel");

    expect(calls(STOP)).toHaveLength(1);
    expect(onClose).toHaveBeenCalled();
    expect(text()).not.toContain("Connection failed");
  });

  it("aborts the in-flight flow request when the modal closes", async () => {
    routes[AUTHORIZE] = () => new Promise(() => {});
    await mount();
    const [, init] = calls(AUTHORIZE)[0];
    expect(init.signal.aborted).toBe(false);

    await click("Cancel");

    expect(init.signal.aborted).toBe(true);
    expect(onClose).toHaveBeenCalled();
  });
});

describe("OAuthModal OAuth payload contract", () => {
  it("still renders a plain-text OAuth error body", async () => {
    routes[AUTHORIZE] = rawReply("Service unavailable", 503);
    await mount();

    expect(text()).toContain("Service unavailable");
    expect(text()).toContain("Connection failed");
  });

  it("keeps the fixed label for an unreadable authorize body", async () => {
    routes[AUTHORIZE] = rawReply("<html>");
    await mount();

    // The module raises its own fixed label instead of a parser error.
    expect(text()).toContain("OAuth server returned an incomplete flow");
    expect(text()).not.toContain("Unexpected token");
    expect(text()).not.toContain("is not valid JSON");
  });

  it("takes the device-code poll outcome from the body, not the status", async () => {
    routes[POLL] = reply({ success: true }, 500);
    await mount("github");
    expect(text()).toContain("Waiting for authorization…");

    await advance(1000);

    expect(calls(POLL)).toHaveLength(1);
    expect(text()).toContain("Connected successfully!");
    expect(onSuccess).toHaveBeenCalled();
  });
});
