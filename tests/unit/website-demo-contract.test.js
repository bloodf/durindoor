import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { createRouter } from "../../website/src/mock/router.js";
import { registerAll } from "../../website/src/mock/handlers/index.js";
import { store } from "../../website/src/mock/store.js";
import { CONNECTIONS } from "../../website/src/mock/handlers/providers/shared.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

// These real endpoints are deliberately unavailable in the public demo.
// Authentication enrollment and external callbacks are not listed here: the
// demo answers them with an explicit refusal (website/src/mock/handlers/
// security.js), so the coverage guard below demands that answer instead of
// excusing the route.
const unsupported = new Set([
  // These advanced management operations have no demo implementation yet.
  "/api/combos/:param/restore", "/api/combos/:param/stale-steps", "/api/deployment-mode",
  "/api/mcp-gateway/oauth/:param/:param", "/api/media-providers/routes", "/api/media-providers/tts/elevenlabs/models",
  "/api/models/auto-sync", "/api/models/discovered", "/api/models/test-results",
  "/api/oauth/xiaomi-mimo/login/start", "/api/oauth/xiaomi-mimo/login/status",
  "/api/providers/:param/quota-threshold", "/api/providers/:param/refresh-profile", "/api/providers/:param/refresh-token",
  "/api/providers/cookie-import/pairing", "/api/providers/openrouter/routing", "/api/settings/quota-provider-order",
  "/api/timeline/:param/meta", "/api/usage/:param/claude-reset",
  // Catch-all gateway routes are not dashboard mock endpoints.
  "/api/:param", "/api/v1/:param",
]);

function routePattern(file) {
  return "/api/" + relative(resolve(root, "src/app/api"), dirname(file)).split("/").map((part) => part.startsWith("[") ? ":param" : part).join("/");
}
function sample(pattern) { return pattern.replace(/:[^/]+/g, "demo-id"); }
function matches(pattern, path) {
  const parts = pattern.split("/");
  const actual = path.split("/");
  return parts.length === actual.length && parts.every((part, i) => part.startsWith(":") || part === actual[i]);
}

describe("website demo contract", () => {
  it("covers API route literals used by dashboard UI", () => {
    const routes = files(resolve(root, "src/app/api")).filter((file) => file.endsWith("/route.js")).map(routePattern);
    const uiFiles = ["src/app/(dashboard)", "src/shared"].flatMap((dir) => files(resolve(root, dir))).filter((file) => /\.[jt]sx?$/.test(file) && !/\.(stories|test)\./.test(file));
    const called = new Set();
    for (const file of uiFiles) {
      const source = readFileSync(file, "utf8");
      for (const match of source.matchAll(/[`"'](\/api\/[^`"'\s]*)[`"']/g)) {
        const path = match[1].split("?")[0].replace(/\$\{[^}]+\}/g, "demo-id");
        for (const route of routes) if (matches(route, path)) called.add(route);
      }
    }
    const router = createRouter();
    registerAll(router, { store, external: () => {} });
    const missing = [...called].filter((route) => !unsupported.has(route) && !["GET", "POST", "PUT", "PATCH", "DELETE"].some((method) => router.match(method, sample(route))));
    expect(missing.sort()).toEqual([]);
    expect(called.size).toBeGreaterThan(0);
  });

  it("serves and updates the new demo fixtures", () => {
    const router = createRouter();
    registerAll(router, { store, external: () => {} });
    const call = (method, path, body, query = {}) => {
      const hit = router.match(method, path);
      expect(hit).not.toBeNull();
      return hit.route.handler({ params: hit.params, body, query });
    };
    expect(call("GET", "/api/combos/presets", undefined, { source: "cursor" }).items.length).toBeGreaterThan(0);
    expect(call("GET", "/api/key-groups").groups).toEqual([]);
    expect(call("PUT", "/api/models/enabled", { providerAlias: "demo", ids: ["model"] }).ids).toEqual(["model"]);
    expect(call("GET", "/api/models/enabled", undefined, { providerAlias: "demo" }).ids).toEqual(["model"]);
    const key = call("GET", "/api/keys").keys[0];
    expect(call("GET", "/api/keys/usage").usage[key.id].limits).toEqual([]);
    expect(call("POST", `/api/keys/${key.id}/rotate`).body.key).toBeTruthy();
    expect(call("GET", "/api/providers/openai/readiness").authentication.status).toBe("UNKNOWN");
  });

  it("provides pages for sidebar hrefs", () => {
    const source = readFileSync(resolve(root, "src/shared/components/SidebarNavIcons.js"), "utf8");
    const hrefs = [...source.matchAll(/href:\s*["'](\/dashboard(?:\/[^"']*)?)["']/g)].map((match) => match[1]);
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((href) => !existsSync(resolve(root, `website/src/app${href}/page.js`)))).toEqual([]);
  });

  it("answers the UC consumer sign-in routes instead of listing them unsupported", () => {
    const ucRoutes = [
      "/api/providers/uc/cookies/import",
      "/api/providers/uc/signin/cancel",
      "/api/providers/uc/signin/start",
      "/api/providers/uc/signin/verify",
    ];
    // A missing route must be implemented, not hidden by the unsupported list.
    expect(ucRoutes.filter((route) => unsupported.has(route))).toEqual([]);
    const router = createRouter();
    registerAll(router, { store, external: () => {} });
    for (const route of ucRoutes) {
      expect(router.match("POST", route), route).not.toBeNull();
    }
  });

  it("runs the UC consumer sign-in flow on synthetic demo data only", () => {
    const router = createRouter();
    registerAll(router, { store, external: () => {} });
    const call = (method, path, body) => {
      const hit = router.match(method, path);
      expect(hit, `${method} ${path}`).not.toBeNull();
      return hit.route.handler({ params: hit.params, body, query: {} });
    };
    const ucConnections = () => store.list(CONNECTIONS).filter((row) => row.provider === "uc");
    const seeded = ucConnections().length;
    const created = [];
    try {
      // The panel probes the flow by cancelling a flow id that does not exist
      // and renders itself only on the `unknown_flow` answer.
      const probe = call("POST", "/api/providers/uc/signin/cancel", { flowId: "00000000-0000-4000-8000-000000000000" });
      expect(probe.status).toBe(404);
      expect(probe.body).toEqual({ error: expect.any(String), kind: "unknown_flow" });

      // A flow id that is not a flow id at all is refused the same way.
      expect(call("POST", "/api/providers/uc/signin/verify", { flowId: "not-a-flow", code: "123456" })).toMatchObject({ status: 404, body: { kind: "unknown_flow" } });

      // Consent is required before a flow starts.
      expect(call("POST", "/api/providers/uc/signin/start", { email: "demo@example.com" })).toMatchObject({ status: 400, body: { kind: "consent_required" } });
      expect(call("POST", "/api/providers/uc/signin/start", { email: "not-an-email", consent: true })).toMatchObject({ status: 400, body: { kind: "invalid_input" } });

      const start = call("POST", "/api/providers/uc/signin/start", { email: "demo@example.com", consent: true });
      expect(start.flowId).toBeTruthy();
      expect(start.state).toBe("code_sent");
      expect(start.attemptsLeft).toBeGreaterThan(0);
      expect(Number.isFinite(start.expiresAt)).toBe(true);

      // A code that is not six digits never verifies, and it costs no attempt.
      const wrong = call("POST", "/api/providers/uc/signin/verify", { flowId: start.flowId, code: "12345" });
      expect(wrong.status).toBe(400);
      expect(wrong.body.kind).toBe("invalid_input");
      expect(wrong.body.attemptsLeft).toBe(start.attemptsLeft);

      const verified = call("POST", "/api/providers/uc/signin/verify", { flowId: start.flowId, code: "123456" });
      expect(verified.connectionId).toBeTruthy();
      created.push(verified.connectionId);
      const connection = store.find(CONNECTIONS, verified.connectionId);
      expect(connection).toMatchObject({ provider: "uc", authType: "cookie", email: null });
      expect(connection.providerSpecificData.ucAuthSource).toBe("email-code");
      // No real credential and no email reach the demo store.
      expect(connection.providerSpecificData.ucClientCookie).toMatch(/^demo-uc-client-cookie-/);
      expect(JSON.stringify(connection)).not.toContain("demo@example.com");

      // A second sign-in of the same account replaces that account's connection.
      const again = call("POST", "/api/providers/uc/signin/start", { email: "demo@example.com", consent: true });
      const reverified = call("POST", "/api/providers/uc/signin/verify", { flowId: again.flowId, code: "654321" });
      expect(reverified.connectionId).toBe(verified.connectionId);
      expect(ucConnections()).toHaveLength(seeded + 1);

      // A cancelled flow is gone; cancelling it again answers `unknown_flow`.
      const pending = call("POST", "/api/providers/uc/signin/start", { email: "other@example.com", consent: true });
      expect(call("POST", "/api/providers/uc/signin/cancel", { flowId: pending.flowId })).toEqual({ cancelled: true });
      expect(call("POST", "/api/providers/uc/signin/cancel", { flowId: pending.flowId }).body.kind).toBe("unknown_flow");

      // A pasted session is never stored: only the derived account slot is.
      const imported = call("POST", "/api/providers/uc/cookies/import", {
        consent: true,
        fields: { ucClientCookie: "real-client-cookie", ucSid: "sess_real_1", ucUid: "user_real_1", ucCookies: { __client: "real-client-cookie" } },
      });
      expect(imported.connectionId).toBeTruthy();
      created.push(imported.connectionId);
      const importedConnection = store.find(CONNECTIONS, imported.connectionId);
      expect(importedConnection.providerSpecificData.ucAuthSource).toBe("cookie-import");
      expect(importedConnection.providerSpecificData.ucClientCookie).not.toContain("real-client-cookie");
      const stored = JSON.stringify(store.list(CONNECTIONS));
      expect(stored).not.toContain("real-client-cookie");
      expect(stored).not.toContain("sess_real_1");
      expect(stored).not.toContain("user_real_1");

      // An incomplete paste is refused with the server's own kind.
      expect(call("POST", "/api/providers/uc/cookies/import", { consent: true, fields: { ucClientCookie: "real-client-cookie" } })).toMatchObject({ status: 400, body: { kind: "invalid_credential" } });
      expect(call("POST", "/api/providers/uc/cookies/import", { fields: { ucClientCookie: "c", ucSid: "s", ucUid: "u" } })).toMatchObject({ status: 400, body: { kind: "consent_required" } });
    } finally {
      created.forEach((id) => store.remove(CONNECTIONS, id));
    }
    // The demo store keeps its seeded rows: only the demo accounts were added.
    expect(ucConnections()).toHaveLength(seeded);
  });

  it("refuses the deliberately unsupported security management routes explicitly", () => {
    const router = createRouter();
    registerAll(router, { store, external: () => {} });
    const call = (method, path, body) => {
      const hit = router.match(method, path);
      expect(hit, `${method} ${path}`).not.toBeNull();
      return hit.route.handler({ params: hit.params, body, query: {} });
    };
    const securityRoutes = [
      ["GET", "/api/auth/entra-settings"],
      ["PUT", "/api/auth/entra-settings"],
      ["POST", "/api/auth/entra-settings/principals"],
      ["POST", "/api/auth/mfa/setup"],
      ["POST", "/api/auth/mfa/enable"],
      ["POST", "/api/auth/mfa/disable"],
      ["POST", "/api/auth/mfa/verify"],
      ["GET", "/api/auth/passkey/credentials"],
      ["PATCH", "/api/auth/passkey/credentials/:param"],
      ["DELETE", "/api/auth/passkey/credentials/:param"],
      ["POST", "/api/auth/passkey/register/options"],
      ["POST", "/api/auth/passkey/register/verify"],
      ["GET", "/api/auth/oidc/callback"],
    ];
    // An explicit refusal is an answer, so these routes are no longer excused
    // by the unsupported list.
    expect(securityRoutes.map(([, pattern]) => pattern).filter((pattern) => unsupported.has(pattern))).toEqual([]);

    const session = store.get("session");
    for (const [method, pattern] of securityRoutes) {
      const result = call(method, sample(pattern), { consent: true, code: "123456", password: "melon" });
      expect(result.status, `${method} ${pattern}`).toBe(501);
      expect(result.body.outcome, `${method} ${pattern}`).toBe("unavailable");
      expect(result.body.error, `${method} ${pattern}`).toMatch(/unavailable in the public demo/);
      // A refusal carries no credential and no session material.
      expect(JSON.stringify(result.body), `${method} ${pattern}`).not.toMatch(/token|cookie|secret|password/i);
    }
    // Nothing was enrolled and the demo session is untouched.
    expect(store.get("session")).toEqual(session);
  });
});
