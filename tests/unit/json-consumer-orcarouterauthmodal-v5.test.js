// @vitest-environment happy-dom
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import OrcaRouterAuthModal from "../../src/shared/components/OrcaRouterAuthModal.js";

globalThis.IS_REACT_ACT_ENVIRONMENT = true;

// Behavioral regression for the OrcaRouter connect modal's JSON transport.
// The modal is mounted for real and driven through the shared JSON client
// (`src/shared/utils/api.js`) against an inert in-memory transport: every
// response is synthetic, nothing leaves the process, and no credential,
// provider or upstream is involved.
//
// The contracts locked in here are the ones the transport migration has to
// keep: bare header-free reads, JSON content type on mutations, the server's
// own error payload reaching the user, the fixed fallback labels, malformed
// and null bodies never reading as a successful empty answer, the redacted
// stored-key handle, the attempt/generation fences, cancellation and the
// release of the busy lock.

let host, root, showModal;

beforeEach(() => {
  host = document.createElement("div");
  document.body.appendChild(host);
  root = createRoot(host);
  showModal = vi.spyOn(HTMLDialogElement.prototype, "showModal").mockImplementation(function () {
    this.setAttribute("open", "");
  });
});

afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  showModal.mockRestore();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

/**
 * A synthetic JSON response. `malformed` stands in for a body that is not
 * JSON at all, which the shared client reports as a parse failure.
 */
function jsonResponse({ status = 200, statusText = "OK", body, malformed = false } = {}) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText,
    json: vi.fn(async () => {
      if (malformed) throw new SyntaxError("Unexpected end of JSON input");
      return body;
    })
  };
}

/** Install an inert transport that answers by URL (and method, when routed). */
function installFetch(routes) {
  const fetchMock = vi.fn(async (url, init) => {
    const route = routes[url];
    if (!route) throw new Error(`unexpected request: ${url}`);
    return typeof route === "function" ? route({ url, init }) : route;
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const dialog = () => document.querySelector("dialog");
const alertText = () => document.querySelector('dialog [role="alert"]')?.textContent ?? null;
const testId = (id) => document.querySelector(`dialog [data-testid="${id}"]`);
const buttonByText = (text) => [...document.querySelectorAll("dialog button")].find((node) => node.textContent.includes(text));
const callFor = (fetchMock, url, method) =>
  fetchMock.mock.calls.find(([called, init]) => called === url && (method ? init?.method === method : true));

async function render(props = {}) {
  await act(async () => {
    root.render(React.createElement(OrcaRouterAuthModal, { isOpen: true, onClose: vi.fn(), ...props }));
  });
}

/** Let the component's pending promise chains settle. */
async function flush() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 0));
  });
}

async function type(input, value) {
  await act(async () => {
    const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(input), "value").set;
    setter.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
}

const PROVIDERS_EMPTY = { body: { connections: [] } };
const AUTHORIZE_OK = {
  body: { authUrl: "https://orcarouter.example/authorize", flowId: "flow-1", state: "state-1" }
};

describe("OrcaRouterAuthModal JSON transport", () => {
  it("reads the provider list with a bare, header-free GET and only shows the redacted handle", async () => {
    const providers = jsonResponse({
      body: {
        connections: [{
          id: "conn-1",
          provider: "orcarouter",
          authType: "apikey",
          name: "OrcaRouter API Key",
          keyHint: "sk-orca-****ab12",
          apiKey: "sk-orca-live-secret"
        }]
      }
    });
    const fetchMock = installFetch({ "/api/providers": providers });
    await render();

    // A bare read: one argument and no init, so no JSON content type is sent.
    expect(fetchMock.mock.calls[0]).toEqual(["/api/providers"]);

    await act(async () => testId("orca-tab-api").click());
    expect(testId("orca-api-key-masked").textContent).toContain("sk-orca-****ab12");
    // The stored secret itself never reaches the DOM.
    expect(dialog().textContent).not.toContain("sk-orca-live-secret");
  });

  it("keeps a failed provider read quiet and leaves its error body unread", async () => {
    const providers = jsonResponse({ status: 500, statusText: "Internal Server Error", body: { error: "boom" } });
    installFetch({ "/api/providers": providers });
    await render();
    await flush();

    // The refused read never reads its body and never reports an error.
    expect(providers.json).not.toHaveBeenCalled();
    expect(alertText()).toBeNull();
    await act(async () => testId("orca-tab-api").click());
    expect(testId("orca-stored-key")).toBeNull();
  });

  it("clears the stored-key summary when the provider read cannot be parsed", async () => {
    installFetch({ "/api/providers": jsonResponse({ malformed: true }) });
    await render();
    await flush();

    expect(alertText()).toBeNull();
    await act(async () => testId("orca-tab-api").click());
    expect(testId("orca-stored-key")).toBeNull();
  });

  it("surfaces the server's own message when the sign-in attempt is refused", async () => {
    const fetchMock = installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse({
        status: 400,
        statusText: "Bad Request",
        body: { error: "OrcaRouter sign-in is unavailable" }
      })
    });
    await render();

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();

    expect(alertText()).toBe("OrcaRouter sign-in is unavailable");
    // The busy lock is released so the user can try again.
    expect(buttonByText("Sign in with OrcaRouter").disabled).toBe(false);

    const authorize = callFor(fetchMock, "/api/oauth/orcarouter/authorize?redirect_uri=oob");
    expect(authorize[1].cache).toBe("no-store");
    // The read stays header-free and keeps its abort signal.
    expect(authorize[1].headers).toBeUndefined();
    expect(authorize[1].signal).toBeInstanceOf(AbortSignal);
  });

  it("falls back to the fixed label when a refused sign-in carries no detail", async () => {
    installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse({
        status: 500,
        statusText: "Internal Server Error",
        malformed: true
      })
    });
    await render();

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();

    expect(alertText()).toBe("Failed to start the OrcaRouter sign-in");
  });

  it("treats a malformed sign-in body as a failure instead of a fake sign-in", async () => {
    installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse({ malformed: true })
    });
    await render();

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();

    expect(alertText()).toBe("Failed to start the OrcaRouter sign-in");
    expect(testId("orca-authorize-url")).toBeNull();
  });

  it("never reads a null sign-in body as an empty success", async () => {
    installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse({ body: null })
    });
    await render();

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();

    // A null body is an error, not a silent "nothing to show".
    expect(testId("orca-authorize-url")).toBeNull();
    expect(alertText()).not.toBeNull();
  });

  for (const [status, statusText] of [[204, "No Content"], [205, "Reset Content"]]) {
    it(`keeps the fixed sign-in label when the authorize answer is an empty ${status}`, async () => {
      installFetch({
        "/api/providers": jsonResponse(PROVIDERS_EMPTY),
        // An empty success body: reading it as JSON fails like a real response.
        "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse({ status, statusText, malformed: true })
      });
      await render();

      await act(async () => buttonByText("Sign in with OrcaRouter").click());
      await flush();

      expect(alertText()).toBe("Failed to start the OrcaRouter sign-in");
      expect(testId("orca-authorize-url")).toBeNull();
      expect(buttonByText("Sign in with OrcaRouter").disabled).toBe(false);
    });
  }

  it("completes the code exchange and releases the lock", async () => {
    const onSuccess = vi.fn();
    const fetchMock = installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse(AUTHORIZE_OK),
      "/api/oauth/orcarouter/exchange": jsonResponse({ body: { success: true, connection: { id: "conn-9" } } })
    });
    await render({ onSuccess });

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();
    expect(testId("orca-authorize-url").getAttribute("href")).toBe("https://orcarouter.example/authorize");

    await type(testId("orca-code-input"), "  code-123  ");
    await act(async () => buttonByText("Connect").click());
    await flush();

    expect(onSuccess).toHaveBeenCalled();
    expect(dialog().textContent).toContain("Connected. You can close this window.");

    const exchange = callFor(fetchMock, "/api/oauth/orcarouter/exchange", "POST");
    expect(exchange[1].headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(exchange[1].body)).toEqual({ code: "code-123", state: "state-1", flowId: "flow-1" });
  });

  it("keeps the exchange failure message and clears the attempt so the user starts over", async () => {
    installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse(AUTHORIZE_OK),
      "/api/oauth/orcarouter/exchange": jsonResponse({
        status: 400,
        statusText: "Bad Request",
        body: { error: "That code was already used" }
      })
    });
    await render();

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();
    await type(testId("orca-code-input"), "code-123");
    await act(async () => buttonByText("Connect").click());
    await flush();

    expect(alertText()).toBe("That code was already used");
    // The spent attempt is dropped, so the code form is gone with it.
    expect(testId("orca-authorize-url")).toBeNull();
    expect(testId("orca-code-input")).toBeNull();
  });

  it("falls back to the fixed label when a refused exchange carries no detail", async () => {
    installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse(AUTHORIZE_OK),
      "/api/oauth/orcarouter/exchange": jsonResponse({ status: 500, statusText: "Internal Server Error", malformed: true })
    });
    await render();

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();
    await type(testId("orca-code-input"), "code-123");
    await act(async () => buttonByText("Connect").click());
    await flush();

    expect(alertText()).toBe("OrcaRouter did not accept that code");
    expect(testId("orca-code-input")).toBeNull();
  });

  for (const [status, statusText] of [[204, "No Content"], [205, "Reset Content"]]) {
    it(`keeps the fixed exchange label when the exchange answer is an empty ${status}`, async () => {
      const onSuccess = vi.fn();
      installFetch({
        "/api/providers": jsonResponse(PROVIDERS_EMPTY),
        "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse(AUTHORIZE_OK),
        "/api/oauth/orcarouter/exchange": jsonResponse({ status, statusText, malformed: true })
      });
      await render({ onSuccess });

      await act(async () => buttonByText("Sign in with OrcaRouter").click());
      await flush();
      await type(testId("orca-code-input"), "code-123");
      await act(async () => buttonByText("Connect").click());
      await flush();

      expect(alertText()).toBe("OrcaRouter did not accept that code");
      expect(onSuccess).not.toHaveBeenCalled();
      expect(testId("orca-code-input")).toBeNull();
    });
  }

  it("aborts an in-flight sign-in without reporting an error", async () => {
    let capturedSignal = null;
    installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": ({ init }) => {
        capturedSignal = init.signal;
        return new Promise((_resolve, reject) => {
          init.signal.addEventListener("abort", () => reject(new DOMException("The operation was aborted.", "AbortError")));
        });
      }
    });
    await render();

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();
    expect(buttonByText("Waiting…")).toBeTruthy();

    await act(async () => buttonByText("Cancel").click());
    await flush();

    expect(capturedSignal.aborted).toBe(true);
    // A cancelled attempt is not a failure the user has to read about.
    expect(alertText()).toBeNull();
    expect(buttonByText("Sign in with OrcaRouter").disabled).toBe(false);
  });

  it("releases the server-side flow on close and swallows a refused release", async () => {
    const fetchMock = installFetch({
      "/api/providers": jsonResponse(PROVIDERS_EMPTY),
      "/api/oauth/orcarouter/authorize?redirect_uri=oob": jsonResponse(AUTHORIZE_OK),
      "/api/oauth/orcarouter/cancel": jsonResponse({ status: 500, statusText: "Internal Server Error", malformed: true })
    });
    await render();

    await act(async () => buttonByText("Sign in with OrcaRouter").click());
    await flush();
    await act(async () => buttonByText("Close").click());
    await flush();

    const cancel = callFor(fetchMock, "/api/oauth/orcarouter/cancel", "POST");
    expect(cancel).toBeTruthy();
    expect(cancel[1].headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(cancel[1].body)).toEqual({ flowId: "flow-1", state: "state-1" });
    // The release is best effort: a refused one stays invisible.
    expect(alertText()).toBeNull();
  });

  it("creates a new API key with the create request and clears the input", async () => {
    const onSuccess = vi.fn();
    const fetchMock = installFetch({
      "/api/providers": ({ init }) => (init?.method === "POST"
        ? jsonResponse({ body: { id: "conn-2" } })
        : jsonResponse(PROVIDERS_EMPTY))
    });
    await render({ onSuccess });

    await act(async () => testId("orca-tab-api").click());
    await type(testId("orca-api-key-input"), "  sk-orca-pasted  ");
    await act(async () => buttonByText("Save API key").click());
    await flush();

    const save = callFor(fetchMock, "/api/providers", "POST");
    expect(save[1].headers).toEqual({ "Content-Type": "application/json" });
    expect(JSON.parse(save[1].body)).toEqual({
      provider: "orcarouter",
      apiKey: "sk-orca-pasted",
      name: "OrcaRouter API Key"
    });
    expect(onSuccess).toHaveBeenCalled();
    expect(dialog().textContent).toContain("Connected. You can close this window.");
    expect(testId("orca-api-key-input").value).toBe("");
    // A completed save re-reads the redacted provider list.
    expect(fetchMock.mock.calls.filter(([url, init]) => url === "/api/providers" && !init).length).toBe(2);
  });

  it("keeps the stored-key target when a later provider read has a null body", async () => {
    let reads = 0;
    const fetchMock = installFetch({
      "/api/providers": () => {
        reads += 1;
        return reads === 1
          ? jsonResponse({
            body: {
              connections: [{
                id: "conn-1",
                provider: "orcarouter",
                authType: "apikey",
                name: "OrcaRouter API Key",
                keyHint: "sk-orca-****ab12"
              }]
            }
          })
          : jsonResponse({ body: null });
      },
      "/api/providers/conn-1": jsonResponse({ body: { id: "conn-1" } })
    });
    await render();

    await act(async () => testId("orca-tab-api").click());
    await type(testId("orca-api-key-input"), "sk-orca-first");
    await act(async () => buttonByText("Save API key").click());
    await flush();

    // The successful save re-reads the provider list and gets a null body.
    expect(reads).toBe(2);
    expect(testId("orca-stored-key")).toBeNull();

    // A null body must not reset the known target: the next paste still
    // replaces the stored key instead of creating a second connection.
    await type(testId("orca-api-key-input"), "sk-orca-second");
    await act(async () => buttonByText("Save API key").click());
    await flush();

    expect(callFor(fetchMock, "/api/providers/conn-1", "PUT")).toBeTruthy();
    expect(callFor(fetchMock, "/api/providers", "POST")).toBeFalsy();
  });

  it("updates the stored key in place when one already exists", async () => {
    const fetchMock = installFetch({
      "/api/providers": jsonResponse({
        body: {
          connections: [{
            id: "conn-1",
            provider: "orcarouter",
            authType: "apikey",
            name: "OrcaRouter API Key",
            keyHint: "sk-orca-****ab12"
          }]
        }
      }),
      "/api/providers/conn-1": jsonResponse({ body: { id: "conn-1" } })
    });
    await render();

    await act(async () => testId("orca-tab-api").click());
    await type(testId("orca-api-key-input"), "sk-orca-new");
    await act(async () => buttonByText("Save API key").click());
    await flush();

    const save = callFor(fetchMock, "/api/providers/conn-1", "PUT");
    expect(save).toBeTruthy();
    expect(JSON.parse(save[1].body)).toEqual({ apiKey: "sk-orca-new", isActive: true, testStatus: "active" });
  });

  it("reports a refused API-key save with the server's message", async () => {
    installFetch({
      "/api/providers": ({ init }) => (init?.method === "POST"
        ? jsonResponse({ status: 409, statusText: "Conflict", body: { error: "That key is already stored" } })
        : jsonResponse(PROVIDERS_EMPTY))
    });
    await render();

    await act(async () => testId("orca-tab-api").click());
    await type(testId("orca-api-key-input"), "sk-orca-pasted");
    await act(async () => buttonByText("Save API key").click());
    await flush();

    expect(alertText()).toBe("That key is already stored");
  });

  it("falls back to the fixed label when a refused save carries no detail", async () => {
    installFetch({
      "/api/providers": ({ init }) => (init?.method === "POST"
        ? jsonResponse({ status: 500, statusText: "Internal Server Error", malformed: true })
        : jsonResponse(PROVIDERS_EMPTY))
    });
    await render();

    await act(async () => testId("orca-tab-api").click());
    await type(testId("orca-api-key-input"), "sk-orca-pasted");
    await act(async () => buttonByText("Save API key").click());
    await flush();

    expect(alertText()).toBe("Could not save the OrcaRouter API key");
  });

  it("keeps the save button locked while the request is in flight and releases it afterwards", async () => {
    let release;
    const pending = new Promise((resolve) => {
      release = resolve;
    });
    installFetch({
      "/api/providers": ({ init }) => (init?.method === "POST"
        ? pending.then(() => jsonResponse({ body: { id: "conn-3" } }))
        : jsonResponse(PROVIDERS_EMPTY))
    });
    await render();

    await act(async () => testId("orca-tab-api").click());
    await type(testId("orca-api-key-input"), "sk-orca-pasted");
    await act(async () => buttonByText("Save API key").click());

    expect(buttonByText("Saving…").disabled).toBe(true);

    await act(async () => {
      release();
      await pending;
    });
    await flush();

    expect(buttonByText("Save API key").disabled).toBe(false);
  });
});
