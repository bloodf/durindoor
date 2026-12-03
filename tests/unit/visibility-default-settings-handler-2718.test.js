// @vitest-environment happy-dom
/**
 * #2718 -- staged provider-default concurrent saves, reproduced through the REAL settings handler.
 *
 * Issue: https://github.com/bloodf/durindoor/issues/2718
 *   "Staged model visibility defaults can lose concurrent provider updates."
 *
 * What this file is allowed to fake (external / framework / auth boundaries only):
 *   - `next/server` -> the response envelope (the framework boundary), matching the
 *     shape the existing isolated route fixtures already use.
 *   - `open-sse/services/combo.js`, `open-sse/services/modelFallback.js`,
 *     `open-sse/config/providerErrorRules.js`, `@/lib/network/outboundProxy` ->
 *     process-local side effects of a settings write; no settings value depends on them.
 *   - `globalThis.fetch` -> the HTTP boundary of the component block. The request is
 *     dispatched to the REAL route handlers, not to a modelled response.
 *   - The dashboard session cookie is minted locally (a test-only JWT secret in a
 *     disposable DATA_DIR) so the real management-route auth path can be exercised.
 *
 * What this file must NEVER fake (the surface under test):
 *   - src/app/api/settings/route.js            (real GET/PATCH handler)
 *   - src/app/api/provider-nodes/route.js       (real GET handler)
 *   - src/app/api/provider-models/route.js      (real GET handler)
 *   - src/lib/db/repos/settingsRepo.js          (real storage: atomic read-merge-write)
 *   - src/shared/utils/providerCombosOnly.js    (real canonicalization helpers)
 *   - src/app/(dashboard)/.../ModelVisibilityControls.jsx (the shipped component)
 *
 * Storage: a disposable private DATA_DIR (mkdtemp under os.tmpdir()). Production data
 * is never read or written. The database is real SQLite through the real adapter; no
 * storage layer is mocked.
 *
 * Limits of this file (stated, not hidden):
 *   - This is a single-process reproduction. It does not prove multi-process or
 *     multi-node behavior.
 *   - It proves the settings-handler + storage + shipped-component behavior on this
 *     host. It is not a live-dashboard or deployed reproduction.
 *   - The legacy whole-array replacement API is kept and still replaces the array as
 *     sent (see the "server contract" cases); a legacy client that does its own stale
 *     read-modify-write can still lose a concurrent default, and that is characterized
 *     below. The fix is the provider-scoped `combosOnlyProviderChange` command, which
 *     the real handler merges against the stored row inside the settings transaction,
 *     and which the shipped control now sends.
 *
 * No settings repository, transaction callback, test baseline or Vitest config is
 * modified by this file.
 */

import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import React, { act } from "react";
import { createRoot } from "react-dom/client";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import ModelVisibilityControls from "../../src/app/(dashboard)/dashboard/providers/[id]/ModelVisibilityControls.jsx";
import { canonicalVisibilityProvider, normalizeCombosOnlyProviders } from "@/shared/utils/providerCombosOnly.js";
import { disposeLoadedRequestDetailsRepo } from "../utils/requestDetailsCleanup.js";

/* ------------------------------------------------------------------ *
 * Boundary mocks (framework / external side effects only)             *
 * ------------------------------------------------------------------ */

vi.mock("next/server", () => ({
  NextResponse: {
    json: (body, init = {}) => {
      const status = init.status || 200;
      return {
        body,
        status,
        headers: init.headers || {},
        ok: status >= 200 && status < 300,
        async json() { return body; },
        async text() { return JSON.stringify(body); },
      };
    },
  },
}));
vi.mock("@/lib/network/outboundProxy", () => ({ applyOutboundProxyEnv: vi.fn() }));
vi.mock("open-sse/services/combo.js", () => ({ resetComboRotation: vi.fn(), resetComboScoring: vi.fn() }));
vi.mock("open-sse/services/modelFallback.js", () => ({ resetRoundrobinCursors: vi.fn() }));
vi.mock("open-sse/config/providerErrorRules.js", () => ({ setOperatorProviderErrorRules: vi.fn() }));

/* ------------------------------------------------------------------ *
 * Deterministic coordination primitives (no sleeps, no timers)        *
 * ------------------------------------------------------------------ */

/**
 * A rendezvous point. `wait()` blocks the caller until `expected` parties have
 * arrived, then releases every one of them. `waitForArrival(target)` lets the test
 * observe how many parties have arrived without polling.
 */
function createRendezvous(expected) {
  let arrived = 0;
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  const waiters = [];
  const notify = () => {
    for (const waiter of waiters.splice(0)) {
      if (arrived >= waiter.target) waiter.resolve();
      else waiters.push(waiter);
    }
  };
  return {
    async wait() {
      arrived += 1;
      notify();
      if (arrived >= expected) release();
      await gate;
    },
    get arrived() { return arrived; },
    waitForArrival(target) {
      if (arrived >= target) return Promise.resolve();
      return new Promise((resolve) => waiters.push({ target, resolve }));
    },
  };
}

/** A counter the test can wait on. Never polls, never sleeps. */
function createCounter() {
  let count = 0;
  const waiters = [];
  return {
    increment() {
      count += 1;
      for (const waiter of waiters.splice(0)) {
        if (count >= waiter.target) waiter.resolve();
        else waiters.push(waiter);
      }
    },
    get count() { return count; },
    waitFor(target) {
      if (count >= target) return Promise.resolve();
      return new Promise((resolve) => waiters.push({ target, resolve }));
    },
  };
}

/** A one-shot latch the test opens explicitly. */
function createLatch() {
  let release = null;
  const gate = new Promise((resolve) => { release = resolve; });
  return { open() { release(); }, gate };
}

/* ------------------------------------------------------------------ *
 * Disposable private storage + real route handlers                    *
 * ------------------------------------------------------------------ */

const ORIGINAL_DATA_DIR = process.env.DATA_DIR;
const ORIGINAL_JWT_SECRET = process.env.JWT_SECRET;

let tempDir = null;
let settingsRoute = null;
let providerNodesRoute = null;
let providerModelsRoute = null;
let authToken = null;

beforeAll(async () => {
  tempDir = fs.mkdtempSync(path.join(os.tmpdir(), "durindoor-2718-"));
  process.env.DATA_DIR = tempDir;
  // Test-only secret for the disposable DATA_DIR. Never a provider/publisher credential.
  process.env.JWT_SECRET = "durindoor-2718-local-test-secret-not-a-provider-credential";

  vi.resetModules();
  await (await import("@/lib/db/index.js")).initDb();

  settingsRoute = await import("../../src/app/api/settings/route.js");
  providerNodesRoute = await import("../../src/app/api/provider-nodes/route.js");
  providerModelsRoute = await import("../../src/app/api/provider-models/route.js");

  const { createDashboardAuthToken } = await import("../../src/lib/auth/dashboardSession.js");
  authToken = await createDashboardAuthToken();
});

afterAll(async () => {
  await disposeLoadedRequestDetailsRepo();
  if (tempDir) fs.rmSync(tempDir, { recursive: true, force: true });
  if (ORIGINAL_DATA_DIR === undefined) delete process.env.DATA_DIR;
  else process.env.DATA_DIR = ORIGINAL_DATA_DIR;
  if (ORIGINAL_JWT_SECRET === undefined) delete process.env.JWT_SECRET;
  else process.env.JWT_SECRET = ORIGINAL_JWT_SECRET;
});

/**
 * A request object shaped like the framework's Request for the fields the real
 * handlers read: `url`, `method`, `headers.get(...)` and `cookies.get(...)`.
 */
function makeRequest(url, { method = "GET", body, token = authToken } = {}) {
  return {
    url,
    method,
    headers: new Headers(),
    cookies: {
      get(name) {
        if (name === "auth_token" && token) return { value: token };
        return undefined;
      },
    },
    async json() { return body; },
  };
}

const readStoredSettings = async () => (await settingsRoute.GET(makeRequest("http://durindoor.local/api/settings"))).body;

/**
 * The legacy whole-array client: the read-modify-write the shipped control performed
 * before #2718, step for step -- read settings + nodes, compute a replacement array,
 * PATCH the whole array. Kept to characterize the legacy replacement contract.
 *
 * `readRendezvous` holds both clients at the same pre-write list. `waitBeforeWrite`
 * lets a caller pin the commit order. Neither introduces a sleep.
 */
async function saveProviderDefault(provider, { enabled = true, readRendezvous = null, waitBeforeWrite = null } = {}) {
  const [settingsResponse, nodesResponse] = await Promise.all([
    settingsRoute.GET(makeRequest("http://durindoor.local/api/settings")),
    providerNodesRoute.GET(makeRequest("http://durindoor.local/api/provider-nodes")),
  ]);
  const settings = settingsResponse.body;
  const nodes = nodesResponse.body.nodes || [];
  if (readRendezvous) await readRendezvous.wait();

  const current = Array.isArray(settings.combosOnlyProviders) ? settings.combosOnlyProviders : [];
  const canonical = canonicalVisibilityProvider(provider, nodes);
  const next = current.filter((entry) => !normalizeCombosOnlyProviders([entry], nodes).includes(canonical));
  if (enabled) next.push(provider);

  if (waitBeforeWrite) await waitBeforeWrite;

  const response = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
    method: "PATCH",
    body: { combosOnlyProviders: next },
  }));
  return { response, next, read: settings.combosOnlyProviders };
}

/**
 * The provider-scoped command through the real PATCH handler. `rendezvous` holds every
 * client at the API operation boundary until all of them have arrived, so the PATCH
 * requests are in flight together -- the same window the stale-read race used.
 */
async function sendProviderChange(provider, enabled, { rendezvous = null, extra = {} } = {}) {
  if (rendezvous) await rendezvous.wait();
  return settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
    method: "PATCH",
    body: { ...extra, combosOnlyProviderChange: { provider, enabled } },
  }));
}

/* ------------------------------------------------------------------ *
 * Block A -- real settings handler over disposable real storage       *
 * ------------------------------------------------------------------ */

describe("#2718 real settings handler: concurrent provider-default saves", () => {
  beforeEach(async () => {
    // Establish a known initial state: one pre-existing provider default plus two
    // unrelated settings that must survive every write below.
    const response = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: {
        combosOnlyProviders: ["codex"],
        customPromptEnabled: true,
        customPrompt: "keep this unrelated setting",
      },
    }));
    expect(response.status).toBe(200);
  });

  it("legacy whole-array clients still lose one of two concurrent stale-read writes (characterization)", async () => {
    // Both clients read the same list before either write lands: the read is held open
    // until both clients have arrived, exactly like two operators toggling two
    // providers at once. No sleep, no timing assumption.
    const readRendezvous = createRendezvous(2);
    const first = saveProviderDefault("openai", { readRendezvous });
    const second = saveProviderDefault("anthropic", { readRendezvous });

    const [openai, anthropic] = await Promise.all([first, second]);

    // Both clients computed their replacement from the same stale read.
    expect(openai.read).toEqual(["codex"]);
    expect(anthropic.read).toEqual(["codex"]);
    expect(openai.next).toEqual(["codex", "openai"]);
    expect(anthropic.next).toEqual(["codex", "anthropic"]);

    // Both writes succeeded: each handler answered 200 and echoed the array it stored.
    expect(openai.response.status).toBe(200);
    expect(anthropic.response.status).toBe(200);
    expect(openai.response.body.combosOnlyProviders).toEqual(["codex", "openai"]);
    expect(anthropic.response.body.combosOnlyProviders).toEqual(["codex", "anthropic"]);

    // ... but only one of the two concurrent provider defaults survives the
    // whole-array replacement. The pre-existing value is kept by both clients.
    const stored = await readStoredSettings();
    expect(stored.combosOnlyProviders).toHaveLength(2);
    expect(["codex", "openai"]).toContain(stored.combosOnlyProviders[0]);
    expect(["openai", "anthropic"]).toContain(stored.combosOnlyProviders[1]);
    expect(stored.combosOnlyProviders).toContain("codex");
    const survivors = ["openai", "anthropic"].filter((id) => stored.combosOnlyProviders.includes(id));
    expect(survivors).toHaveLength(1);
  });

  it("pins the literal final state when the second write is released after the first", async () => {
    const readRendezvous = createRendezvous(2);
    const firstWritten = createLatch();

    const first = saveProviderDefault("openai", { readRendezvous, waitBeforeWrite: null });
    const second = saveProviderDefault("anthropic", { readRendezvous, waitBeforeWrite: firstWritten.gate });

    // Release the second write only once the first one has been answered.
    await first;
    firstWritten.open();
    await second;

    // The literal stored state is the last writer's array: one provider default lost.
    const stored = await readStoredSettings();
    expect(stored.combosOnlyProviders).toEqual(["codex", "anthropic"]);
    expect(stored.combosOnlyProviders).not.toContain("openai");
  });

  it("keeps both provider defaults when the two saves are sequential (control)", async () => {
    const first = await saveProviderDefault("openai");
    const second = await saveProviderDefault("anthropic");

    expect(first.response.status).toBe(200);
    expect(second.response.status).toBe(200);
    expect((await readStoredSettings()).combosOnlyProviders).toEqual(["codex", "openai", "anthropic"]);
  });

  it("preserves unrelated settings across a provider default write (control)", async () => {
    await saveProviderDefault("openai");
    const stored = await readStoredSettings();
    expect(stored.combosOnlyProviders).toEqual(["codex", "openai"]);
    expect(stored.customPromptEnabled).toBe(true);
    expect(stored.customPrompt).toBe("keep this unrelated setting");
  });

  it("replaces the whole combosOnlyProviders array by contract, without merging it", async () => {
    // The server contract is whole-array replacement for this key. A single client
    // that sends a shorter list really does drop the entries it did not send.
    // That is what makes the staged read-modify-write mandatory on the client.
    const response = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: { combosOnlyProviders: ["anthropic"] },
    }));
    expect(response.status).toBe(200);
    expect((await readStoredSettings()).combosOnlyProviders).toEqual(["anthropic"]);
  });

  it("rejects a malformed combosOnlyProviders patch without touching stored state", async () => {
    const before = (await readStoredSettings()).combosOnlyProviders;
    const response = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: { combosOnlyProviders: "openai" },
    }));
    expect(response.status).toBe(400);
    expect((await readStoredSettings()).combosOnlyProviders).toEqual(before);
  });

  // Acceptance of #2718 at the server: the provider-scoped command is merged against the
  // stored row inside the transaction, so both concurrent defaults survive.
  it("preserves both provider defaults when two providers are saved concurrently", async () => {
    const rendezvous = createRendezvous(2);
    const [openai, anthropic] = await Promise.all([
      sendProviderChange("openai", true, { rendezvous }),
      sendProviderChange("anthropic", true, { rendezvous }),
    ]);
    expect(openai.status).toBe(200);
    expect(anthropic.status).toBe(200);

    const stored = await readStoredSettings();
    expect(stored.combosOnlyProviders[0]).toBe("codex");
    expect([...stored.combosOnlyProviders].sort()).toEqual(["anthropic", "codex", "openai"]);
    expect(stored.customPromptEnabled).toBe(true);
    expect(stored.customPrompt).toBe("keep this unrelated setting");
  });

  it("keeps a concurrent enable and disable of different providers", async () => {
    const rendezvous = createRendezvous(2);
    const responses = await Promise.all([
      sendProviderChange("codex", false, { rendezvous }),
      sendProviderChange("openai", true, { rendezvous }),
    ]);
    expect(responses.map((response) => response.status)).toEqual([200, 200]);
    expect((await readStoredSettings()).combosOnlyProviders).toEqual(["openai"]);
  });

  it("enables and disables through the command, canonicalizing aliases", async () => {
    const enabled = await sendProviderChange("  anthropic  ", true);
    expect(enabled.status).toBe(200);
    expect(enabled.body.combosOnlyProviders).toEqual(["codex", "anthropic"]);

    // An alias of a stored canonical id removes that entry.
    const disabled = await sendProviderChange("cx", false);
    expect(disabled.status).toBe(200);
    expect((await readStoredSettings()).combosOnlyProviders).toEqual(["anthropic"]);
  });

  it("is idempotent for an already-enabled or already-disabled provider", async () => {
    expect((await sendProviderChange("codex", true)).status).toBe(200);
    expect((await sendProviderChange("cx", true)).status).toBe(200);
    expect((await readStoredSettings()).combosOnlyProviders).toEqual(["codex"]);

    expect((await sendProviderChange("openai", false)).status).toBe(200);
    expect((await readStoredSettings()).combosOnlyProviders).toEqual(["codex"]);
  });

  it("applies other validated keys in the same patch and never stores the command", async () => {
    const response = await sendProviderChange("openai", true, { extra: { customPrompt: "changed with the command" } });
    expect(response.status).toBe(200);
    expect(response.body).not.toHaveProperty("combosOnlyProviderChange");

    const stored = await readStoredSettings();
    expect(stored).not.toHaveProperty("combosOnlyProviderChange");
    expect(stored.combosOnlyProviders).toEqual(["codex", "openai"]);
    expect(stored.customPromptEnabled).toBe(true);
    expect(stored.customPrompt).toBe("changed with the command");
  });

  it("leaves model visibility overrides untouched", async () => {
    const override = await providerModelsRoute.PATCH(makeRequest("http://durindoor.local/api/provider-models?provider=openai", {
      method: "PATCH",
      body: { modelIds: ["gpt-keep"], visibilityMode: "hidden" },
    }));
    expect(override.status ?? 200).toBe(200);
    const recordsOf = async () => (await providerModelsRoute.GET(makeRequest("http://durindoor.local/api/provider-models?provider=openai"))).body.records;
    const before = await recordsOf();

    expect((await sendProviderChange("openai", true)).status).toBe(200);
    expect((await sendProviderChange("openai", false)).status).toBe(200);
    expect(await recordsOf()).toEqual(before);
    expect(JSON.stringify(before)).toContain("gpt-keep");
  });

  it.each([
    ["a string", "openai"],
    ["an array", [{ provider: "openai", enabled: true }]],
    ["null", null],
    ["a missing enabled flag", { provider: "openai" }],
    ["a string enabled flag", { provider: "openai", enabled: "true" }],
    ["an empty provider", { provider: "   ", enabled: true }],
    ["a non-string provider", { provider: 7, enabled: true }],
    ["an extra key", { provider: "openai", enabled: true, combosOnlyProviders: [] }],
  ])("rejects a command that is %s without writing", async (_label, command) => {
    const before = await readStoredSettings();
    const response = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: { combosOnlyProviderChange: command, customPrompt: "must not be written" },
    }));
    expect(response.status).toBe(400);
    expect(response.body.error).toBe("Invalid combosOnlyProviderChange");
    expect(await readStoredSettings()).toEqual(before);
  });

  it("rejects an ambiguous command mixed with a whole-array replacement without writing", async () => {
    const before = await readStoredSettings();
    const response = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: { combosOnlyProviders: ["anthropic"], combosOnlyProviderChange: { provider: "openai", enabled: true } },
    }));
    expect(response.status).toBe(400);
    expect(await readStoredSettings()).toEqual(before);
  });

  it("refuses a command combined with a password change without writing", async () => {
    const before = await readStoredSettings();
    const response = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: {
        newPassword: "a-new-dashboard-password-2718",
        currentPassword: "irrelevant",
        combosOnlyProviderChange: { provider: "openai", enabled: true },
      },
    }));
    expect(response.status).toBe(400);
    expect(await readStoredSettings()).toEqual(before);
  });
});

/* ------------------------------------------------------------------ *
 * Block B -- the shipped component saving through the real handler    *
 * ------------------------------------------------------------------ */

const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

describe("#2718 shipped component: concurrent provider default saves", () => {
  let host = null;
  let secondHost = null;
  let root = null;
  let secondRoot = null;
  let fetchLog = [];
  let settingsReads = null;
  let settingsPatches = null;
  let providerModelReads = null;
  let settingsPatchRendezvous = null;

  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true;
    fetchLog = [];
    settingsReads = createCounter();
    settingsPatches = createCounter();
    providerModelReads = createCounter();
    settingsPatchRendezvous = null;

    vi.stubGlobal("fetch", vi.fn(async (input, init = {}) => {
      const raw = typeof input === "string" ? input : String(input?.url ?? input);
      const url = new URL(raw, "http://durindoor.local");
      const method = (init?.method || "GET").toUpperCase();
      fetchLog.push({ method, path: url.pathname, search: url.search, body: init?.body ?? null });

      const respond = (response) => ({
        ok: response.status < 400,
        status: response.status,
        json: async () => response.body,
      });

      if (url.pathname === "/api/settings") {
        if (method === "GET") {
          const response = await settingsRoute.GET(makeRequest(url.toString()));
          settingsReads.increment();
          return respond(response);
        }
        if (method === "PATCH") {
          const payload = JSON.parse(init.body);
          if (settingsPatchRendezvous) await settingsPatchRendezvous.wait();
          const response = await settingsRoute.PATCH(makeRequest(url.toString(), { method, body: payload }));
          settingsPatches.increment();
          return respond(response);
        }
      }

      if (url.pathname === "/api/provider-nodes" && method === "GET") {
        const response = await providerNodesRoute.GET(makeRequest(url.toString()));
        return respond(response);
      }

      if (url.pathname === "/api/provider-models" && method === "GET") {
        const response = await providerModelsRoute.GET(makeRequest(url.toString()));
        providerModelReads.increment();
        return respond(response);
      }

      throw new Error(`unexpected fetch in the component block: ${method} ${url.pathname}`);
    }));

    host = document.createElement("div");
    secondHost = document.createElement("div");
    document.body.appendChild(host);
    document.body.appendChild(secondHost);
    root = createRoot(host);
    secondRoot = createRoot(secondHost);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); secondRoot.unmount(); });
    host.remove();
    secondHost.remove();
    vi.unstubAllGlobals();
  });

  /**
   * Render both shipped controls and wait until both finished their initial load.
   *
   * React 19 flushes its act queue only after an async act callback resolves, so the
   * waits below never sit inside the same act scope as the work that produces them.
   * Every wait is a counter the real request path increments -- never a sleep.
   */
  async function renderBoth() {
    await act(async () => {
      root.render(React.createElement(ModelVisibilityControls, { provider: "openai", models: [{ id: "gpt-a" }], customModels: [] }));
      secondRoot.render(React.createElement(ModelVisibilityControls, { provider: "anthropic", models: [{ id: "claude-a" }], customModels: [] }));
      await flush();
    });
    await act(async () => {
      await providerModelReads.waitFor(2);
      await flush();
    });
    // The real provider-models route answered: the control is interactive.
    expect(host.textContent).not.toContain("Could not load model visibility.");
    expect(secondHost.textContent).not.toContain("Could not load model visibility.");
  }

  const checkboxOf = (container) => container.querySelector('input[type="checkbox"]');

  it("keeps both provider defaults when the two control saves are sequential (control)", async () => {
    const seed = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: { combosOnlyProviders: [] },
    }));
    expect(seed.status).toBe(200);

    await renderBoth();

    await act(async () => {
      checkboxOf(host).click();
      await flush();
    });
    await act(async () => {
      await settingsPatches.waitFor(1);
      await providerModelReads.waitFor(3);
      await flush();
    });
    await act(async () => {
      checkboxOf(secondHost).click();
      await flush();
    });
    await act(async () => {
      await settingsPatches.waitFor(2);
      await providerModelReads.waitFor(4);
      await flush();
    });

    const stored = await readStoredSettings();
    expect(stored.combosOnlyProviders).toEqual(["openai", "anthropic"]);
  });

  // Acceptance of #2718 through the shipped control: both PATCH requests are held at the
  // API boundary until both controls have sent theirs, then both reach the real handler.
  it("keeps both provider defaults when two controls save concurrently", async () => {
    const seed = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: { combosOnlyProviders: [], customPrompt: "unrelated control setting" },
    }));
    expect(seed.status).toBe(200);

    await renderBoth();

    settingsPatchRendezvous = createRendezvous(2);

    await act(async () => {
      checkboxOf(host).click();
      checkboxOf(secondHost).click();
      await flush();
    });
    await act(async () => {
      await settingsPatchRendezvous.waitForArrival(2);
      await settingsPatches.waitFor(2);
      await providerModelReads.waitFor(4);
      await flush();
    });

    // Each control sent only its own provider-scoped command; neither read settings.
    const patches = fetchLog.filter((entry) => entry.method === "PATCH" && entry.path === "/api/settings");
    expect(patches.map((entry) => JSON.parse(entry.body)).sort((a, b) => a.combosOnlyProviderChange.provider.localeCompare(b.combosOnlyProviderChange.provider))).toEqual([
      { combosOnlyProviderChange: { provider: "anthropic", enabled: true } },
      { combosOnlyProviderChange: { provider: "openai", enabled: true } },
    ]);
    expect(fetchLog.some((entry) => entry.method === "GET" && entry.path === "/api/settings")).toBe(false);

    // Both controls report success, and both defaults are stored.
    expect(host.textContent).toContain("Provider default saved.");
    expect(secondHost.textContent).toContain("Provider default saved.");
    expect(checkboxOf(host).checked).toBe(true);
    expect(checkboxOf(secondHost).checked).toBe(true);
    const stored = await readStoredSettings();
    expect([...stored.combosOnlyProviders].sort()).toEqual(["anthropic", "openai"]);
    expect(stored.customPrompt).toBe("unrelated control setting");
  });

  it("disables one provider default from its control without touching the other", async () => {
    const seed = await settingsRoute.PATCH(makeRequest("http://durindoor.local/api/settings", {
      method: "PATCH",
      body: { combosOnlyProviders: ["openai", "anthropic"] },
    }));
    expect(seed.status).toBe(200);

    await renderBoth();
    expect(checkboxOf(host).checked).toBe(true);

    await act(async () => {
      checkboxOf(host).click();
      await flush();
    });
    await act(async () => {
      await settingsPatches.waitFor(1);
      await providerModelReads.waitFor(3);
      await flush();
    });

    expect(host.textContent).toContain("Provider default saved.");
    expect(checkboxOf(host).checked).toBe(false);
    expect((await readStoredSettings()).combosOnlyProviders).toEqual(["anthropic"]);
  });
});
