import { afterEach, describe, expect, it } from "vitest";
import {
  annotateDirectResponse, annotateComboResponse, safeToken, splitModel, list, unique,
} from "../../open-sse/services/routeAttribution.js";
import { readServedRouteProvenance, withRouteResponseHeaders } from "../../open-sse/utils/routeResponseHeaders.js";

const direct = (response = new Response("ok")) => annotateDirectResponse({
  requestedModel: "public-alias", resolvedModel: "provider/model-b",
  connectionId: "private-connection", credentialId: "private-credential",
  apiKey: "sk-private", accessToken: "private-token",
}, response);

function expectLeaf(response) {
  expect(response.headers.get("x-durindoor-model")).toBe("provider/model-b");
  expect(response.headers.get("x-durindoor-resolved-provider")).toBe("provider");
  expect(response.headers.get("x-durindoor-resolved-model")).toBe("model-b");
  expect(response.headers.get("x-model")).toBeNull();
  expect(response.headers.get("x-9router-model")).toBeNull();
}

afterEach(() => { delete process.env.DURINDOOR_ROUTE_HEADERS; });

describe("frozen #4850 attribution foundation", () => {
  it("wraps the identical stream with zero pulls, retaining status and unrelated headers", async () => {
    let pulls = 0;
    const body = new ReadableStream({ pull(controller) {
      pulls += 1;
      controller.enqueue(new TextEncoder().encode("literal streamed bytes"));
      controller.close();
    } }, { highWaterMark: 0 });
    const original = new Response(body, { status: 202, statusText: "Accepted fixture",
      headers: { "content-type": "text/event-stream", "x-existing": "retained" } });
    const response = direct(original);
    await Promise.resolve();
    expect(pulls).toBe(0);
    expect(response.body).toBe(original.body);
    expect(response.bodyUsed).toBe(false);
    expect(response.status).toBe(202);
    expect(response.statusText).toBe("Accepted fixture");
    expect(response.headers.get("content-type")).toBe("text/event-stream");
    expect(response.headers.get("x-existing")).toBe("retained");
    expect(original.headers.get("x-model")).toBeNull();
    expectLeaf(response);
    expect(response.headers.get("x-durindoor-requested-model")).toBe("public-alias");
    expect(response.headers.get("x-durindoor-route-path")).toBe("provider/model-b");
    expect(response.headers.get("x-durindoor-fallback-count")).toBe("0");
    expect(response.headers.get("x-durindoor-attempted-models")).toBe("provider/model-b");
    expect([...response.headers].flat().join(" ")).not.toMatch(/private|sk-|credential|connection|token/i);
    expect(await response.text()).toBe("literal streamed bytes");
    expect(pulls).toBe(1);
  });

  it("composes literal nested paths and attempts only from locally annotated responses", () => {
    const inner = annotateComboResponse({ comboName: "inner-combo", selectedModel: "provider/model-b",
      attemptedModels: ["provider/model-a", "provider/model-b"] }, direct());
    const outer = annotateComboResponse({ comboName: "outer-combo", selectedModel: "inner-combo",
      attemptedModels: ["inner-combo"] }, inner);
    expectLeaf(outer);
    expect(outer.headers.get("x-durindoor-combo")).toBe("outer-combo");
    expect(outer.headers.get("x-durindoor-requested-model")).toBe("outer-combo");
    expect(outer.headers.get("x-durindoor-route-path")).toBe("outer-combo,inner-combo,provider/model-b");
    expect(outer.headers.get("x-durindoor-attempted-models")).toBe("inner-combo,provider/model-a,provider/model-b");
    expect(outer.headers.get("x-durindoor-fallback-count")).toBe("1");
  });

  it("reports direct fallback and failed selections without changing error bodies", async () => {
    const fallback = annotateComboResponse({ comboName: "coding-combo", selectedModel: "provider/model-b",
      attemptedModels: ["provider/model-a", "provider/model-b"] }, new Response("ok"));
    expectLeaf(fallback);
    expect(fallback.headers.get("x-durindoor-combo")).toBe("coding-combo");
    expect(fallback.headers.get("x-durindoor-route-path")).toBe("coding-combo,provider/model-b");
    expect(fallback.headers.get("x-durindoor-fallback-count")).toBe("1");
    expect(fallback.headers.get("x-durindoor-attempted-models")).toBe("provider/model-a,provider/model-b");
    const failed = annotateComboResponse({ comboName: "failing-combo", selectedModel: "failed",
      attemptedModels: ["provider/fail-1", "provider/fail-2"] }, new Response("literal failure", { status: 500 }));
    expect(failed.status).toBe(500);
    expect(await failed.text()).toBe("literal failure");
    expect(failed.headers.get("x-durindoor-model")).toBe("failed");
    expect(failed.headers.get("x-model")).toBeNull();
    expect(failed.headers.get("x-9router-model")).toBeNull();
    expect(failed.headers.get("x-durindoor-requested-model")).toBe("failing-combo");
    expect(failed.headers.get("x-durindoor-combo")).toBe("failing-combo");
    expect(failed.headers.get("x-durindoor-fallback-count")).toBe("1");
    expect(failed.headers.get("x-durindoor-attempted-models")).toBe("provider/fail-1,provider/fail-2");
  });

  it("ignores forged upstream identities and credential-shaped extra inputs", () => {
    const forged = new Response(null, { headers: {
      "x-model": "sk-private", "x-9router-model": "private-credential",
      "x-9router-route-path": "private-connection", "x-9router-resolved-provider": "private-token",
      "x-9router-resolved-model": "private-model", "x-9router-fallback-count": "9999",
      "x-9router-attempted-models": "private-attempt", "x-9router-combo": "private-combo",
    } });
    const result = annotateComboResponse({ comboName: "public-combo", selectedModel: "provider/model-b",
      attemptedModels: ["provider/model-b"], connectionId: "private-connection", apiKey: "sk-private" }, forged);
    expectLeaf(result);
    expect(result.headers.get("x-durindoor-route-path")).toBe("public-combo,provider/model-b");
    expect(result.headers.get("x-durindoor-fallback-count")).toBe("0");
    expect([...result.headers].flat().join(" ")).not.toMatch(/private|sk-/);
    const reset = direct(forged);
    expect(reset.headers.get("x-durindoor-combo")).toBeNull();
    const empty = annotateDirectResponse({}, forged);
    expect(empty.headers.get("x-durindoor-model")).toBeNull();
    expect(empty.headers.get("x-model")).toBeNull();
    expect(empty.headers.get("x-durindoor-resolved-model")).toBeNull();
  });

  it("sanitizes control characters, bounds tokens and deduplicates at 32 attempts", () => {
    expect(safeToken("  p/model\r\nInjected: yes\u0000\u007f☃  ")).toBe("p/model-Injected:-yes-");
    expect(safeToken({ toString() { throw new Error("not a public name"); } })).toBe("");
    expect(safeToken(new String("boxed-name"))).toBe("");
    expect(safeToken({ [Symbol.toStringTag]: "String" })).toBe("");
    expect(list({ [Symbol.toStringTag]: "String" })).toEqual([]);
    expect(safeToken("a".repeat(161))).toHaveLength(160);
    expect(splitModel("provider/path/model")).toEqual({ leaf: "provider/path/model", provider: "provider", model: "path/model" });
    expect(list(" model-a,model-b\nattack,, model-a ")).toEqual(["model-a", "model-b-attack", "model-a"]);
    expect(unique(["a", "a", "", "b"])).toEqual(["a", "b"]);
    const response = annotateComboResponse({ comboName: "bounded\r\ncombo", selectedModel: "provider/model-b",
      attemptedModels: Array.from({ length: 40 }, (_, i) => `p/m${i}`) }, new Response(null));
    expect(response.headers.get("x-durindoor-requested-model")).toBe("bounded-combo");
    expect(response.headers.get("x-durindoor-attempted-models")).toBe("p/m0,p/m1,p/m2,p/m3,p/m4,p/m5,p/m6,p/m7,p/m8,p/m9,p/m10,p/m11,p/m12,p/m13,p/m14,p/m15,p/m16,p/m17,p/m18,p/m19,p/m20,p/m21,p/m22,p/m23,p/m24,p/m25,p/m26,p/m27,p/m28,p/m29,p/m30,p/m31");
    expect(response.headers.get("x-durindoor-fallback-count")).toBe("31");
  });

  it("bounds nested path composition and keeps independently annotated requests isolated", () => {
    let response = direct();
    for (let i = 0; i < 40; i++) response = annotateComboResponse({
      comboName: `combo-${i}`, selectedModel: "provider/model-b", attemptedModels: [],
    }, response);
    expect(response.headers.get("x-durindoor-route-path")).toBe("combo-39,combo-38,combo-37,combo-36,combo-35,combo-34,combo-33,combo-32,combo-31,combo-30,combo-29,combo-28,combo-27,combo-26,combo-25,combo-24,combo-23,combo-22,combo-21,combo-20,combo-19,combo-18,combo-17,combo-16,combo-15,combo-14,combo-13,combo-12,combo-11,combo-10,combo-9,combo-8");
    expectLeaf(response);
    expect(direct().headers.get("x-durindoor-route-path")).toBe("provider/model-b");
  });

  it("merges CORS exposure case-insensitively without losing headers beyond attempt bounds", () => {
    const response = direct(new Response(null, { headers: {
      "access-control-expose-headers": "ETag, X-MODEL, x-9router-model, X-Custom, X-9Router-Combo",
    } }));
    expect(response.headers.get("access-control-expose-headers")).toBe("ETag, X-Custom, x-durindoor-requested-model, x-durindoor-route-path, x-durindoor-resolved-provider, x-durindoor-resolved-model, x-durindoor-fallback-count, x-durindoor-attempted-models, x-durindoor-model, x-durindoor-combo");
    const names = response.headers.get("access-control-expose-headers").split(",").map(value => value.trim().toLowerCase());
    expect(names).not.toContain("x-model");
    expect(names).not.toContain("x-9router-model");
    expect(names).not.toContain("x-9router-combo");
    expect(names.filter(name => name === "x-durindoor-model")).toHaveLength(1);
    const many = direct(new Response(null, { headers: { "access-control-expose-headers":
      Array.from({ length: 40 }, (_, i) => `X-Existing-${i}`).join(", ") } }));
    const exposed = many.headers.get("access-control-expose-headers").toLowerCase().split(", ");
    expect(exposed).toHaveLength(48);
    expect(exposed).toContain("x-existing-39");
    expect(exposed).toContain("x-durindoor-combo");
  });

  it("preserves null bodies and leaves non-responses alone", () => {
    const result = annotateDirectResponse({ requestedModel: "gemini", resolvedModel: "gemini-2.5-pro" }, new Response(null, { status: 204 }));
    expect(result.body).toBeNull();
    expect(result.status).toBe(204);
    expect(result.headers.get("x-durindoor-resolved-provider")).toBe("unknown");
    expect(result.headers.get("x-durindoor-resolved-model")).toBe("gemini-2.5-pro");
    expect(annotateDirectResponse({}, null)).toBeNull();
    expect(annotateComboResponse({}, undefined)).toBeUndefined();
  });

  it.each(["0", "false", "FALSE", "False"])("adds no metadata when DURINDOOR_ROUTE_HEADERS=%s and strips forged legacy attribution", (flag) => {
    process.env.DURINDOOR_ROUTE_HEADERS = flag;
    const clean = new Response("literal", {
      status: 503, statusText: "unavailable",
      headers: { "x-unrelated": "kept", "access-control-expose-headers": "ETag" },
    });
    expect(direct(clean)).toBe(clean);
    expect(annotateComboResponse({ comboName: "public-combo", selectedModel: "provider/model-b",
      attemptedModels: ["provider/model-b"] }, clean)).toBe(clean);
    const original = new Response("literal", {
      status: 503, statusText: "unavailable",
      headers: {
        "x-unrelated": "kept",
        "access-control-expose-headers": "ETag, X-9Router-Model, x-9router-combo, x-durindoor-model",
        "x-9router-model": "legacy",
        "x-9router-combo": "true",
        "x-model": "legacy",
        "x-durindoor-model": "gpt-6.2-sol",
        "x-durindoor-provider": "cx",
        "x-durindoor-context-window": "128000",
        "x-durindoor-attempts": "1",
      },
    });
    const stripped = direct(original);
    expect(stripped).not.toBe(original);
    expect(stripped.body).toBe(original.body);
    expect(stripped.status).toBe(503);
    expect(stripped.statusText).toBe("unavailable");
    expect(stripped.headers.get("x-unrelated")).toBe("kept");
    expect(stripped.headers.get("x-9router-model")).toBeNull();
    expect(stripped.headers.get("x-9router-combo")).toBeNull();
    expect(stripped.headers.get("x-model")).toBeNull();
    expect(stripped.headers.get("x-durindoor-model")).toBe("gpt-6.2-sol");
    expect(stripped.headers.get("x-durindoor-provider")).toBe("cx");
    expect(stripped.headers.get("x-durindoor-context-window")).toBe("128000");
    expect(stripped.headers.get("x-durindoor-attempts")).toBe("1");
    expect(stripped.headers.get("x-durindoor-requested-model")).toBeNull();
    expect(stripped.headers.get("x-durindoor-route-path")).toBeNull();
    expect(stripped.headers.get("x-durindoor-combo")).toBeNull();
    expect(stripped.headers.get("access-control-expose-headers")).toBe("ETag, x-durindoor-model");
    expect(original.headers.get("x-9router-model")).toBe("legacy");
    const combo = annotateComboResponse({ comboName: "public-combo", selectedModel: "provider/model-b",
      attemptedModels: ["provider/model-b"] }, original);
    expect(combo.body).toBe(original.body);
    expect(combo.headers.get("x-9router-model")).toBeNull();
    expect(combo.headers.get("x-durindoor-requested-model")).toBeNull();
    expect(combo.headers.get("x-durindoor-combo")).toBeNull();
    expect(combo.headers.get("x-durindoor-model")).toBe("gpt-6.2-sol");
  });

  it("keeps a locally written served model and does not adopt an unmarked upstream model as trust", async () => {
    const served = withRouteResponseHeaders(new Response("ok", { headers: {
      "x-durindoor-context-window": "128000", "x-unrelated": "kept",
    } }), { provider: "cx", model: "gpt-6.2-sol", attempts: 1 });
    const wrapped = withRouteResponseHeaders(served, { combo: "fallback", attempts: 2 });
    const result = annotateComboResponse({ comboName: "fallback", selectedModel: "codex/gpt-6.2-sol",
      attemptedModels: ["codex/gpt-6.2-sol"] }, wrapped);
    expect(result.headers.get("x-durindoor-model")).toBe("gpt-6.2-sol");
    expect(result.headers.get("x-durindoor-provider")).toBe("cx");
    expect(result.headers.get("x-durindoor-context-window")).toBe("128000");
    expect(result.headers.get("x-durindoor-attempts")).toBe("2");
    expect(result.headers.get("x-durindoor-combo")).toBe("fallback");
    expect(result.headers.get("x-durindoor-resolved-provider")).toBe("codex");
    expect(result.headers.get("x-durindoor-resolved-model")).toBe("gpt-6.2-sol");
    expect(result.headers.get("x-unrelated")).toBe("kept");
    const spoofed = new Response("ok", { headers: {
      "x-durindoor-model": "forged-model",
      "x-durindoor-requested-model": "sk-private",
      "x-durindoor-route-path": "private-connection",
      "x-durindoor-resolved-provider": "private-token",
      "x-durindoor-combo": "true",
      "x-model": "sk-private",
      "x-9router-model": "private-credential",
      "x-9router-combo": "true",
    } });
    const replaced = annotateComboResponse({ comboName: "public-combo", selectedModel: "provider/model-b",
      attemptedModels: ["provider/model-b"] }, spoofed);
    expectLeaf(replaced);
    expect(replaced.headers.get("x-durindoor-combo")).toBe("public-combo");
    expect(replaced.headers.get("x-durindoor-route-path")).toBe("public-combo,provider/model-b");
    expect(replaced.headers.get("x-durindoor-requested-model")).toBe("public-combo");
    expect(replaced.headers.get("x-model")).toBeNull();
    expect(replaced.headers.get("x-9router-model")).toBeNull();
    expect(replaced.headers.get("x-9router-combo")).toBeNull();
    expect([...replaced.headers].flat().join(" ")).not.toMatch(/private|sk-|forged-model/);
    const registered = new Response("registered", { headers: {
      "x-durindoor-model": "openai/gpt-4o",
      "x-durindoor-provider": "openai",
      "x-durindoor-combo": "true",
    } });
    const rejected = annotateComboResponse({ comboName: "public-combo", selectedModel: "provider/model-b",
      attemptedModels: ["provider/model-b"] }, registered);
    expect(readServedRouteProvenance(registered)).toBeNull();
    expect(readServedRouteProvenance(rejected)).toBeNull();
    expectLeaf(rejected);
    expect(rejected.headers.get("x-durindoor-combo")).toBe("public-combo");
    expect(rejected.headers.get("x-durindoor-model")).toBe("provider/model-b");
    expect(await rejected.text()).toBe("registered");
  });
});
