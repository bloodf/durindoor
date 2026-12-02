import { spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";
import { describe, it, expect } from "vitest";

const helper = fileURLToPath(new URL("../../src/lib/network/outboundProxy.js", import.meta.url));

// Every case imports the actual helper in a fresh, scrubbed process; no operator env is copied.
function isolated(body, initial = {}) {
  const result = spawnSync(process.execPath, ["--input-type=module", "-e", `
    import assert from "node:assert/strict";
    import { applyOutboundProxyEnv as apply } from ${JSON.stringify(helper)};
    const env = process.env;
    const proxy = "http://app.invalid:8080/";
    const next = "socks5h://next.invalid:9090/";
    const on = (url, no) => apply({outboundProxyEnabled:true, outboundProxyUrl:url, outboundNoProxy:no});
    ${body}
  `], { env: { ...initial }, encoding: "utf8", timeout: 10000 });
  expect(result.error).toBeUndefined();
  expect(result.status, result.stderr).toBe(0);
}

const operators = { HTTP_PROXY: "http://operator.invalid/", HTTPS_PROXY: "https://operator.invalid/", ALL_PROXY: "socks4://operator.invalid/", NO_PROXY: "operator.invalid" };

describe("outbound proxy environment ownership", () => {
  it("retains operator proxies after noProxy-only enable and disable", () => {
    isolated(`
      on("", " local.invalid ");
      assert.equal(env.NO_PROXY, "local.invalid");
      apply();
      assert.deepEqual(Object.fromEntries(Object.keys(${JSON.stringify(operators)}).map(k => [k, env[k]])), ${JSON.stringify(operators)});
    `, operators);
  });

  it.each([{}, operators])("restores exact originals across repeated proxy and both-field updates: %j", initial => {
    isolated(`
      on(" http://app.invalid:8080 ", "");
      assert.equal(env.HTTP_PROXY, proxy);
      assert.equal(env.HTTPS_PROXY, proxy);
      assert.equal(env.ALL_PROXY, proxy);
      assert.equal(env.NINE_ROUTER_PROXY_URL, proxy);
      assert.equal(env.NINE_ROUTER_PROXY_MANAGED, "1");
      on(next, "local.invalid");
      on(proxy, "next.invalid");
      apply({outboundProxyEnabled:false});
      for (const name of ["HTTP_PROXY","HTTPS_PROXY","ALL_PROXY","NO_PROXY","NINE_ROUTER_PROXY_URL","NINE_ROUTER_NO_PROXY","NINE_ROUTER_PROXY_MANAGED"])
        assert.equal(env[name], ${JSON.stringify(initial)}[name]);
    `, initial);
  });

  it("clears each field independently and preserves unrelated and lowercase variables", () => {
    isolated(`
      on(proxy, "local.invalid");
      on("", "local.invalid");
      assert.equal(env.HTTP_PROXY, "http://operator.invalid/");
      assert.equal(env.NO_PROXY, "local.invalid");
      assert.equal(env.NINE_ROUTER_PROXY_URL, undefined);
      on(next, "");
      assert.equal(env.NO_PROXY, "operator.invalid");
      assert.equal(env.HTTP_PROXY, next);
      on("", "");
      assert.equal(env.HTTP_PROXY, "http://operator.invalid/");
      assert.equal(env.NINE_ROUTER_PROXY_MANAGED, undefined);
      assert.equal(env.http_proxy, "lower");
      assert.equal(env.https_proxy, "lower-secure");
      assert.equal(env.all_proxy, "lower-all");
      assert.equal(env.no_proxy, "lower-no");
      assert.equal(env.UNRELATED, "untouched");
    `, { ...operators, http_proxy: "lower", https_proxy: "lower-secure", all_proxy: "lower-all", no_proxy: "lower-no", UNRELATED: "untouched" });
  });

  it("preserves external replacements and deletions through repeated application and release", () => {
    isolated(`
      on(proxy, "local.invalid");
      env.HTTP_PROXY = "http://external.invalid/";
      delete env.HTTPS_PROXY;
      env.NO_PROXY = "external.invalid";
      env.NINE_ROUTER_PROXY_URL = "http://external-marker.invalid/";
      on(next, "next.invalid");
      on(proxy, "local.invalid");
      assert.equal(env.HTTP_PROXY, "http://external.invalid/");
      assert.equal(env.HTTPS_PROXY, undefined);
      assert.equal(env.NO_PROXY, "external.invalid");
      apply();
      assert.equal(env.HTTP_PROXY, "http://external.invalid/");
      assert.equal(env.HTTPS_PROXY, undefined);
      assert.equal(env.NO_PROXY, "external.invalid");
      assert.equal(env.NINE_ROUTER_PROXY_URL, "http://external-marker.invalid/");
      assert.equal(env.ALL_PROXY, "socks4://operator.invalid/");
    `, operators);
  });

  it("invalid URLs neither acquire ownership nor erase prior managed values", () => {
    isolated(`
      for (const bad of ["ftp://bad.invalid", "not a URL", "http://bad.invalid/\u0024x", "http://bad.invalid/\u005cx0apath"]) {
        on(bad, "");
        assert.equal(env.HTTP_PROXY, "http://operator.invalid/");
        assert.equal(env.NINE_ROUTER_PROXY_MANAGED, undefined);
      }
      on(proxy, "");
      on("invalid", "");
      assert.equal(env.HTTP_PROXY, proxy);
      assert.equal(env.NINE_ROUTER_PROXY_URL, proxy);
      assert.equal(env.NINE_ROUTER_PROXY_MANAGED, "1");
      apply();
      assert.equal(env.HTTP_PROXY, "http://operator.invalid/");
    `, operators);
  });

  it.each(["http", "https", "socks5", "socks4", "socks5h", "socks4a"])("keeps accepted %s URL normalization", scheme => {
    isolated(`
      on("  ${scheme}://dummy.invalid:1080  ", "");
      assert.equal(env.HTTP_PROXY, new URL("${scheme}://dummy.invalid:1080").href);
      apply();
      assert.equal(env.HTTP_PROXY, undefined);
    `);
  });

  it("conservatively preserves unknown legacy markers and their values", () => {
    const legacy = { ...operators, NINE_ROUTER_PROXY_MANAGED: "1", NINE_ROUTER_PROXY_URL: "http://legacy.invalid/", NINE_ROUTER_NO_PROXY: "legacy.invalid" };
    isolated(`
      apply();
      on("", "");
      assert.deepEqual({...env}, ${JSON.stringify(legacy)});
      on(proxy, "local.invalid");
      apply();
      assert.deepEqual({...env}, ${JSON.stringify(legacy)});
    `, legacy);
  });
});
