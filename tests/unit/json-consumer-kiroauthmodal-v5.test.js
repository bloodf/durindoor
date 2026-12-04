// @vitest-environment happy-dom
/**
 * The Kiro auth modal's JSON handling, driven through the mounted modal over a
 * mocked transport and the real shared JSON client: the auto-import probe and
 * the three import writes. The request each flow sends and what the operator
 * sees when the reply is accepted, rejected, null, empty or unreadable.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import React, { act } from "react";
import { createRoot } from "react-dom/client";

import KiroAuthModal from "@/shared/components/KiroAuthModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

const REFRESH_TOKEN = "rt_fixture_value";
const API_KEY = "kiro-fixture-key";
const CLI_PROXY = '{"auth_method":"external_idp"}';

let container;
let root;
let onMethodSelect;
let onClose;

beforeEach(() => {
  container = document.createElement("div");
  document.body.appendChild(container);
  root = createRoot(container);
  onMethodSelect = vi.fn();
  onClose = vi.fn();
  vi.stubGlobal("fetch", vi.fn());
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

/** A real Response, so empty and malformed bodies fail the way they do in a browser. */
const reply = (body, status = 200, statusText = "") => new Response(body, { status, statusText });
const json = (value, status = 200, statusText = "") => reply(JSON.stringify(value), status, statusText);
/** The message the browser raises for a body that is not JSON. */
const parseFailure = async (body, status) => reply(body, status).json().then(
  () => { throw new Error("expected an unreadable body"); },
  (error) => error.message,
);

// The modal renders through a portal into document.body.
const buttons = () => Array.from(document.querySelectorAll("button"));
/** A method card carries its title and a description; a submit button carries only its label. */
const card = (title) => buttons().find((node) => node.textContent.includes(title));
/** A busy submit button carries its spinner glyph before the label. */
const submit = (label) => buttons().find((node) => node.textContent.trim() === label)
  ?? buttons().find((node) => node.textContent.trim().endsWith(label));
const alertText = () => document.querySelector('[role="alert"]')?.textContent ?? null;
const fieldFor = (label) => {
  const node = Array.from(document.querySelectorAll("label")).find((entry) => entry.textContent.trim().startsWith(label));
  return node ? document.getElementById(node.htmlFor) : null;
};

const click = (node) => act(async () => node.click());
const type = (node, value) => act(async () => {
  const prototype = node.tagName === "TEXTAREA" ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(prototype, "value").set.call(node, value);
  node.dispatchEvent(new Event("input", { bubbles: true }));
});
/** A parsed body settles over several macrotasks; wait for the flow to end. */
const settle = () => act(async () => {
  for (let tick = 0; tick < 10; tick += 1) await new Promise((resolve) => setTimeout(resolve, 0));
});

const open = async (props = {}) => {
  await act(async () => root.render(React.createElement(KiroAuthModal, { isOpen: true, onMethodSelect, onClose, ...props })));
};

/**
 * The three import writes. The token import probes the auto-import endpoint
 * first, so its preparation settles that probe before the field is filled.
 */
const FLOWS = [
  {
    name: "the token import",
    prepare: async () => {
      await click(card("Import Token"));
      await settle();
      await type(fieldFor("Refresh Token"), REFRESH_TOKEN);
    },
    submit: () => submit("Import Token"),
    url: "/api/oauth/kiro/import",
    label: "Import failed",
    method: "import",
    body: { refreshToken: REFRESH_TOKEN },
  },
  {
    name: "the CLIProxyAPI import",
    prepare: async () => {
      await click(card("Import CLIProxyAPI JSON"));
      await type(fieldFor("CLIProxyAPI Auth JSON"), CLI_PROXY);
    },
    submit: () => submit("Import CLIProxyAPI JSON"),
    url: "/api/oauth/kiro/import-cli-proxy",
    label: "CLIProxyAPI import failed",
    method: "import-cli-proxy",
    body: { json: CLI_PROXY },
  },
  {
    name: "the API-key import",
    prepare: async () => {
      await click(card("API Key"));
      await type(fieldFor("API Key"), API_KEY);
    },
    submit: () => submit("Add API Key"),
    url: "/api/oauth/kiro/api-key",
    label: "Import failed",
    method: "api-key",
    body: { apiKey: API_KEY, region: "auto" },
  },
];

/** The write of a flow, which is the last request the modal made. */
const writeCall = () => fetch.mock.calls.at(-1);

describe("KiroAuthModal auto-import probe", () => {
  it("reads the probe with a bare same-origin GET and no JSON content type", async () => {
    fetch.mockResolvedValue(json({ found: false }));
    await open();
    await click(card("Import Token"));
    await settle();

    expect(fetch).toHaveBeenCalledTimes(1);
    // One argument only: no init, so no Content-Type is sent with the read.
    expect(fetch.mock.calls[0]).toEqual(["/api/oauth/kiro/auto-import"]);
  });

  it("fills the refresh token and confirms it when the probe finds a cached token", async () => {
    fetch.mockResolvedValue(json({ found: true, refreshToken: REFRESH_TOKEN }));
    await open();
    await click(card("Import Token"));
    await settle();

    expect(fieldFor("Refresh Token").value).toBe(REFRESH_TOKEN);
    expect(document.body.textContent).toMatch(/auto-detected from kiro ide successfully/i);
    expect(alertText()).toBeNull();
  });

  it("shows the probe's own message when no token was cached", async () => {
    fetch.mockResolvedValue(json({ found: false, error: "Kiro IDE not found" }));
    await open();
    await click(card("Import Token"));
    await settle();

    expect(alertText()).toBe("Kiro IDE not found");
  });

  it("falls back to the fixed label when the probe payload carries no message", async () => {
    fetch.mockResolvedValue(json({ found: false }));
    await open();
    await click(card("Import Token"));
    await settle();

    expect(alertText()).toBe("Could not auto-detect token");
  });

  it("still renders the payload of a rejected probe instead of a status message", async () => {
    fetch.mockResolvedValue(json({ found: false, error: "Kiro IDE was not found" }, 500, "Internal Server Error"));
    await open();
    await click(card("Import Token"));
    await settle();

    expect(alertText()).toBe("Kiro IDE was not found");
  });

  it.each([
    ["a malformed body", "<html>", 200],
    ["a malformed rejection", "<html>", 500],
    ["an empty body", "", 200],
    ["an empty rejection", "", 500],
  ])("treats %s as a detection failure", async (_name, body, status) => {
    fetch.mockResolvedValue(reply(body, status));
    await open();
    await click(card("Import Token"));
    await settle();

    expect(alertText()).toBe("Failed to auto-detect token");
  });

  it("treats a transport failure as a detection failure", async () => {
    fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await open();
    await click(card("Import Token"));
    await settle();

    expect(alertText()).toBe("Failed to auto-detect token");
  });

  it("does not read a null probe body as a cached token", async () => {
    fetch.mockResolvedValue(json(null));
    await open();
    await click(card("Import Token"));
    await settle();

    expect(alertText()).toBe("Failed to auto-detect token");
    expect(fieldFor("Refresh Token").value).toBe("");
  });

  it("does not probe at all for the other methods", async () => {
    fetch.mockResolvedValue(json({ ok: true }));
    await open();
    await click(card("API Key"));
    await settle();

    expect(fetch).not.toHaveBeenCalled();
  });
});

describe("KiroAuthModal import writes", () => {
  it("posts the trimmed refresh token as JSON and reports the import", async () => {
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await click(card("Import Token"));
    await settle();
    await type(fieldFor("Refresh Token"), `  ${REFRESH_TOKEN}  `);

    fetch.mockResolvedValue(json({ ok: true }));
    await click(submit("Import Token"));
    await settle();

    expect(writeCall()).toEqual(["/api/oauth/kiro/import", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ refreshToken: REFRESH_TOKEN }),
    }]);
    expect(onMethodSelect).toHaveBeenCalledWith("import");
  });

  it("forwards the detected identity-center credentials with the token", async () => {
    fetch.mockResolvedValue(json({
      found: true,
      refreshToken: REFRESH_TOKEN,
      clientId: "client-fixture",
      clientSecret: "secret-fixture",
      region: "eu-west-1",
      authMethod: "device",
      profileArn: "arn:fixture",
    }));
    await open();
    await click(card("Import Token"));
    await settle();

    fetch.mockResolvedValue(json({ ok: true }));
    await click(submit("Import Token"));
    await settle();

    expect(JSON.parse(writeCall()[1].body)).toEqual({
      refreshToken: REFRESH_TOKEN,
      clientId: "client-fixture",
      clientSecret: "secret-fixture",
      region: "eu-west-1",
      authMethod: "device",
      profileArn: "arn:fixture",
    });
    expect(onMethodSelect).toHaveBeenCalledWith("import");
  });

  it("posts the pasted CLIProxyAPI JSON and reports the import", async () => {
    fetch.mockResolvedValue(json({ ok: true }));
    await open();
    await click(card("Import CLIProxyAPI JSON"));
    await type(fieldFor("CLIProxyAPI Auth JSON"), CLI_PROXY);
    await click(submit("Import CLIProxyAPI JSON"));
    await settle();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(writeCall()).toEqual(["/api/oauth/kiro/import-cli-proxy", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ json: CLI_PROXY }),
    }]);
    expect(onMethodSelect).toHaveBeenCalledWith("import-cli-proxy");
  });

  it("posts the trimmed API key and region and reports the import", async () => {
    fetch.mockResolvedValue(json({ ok: true }));
    await open();
    await click(card("API Key"));
    await type(fieldFor("API Key"), `  ${API_KEY}  `);
    await type(fieldFor("AWS Region"), "  eu-central-1  ");
    await click(submit("Add API Key"));
    await settle();

    expect(fetch).toHaveBeenCalledTimes(1);
    expect(writeCall()).toEqual(["/api/oauth/kiro/api-key", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ apiKey: API_KEY, region: "eu-central-1" }),
    }]);
    expect(onMethodSelect).toHaveBeenCalledWith("api-key");
  });

  it.each(FLOWS)("shows the server's rejection for $name", async (flow) => {
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await flow.prepare();

    fetch.mockResolvedValue(json({ error: "Server said no" }, 401, "Unauthorized"));
    await click(flow.submit());
    await settle();

    expect(alertText()).toBe("Server said no");
    expect(onMethodSelect).not.toHaveBeenCalled();
  });

  it.each(FLOWS)("falls back to the fixed label for $name when the rejection carries no message", async (flow) => {
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await flow.prepare();

    fetch.mockResolvedValue(json({}, 502, "Bad Gateway"));
    await click(flow.submit());
    await settle();

    expect(alertText()).toBe(flow.label);
    expect(onMethodSelect).not.toHaveBeenCalled();
  });

  it.each(FLOWS)("refuses a null rejection body for $name instead of inventing a label", async (flow) => {
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await flow.prepare();

    fetch.mockResolvedValue(json(null, 500, "Internal Server Error"));
    await click(flow.submit());
    await settle();

    expect(alertText()).toBe("Cannot read properties of null (reading 'error')");
    expect(onMethodSelect).not.toHaveBeenCalled();
  });

  it.each(FLOWS)("treats an unreadable body for $name as a failure", async (flow) => {
    const message = await parseFailure("<html>", 200);
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await flow.prepare();

    fetch.mockResolvedValue(reply("<html>", 200));
    await click(flow.submit());
    await settle();

    expect(alertText()).toBe(message);
    expect(onMethodSelect).not.toHaveBeenCalled();
  });

  it.each(FLOWS)("refuses a 204 reply for $name instead of reporting an import", async (flow) => {
    const message = await parseFailure(null, 204);
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await flow.prepare();

    fetch.mockResolvedValue(reply(null, 204));
    await click(flow.submit());
    await settle();

    expect(alertText()).toBe(message);
    expect(onMethodSelect).not.toHaveBeenCalled();
  });

  it.each(FLOWS)("keeps a transport failure for $name from reporting an import", async (flow) => {
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await flow.prepare();

    fetch.mockRejectedValue(new TypeError("Failed to fetch"));
    await click(flow.submit());
    await settle();

    expect(alertText()).toBe("Failed to fetch");
    expect(onMethodSelect).not.toHaveBeenCalled();
  });

  it.each(FLOWS)("never reports an aborted $name as an import", async (flow) => {
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await flow.prepare();

    fetch.mockRejectedValue(new DOMException("The operation was aborted.", "AbortError"));
    await click(flow.submit());
    await settle();

    expect(alertText()).toBe("The operation was aborted.");
    expect(onMethodSelect).not.toHaveBeenCalled();
  });

  it("stays busy until the reply arrives and sends the import once", async () => {
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await click(card("Import Token"));
    await settle();
    await type(fieldFor("Refresh Token"), REFRESH_TOKEN);

    let respond;
    fetch.mockReturnValueOnce(new Promise((resolve) => { respond = resolve; }));
    await click(submit("Import Token"));

    expect(submit("Import Token").disabled).toBe(true);
    await click(submit("Import Token"));
    expect(fetch).toHaveBeenCalledTimes(2);
    expect(onMethodSelect).not.toHaveBeenCalled();

    await act(async () => respond(json({ ok: true })));
    await settle();
    expect(onMethodSelect).toHaveBeenCalledWith("import");
  });

  it("lets a rejected import be retried", async () => {
    fetch.mockResolvedValue(json({ found: false, error: "n/a" }));
    await open();
    await click(card("Import Token"));
    await settle();
    await type(fieldFor("Refresh Token"), REFRESH_TOKEN);

    fetch.mockResolvedValue(json({ error: "Server said no" }, 500, "Internal Server Error"));
    await click(submit("Import Token"));
    await settle();
    expect(alertText()).toBe("Server said no");
    expect(submit("Import Token").disabled).toBe(false);

    fetch.mockResolvedValue(json({ ok: true }));
    await click(submit("Import Token"));
    await settle();
    expect(alertText()).toBeNull();
    expect(onMethodSelect).toHaveBeenCalledWith("import");
  });
});
