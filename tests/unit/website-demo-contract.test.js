import { readdirSync, readFileSync, existsSync } from "node:fs";
import { resolve, relative, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import { vi } from "vitest";
import registerOAuth from "../../website/src/mock/handlers/providers/oauth.js";
import { createRouter } from "../../website/src/mock/router.js";
import { registerAll } from "../../website/src/mock/handlers/index.js";
import { store } from "../../website/src/mock/store.js";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "../..");
function files(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = resolve(dir, entry.name);
    return entry.isDirectory() ? files(path) : [path];
  });
}

// These real endpoints are deliberately unavailable in the public demo.
const unsupported = new Set([
  // Authentication enrollment and external callbacks are unavailable in the demo.
  "/api/auth/mfa/disable", "/api/auth/mfa/enable", "/api/auth/mfa/setup", "/api/auth/mfa/verify", "/api/auth/oidc/callback",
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

  it("completes Cursor demo sessions once and respects cancel and expiry", () => {
    const router = createRouter();
    let rows = [];
    let nextId = 0;
    const demoStore = {
      list: () => rows,
      newId: () => `cursor-demo-${++nextId}`,
      insert: (_collection, row) => { rows = [...rows, row]; },
    };
    registerOAuth(router, { store: demoStore });
    const call = (action, body = {}) => {
      const hit = router.match("POST", `/api/oauth/cursor/login/${action}`);
      expect(hit).not.toBeNull();
      return hit.route.handler({ params: hit.params, body, url: new URL("https://demo.invalid/dashboard") });
    };
    const first = call("start");
    expect(new URL(first.loginUrl).origin).toBe("https://demo.invalid");
    expect(first.expiresInSeconds).toBe(60);
    const body = { sessionId: first.sessionId };
    expect(call("poll", body)).toEqual({ status: "pending" });
    expect(rows).toHaveLength(0);
    const done = call("poll", body);
    expect(done.status).toBe("ok");
    expect(done.success).toBe(true);
    expect(done.connection.provider).toBe("cursor");
    expect(call("poll", body)).toEqual(done);
    expect(rows).toHaveLength(1);
    for (const secret of ["accessToken", "refreshToken", "apiKey", "demoQuota"]) {
      expect(done.connection).not.toHaveProperty(secret);
    }
    const second = call("start");
    expect(second.sessionId).not.toBe(first.sessionId);
    call("poll", { sessionId: second.sessionId });
    const other = call("poll", { sessionId: second.sessionId });
    expect(other.connection.id).not.toBe(done.connection.id);
    expect(rows).toHaveLength(2);
    const cancelled = call("start");
    expect(call("cancel", { sessionId: cancelled.sessionId })).toEqual({ success: true });
    expect(call("poll", { sessionId: cancelled.sessionId }).status).toBe("error");
    expect(call("poll", { sessionId: "missing" }).status).toBe("error");
    const expired = call("start");
    const now = Date.now();
    const clock = vi.spyOn(Date, "now").mockReturnValue(now + 61000);
    try {
      expect(call("poll", { sessionId: expired.sessionId }).status).toBe("error");
      expect(rows).toHaveLength(2);
    } finally {
      clock.mockRestore();
    }
  });

  it("provides pages for sidebar hrefs", () => {
    const source = readFileSync(resolve(root, "src/shared/components/SidebarNavIcons.js"), "utf8");
    const hrefs = [...source.matchAll(/href:\s*["'](\/dashboard(?:\/[^"']*)?)["']/g)].map((match) => match[1]);
    expect(hrefs.length).toBeGreaterThan(0);
    expect(hrefs.filter((href) => !existsSync(resolve(root, `website/src/app${href}/page.js`)))).toEqual([]);
  });
});
