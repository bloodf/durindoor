import { beforeEach, describe, expect, it } from "vitest";
import { createRouter } from "../../website/src/mock/router.js";
import { registerAll } from "../../website/src/mock/handlers/index.js";
import { resetDemoData, store } from "../../website/src/mock/store.js";
import { toResponse } from "../../website/src/mock/http.js";

let router;
async function call(method, path, body) {
  const url = new URL(path, "https://demo.invalid");
  const hit = router.match(method, url.pathname);
  expect(hit, `${method} ${url.pathname} must be registered`).not.toBeNull();
  const response = toResponse(await hit.route.handler({
    method, url, params: hit.params, query: Object.fromEntries(url.searchParams), body,
  }));
  return { status: response.status, body: await response.json() };
}

beforeEach(() => {
  resetDemoData();
  router = createRouter();
  registerAll(router, { store, external: () => {} });
});

describe("provider-models demo API", () => {
  it("loads explicit empty records for a provider", async () => {
    expect(await call("GET", "/api/provider-models?provider=openai")).toEqual({
      status: 200, body: { records: { openai: {} }, hiddenModelsByProvider: {},
        combosOnlyModelsByProvider: {}, explicitVisibleModelsByProvider: {}, providerCombosOnly: false },
    });
  });

  it("saves a global override and reads its bucket", async () => {
    expect(await call("PATCH", "/api/provider-models?provider=openai", {
      modelIds: ["gpt-demo"], visibilityMode: "hidden",
    })).toEqual({ status: 200, body: { success: true, appliedVisibilityMode: "hidden",
      records: { "gpt-demo": { visibilityMode: "hidden", isHidden: true } } } });
    expect(await call("GET", "/api/provider-models?provider=openai")).toEqual({
      status: 200, body: { records: { openai: { "gpt-demo": { visibilityMode: "hidden", isHidden: true } } },
        hiddenModelsByProvider: { openai: ["gpt-demo"] }, combosOnlyModelsByProvider: {},
        explicitVisibleModelsByProvider: {}, providerCombosOnly: false },
    });
  });

  it("inherits provider defaults without creating model rows, including node prefixes", async () => {
    await call("PATCH", "/api/settings", { combosOnlyProviders: ["cc", "demo-prefix"] });
    store.set("providers.nodes", [{ id: "demo-node", prefix: "demo-prefix" }]);
    for (const [provider, key] of [["cc", "claude"], ["demo-prefix", "demo-node"]]) {
      expect(await call("GET", `/api/provider-models?provider=${provider}`)).toEqual({ status: 200,
        body: { records: { [key]: {} }, hiddenModelsByProvider: {}, combosOnlyModelsByProvider: {},
          explicitVisibleModelsByProvider: {}, providerCombosOnly: true } });
    }
    expect((await call("GET", "/api/provider-models")).body).toEqual({ records: {},
      hiddenModelsByProvider: {}, combosOnlyModelsByProvider: {}, explicitVisibleModelsByProvider: {}, providerCombosOnly: false });
  });

  it("preserves global, scoped, legacy and unrelated data across scoped writes", async () => {
    store.set("providers.modelVisibility", { openai: {
      one: { visibilityMode: "hidden", isHidden: true, visibilityModalities: { image: "visible" },
        hiddenModalities: { chat: true, tts: true }, note: "keep" },
      two: { isHidden: false }, three: { hiddenModalities: { chat: true } }, four: {},
    }, claude: { other: { visibilityMode: "combos_only" } } });
    const disabled = structuredClone(store.get("providers.disabledModels"));
    const custom = structuredClone(store.get("providers.customModels"));
    const enabled = structuredClone(store.get("providers.enabledModels"));
    expect((await call("PATCH", "/api/provider-models?provider=openai", {
      modelIds: ["one"], visibilityMode: "combos_only", modality: "chat",
    })).body).toEqual({ success: true, appliedVisibilityMode: "combos_only", records: {
      one: { visibilityMode: "hidden", isHidden: true, visibilityModalities: { image: "visible", chat: "combos_only" },
        hiddenModalities: { tts: true }, note: "keep" },
      two: { isHidden: false }, three: { hiddenModalities: { chat: true } }, four: {},
    } });
    const chat = (await call("GET", "/api/provider-models")).body;
    expect(chat.hiddenModelsByProvider).toEqual({ openai: ["three"] });
    expect(chat.combosOnlyModelsByProvider).toEqual({ openai: ["one"], claude: ["other"] });
    expect(chat.explicitVisibleModelsByProvider).toEqual({ openai: ["two"] });
    const image = (await call("GET", "/api/provider-models?provider=openai&modality=image")).body;
    expect(image.hiddenModelsByProvider).toEqual({});
    expect(image.explicitVisibleModelsByProvider).toEqual({ openai: ["one", "two"] });
    await call("PATCH", "/api/provider-models?provider=openai&model=one", { isHidden: false });
    expect((await call("GET", "/api/provider-models?provider=openai")).body.records.openai.one).toEqual({
      visibilityMode: "visible", visibilityModalities: { image: "visible", chat: "combos_only" },
      hiddenModalities: { tts: true }, note: "keep",
    });
    expect(store.get("providers.disabledModels")).toEqual(disabled);
    expect(store.get("providers.customModels")).toEqual(custom);
    expect(store.get("providers.enabledModels")).toEqual(enabled);
  });

  it("canonicalizes aliases and nodes, trims and deduplicates models without stripping vendor slashes", async () => {
    store.set("providers.nodes", [{ id: "demo-node", prefix: "demo-prefix" }]);
    expect((await call("PATCH", "/api/provider-models?provider=%20cc%20&modelId=gpt-demo", {
      modelIds: [" gpt-demo ", "cc/gpt-demo", "claude/gpt-demo", "vendor/model"],
      visibilityMode: "visible", isHidden: true,
    })).body).toEqual({ success: true, appliedVisibilityMode: "visible", records: {
      "gpt-demo": { visibilityMode: "visible" }, "vendor/model": { visibilityMode: "visible" },
    } });
    expect((await call("PATCH", "/api/provider-models?provider=demo-prefix&model=demo-node/model", {
      visibilityMode: "hidden", modality: "embedding",
    })).body).toEqual({ success: true, appliedVisibilityMode: "hidden", records: {
      model: { visibilityModalities: { embedding: "hidden" }, hiddenModalities: { embedding: true } },
    } });
    await call("PATCH", "/api/provider-models?provider=demo-node&modelId=model", {
      visibilityMode: "visible", modality: "embedding",
    });
    expect((await call("GET", "/api/provider-models?provider=demo-prefix&modality=embedding")).body).toEqual({
      records: { "demo-node": { model: { visibilityModalities: { embedding: "visible" } } } },
      hiddenModelsByProvider: {}, combosOnlyModelsByProvider: {},
      explicitVisibleModelsByProvider: { "demo-node": ["model"] }, providerCombosOnly: false,
    });
    expect(Object.keys((await call("GET", "/api/provider-models")).body.records)).toEqual(["claude", "demo-node"]);
  });

  it.each([
    [undefined, "provider=openai", "Invalid body"],
    [null, "provider=openai", "Invalid body"],
    [[], "provider=openai", "Invalid body"],
    [42, "provider=openai", "Invalid body"],
    ["broken JSON", "provider=openai", "Invalid body"],
    [{ modelIds: ["one"], visibilityMode: "hidden" }, "", "provider and modelIds required"],
    [{ modelIds: ["one"], visibilityMode: "hidden" }, "provider=%20", "provider and modelIds required"],
    [{ modelIds: [] }, "provider=openai", "provider and modelIds required"],
    [{ modelIds: "one" }, "provider=openai", "provider and modelIds required"],
    [{ modelIds: [" ", "one"] }, "provider=openai", "provider and modelIds required"],
    [{ modelIds: [3] }, "provider=openai", "provider and modelIds required"],
    [{ modelIds: ["one"], isHidden: "true" }, "provider=openai", "visibilityMode must be one of visible, combos_only, hidden"],
    [{ modelIds: ["one"], visibilityMode: "invalid", isHidden: true }, "provider=openai", "visibilityMode must be one of visible, combos_only, hidden"],
    [{ modelIds: ["one"], visibilityMode: null, isHidden: true }, "provider=openai", "visibilityMode must be one of visible, combos_only, hidden"],
    ...[null, false, "", " "].map((modality) => [{ modelIds: ["one"], visibilityMode: "hidden", modality }, "provider=openai", "Invalid modality"]),
  ])("rejects invalid PATCH %j with query %s", async (body, query, error) => {
    const before = (await call("GET", "/api/provider-models")).body;
    expect(await call("PATCH", `/api/provider-models?${query}`, body)).toEqual({ status: 400, body: { error } });
    expect((await call("GET", "/api/provider-models")).body).toEqual(before);
  });

  it("rejects an empty GET provider", async () => {
    expect(await call("GET", "/api/provider-models?provider=%20")).toEqual({ status: 400, body: { error: "provider required" } });
  });

  it.each(["chat", "image", "tts", "stt", "embedding", "video"])("reads a scoped %s override without adding a global row", async (modality) => {
    expect(await call("PATCH", "/api/provider-models?provider=openai&modelId=scoped", {
      visibilityMode: "combos_only", modality,
    })).toEqual({ status: 200, body: { success: true, appliedVisibilityMode: "combos_only",
      records: { scoped: { visibilityModalities: { [modality]: "combos_only" } } } } });
    expect((await call("GET", `/api/provider-models?provider=openai&modality=${modality}`)).body).toEqual({
      records: { openai: { scoped: { visibilityModalities: { [modality]: "combos_only" } } } },
      hiddenModelsByProvider: {}, combosOnlyModelsByProvider: { openai: ["scoped"] },
      explicitVisibleModelsByProvider: {}, providerCombosOnly: false,
    });
    expect((await call("GET", "/api/provider-models?provider=openai&modality=other")).body.combosOnlyModelsByProvider).toEqual({});
  });
});
