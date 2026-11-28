import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/**
 * Outbound proxy environment ownership (#2780).
 *
 * The dashboard mirrors its proxy configuration into the process environment.
 * It must only ever touch the variables it wrote itself: an operator's
 * `HTTP_PROXY` has to survive a dashboard enable/disable cycle, and a stale
 * managed marker must not authorize deleting operator values.
 *
 * The tests are inert: dummy hosts, no network, no credentials, no services.
 * Each test runs against a private copy of the environment so the ownership
 * records of one test cannot leak into the next.
 */

const MANAGED_ENV_KEYS = [
  "HTTP_PROXY",
  "HTTPS_PROXY",
  "ALL_PROXY",
  "NO_PROXY",
  "NINE_ROUTER_PROXY_URL",
  "NINE_ROUTER_NO_PROXY",
  "NINE_ROUTER_PROXY_MANAGED"
];

const OPERATOR_PROXY = "http://operator-proxy.example.test:8080";
const OPERATOR_PROXY_AFTER = "http://operator-proxy-2.example.test:9090";
const DASHBOARD_PROXY = "http://dashboard-proxy.example.test:3128";
const DASHBOARD_PROXY_2 = "http://dashboard-proxy-2.example.test:3129";

let savedEnv = null;

/**
 * Load a fresh module instance; the ownership registry lives on `process.env`.
 * The import path stays a literal so the test runner resolves it statically.
 */
async function loadModule() {
  vi.resetModules();
  return import("../../src/lib/network/outboundProxy.js");
}

beforeEach(() => {
  savedEnv = process.env;
  // A fresh environment object is also a fresh ownership key, so every test
  // starts without the records of the previous one.
  process.env = { ...savedEnv };
  for (const key of MANAGED_ENV_KEYS) delete process.env[key];
});

afterEach(() => {
  process.env = savedEnv;
  savedEnv = null;
});

describe("outbound proxy env ownership (#2780)", () => {
  it("keeps the operator proxy when only the no-proxy list is managed", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundNoProxy: "localhost" });
    expect(process.env.NO_PROXY).toBe("localhost");
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);

    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.NO_PROXY).toBeUndefined();
  });

  it("restores the operator proxy values the dashboard replaced", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;
    process.env.HTTPS_PROXY = OPERATOR_PROXY;
    process.env.ALL_PROXY = OPERATOR_PROXY;

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });
    expect(process.env.HTTP_PROXY).toBe("http://dashboard-proxy.example.test:3128/");
    expect(process.env.HTTPS_PROXY).toBe("http://dashboard-proxy.example.test:3128/");
    expect(process.env.ALL_PROXY).toBe("http://dashboard-proxy.example.test:3128/");

    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.HTTPS_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.ALL_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.NINE_ROUTER_PROXY_MANAGED).toBeUndefined();
  });

  it("removes only the variables the dashboard wrote itself", async () => {
    const { applyOutboundProxyEnv } = await loadModule();

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });
    expect(process.env.HTTP_PROXY).toBe("http://dashboard-proxy.example.test:3128/");
    expect(process.env.NINE_ROUTER_PROXY_URL).toBe("http://dashboard-proxy.example.test:3128/");

    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBeUndefined();
    expect(process.env.HTTPS_PROXY).toBeUndefined();
    expect(process.env.ALL_PROXY).toBeUndefined();
    expect(process.env.NINE_ROUTER_PROXY_URL).toBeUndefined();
    expect(process.env.NINE_ROUTER_PROXY_MANAGED).toBeUndefined();
  });

  it("clears one group at a time when a single field is emptied", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;

    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: DASHBOARD_PROXY,
      outboundNoProxy: "localhost,127.0.0.1"
    });
    expect(process.env.HTTP_PROXY).toBe("http://dashboard-proxy.example.test:3128/");
    expect(process.env.NO_PROXY).toBe("localhost,127.0.0.1");

    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "",
      outboundNoProxy: "localhost,127.0.0.1"
    });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.NO_PROXY).toBe("localhost,127.0.0.1");

    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: DASHBOARD_PROXY,
      outboundNoProxy: ""
    });
    expect(process.env.HTTP_PROXY).toBe("http://dashboard-proxy.example.test:3128/");
    expect(process.env.NO_PROXY).toBeUndefined();
  });

  it("keeps the original prior value across repeated updates", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });
    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY_2 });
    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });
    expect(process.env.HTTP_PROXY).toBe("http://dashboard-proxy.example.test:3128/");

    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
  });

  it("restores an empty operator value instead of removing the variable", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = "";

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });
    expect(process.env.HTTP_PROXY).toBe("http://dashboard-proxy.example.test:3128/");

    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBe("");
    expect(Object.hasOwn(process.env, "HTTP_PROXY")).toBe(true);
  });

  it("keeps an operator value written after the dashboard wrote its own", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });
    expect(process.env.HTTP_PROXY).toBe("http://dashboard-proxy.example.test:3128/");

    process.env.HTTP_PROXY = OPERATOR_PROXY_AFTER;
    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY_AFTER);
  });

  it("keeps an operator value that was removed while the dashboard managed the variable", async () => {
    const { applyOutboundProxyEnv } = await loadModule();

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });
    delete process.env.HTTP_PROXY;

    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBeUndefined();
    expect(Object.hasOwn(process.env, "HTTP_PROXY")).toBe(false);
  });

  it("does not delete operator values for a stale managed marker", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.NINE_ROUTER_PROXY_MANAGED = "1";
    process.env.HTTP_PROXY = OPERATOR_PROXY;
    process.env.NO_PROXY = "localhost";

    applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.NO_PROXY).toBe("localhost");
    // The marker no longer claims an ownership that does not exist.
    expect(process.env.NINE_ROUTER_PROXY_MANAGED).toBeUndefined();
  });

  it("shares ownership across duplicate module instances in the same process", async () => {
    const first = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;
    first.applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });

    const second = await loadModule();
    second.applyOutboundProxyEnv({ outboundProxyEnabled: false });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
  });

  it("ignores an unusable proxy URL and leaves the environment alone", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;

    applyOutboundProxyEnv({
      outboundProxyEnabled: true,
      outboundProxyUrl: "http://dashboard-proxy.example.test:3128\nmalicious"
    });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.HTTPS_PROXY).toBeUndefined();
    expect(process.env.ALL_PROXY).toBeUndefined();
    expect(process.env.NINE_ROUTER_PROXY_MANAGED).toBeUndefined();
  });

  it("leaves the environment untouched when no app values are supplied", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;
    process.env.NO_PROXY = "localhost";

    applyOutboundProxyEnv({});
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.NO_PROXY).toBe("localhost");
    expect(process.env.NINE_ROUTER_PROXY_MANAGED).toBeUndefined();

    applyOutboundProxyEnv();
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.NO_PROXY).toBe("localhost");
  });

  it("keeps blank app values from touching the operator environment", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: "", outboundNoProxy: "" });
    expect(process.env.HTTP_PROXY).toBe(OPERATOR_PROXY);
    expect(process.env.NO_PROXY).toBeUndefined();
    expect(process.env.NINE_ROUTER_PROXY_MANAGED).toBeUndefined();
  });

  it("keeps the ownership records out of the environment", async () => {
    const { applyOutboundProxyEnv } = await loadModule();
    process.env.HTTP_PROXY = OPERATOR_PROXY;

    applyOutboundProxyEnv({ outboundProxyEnabled: true, outboundProxyUrl: DASHBOARD_PROXY });
    const dashboardKeys = Object.keys(process.env)
      .filter((key) => key.startsWith("NINE_ROUTER_"))
      .sort();
    expect(dashboardKeys).toEqual(["NINE_ROUTER_PROXY_MANAGED", "NINE_ROUTER_PROXY_URL"]);
  });
});
