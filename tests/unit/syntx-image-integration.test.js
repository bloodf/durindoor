// SYNTX image dispatch through the real image generation and edit cores.
// Closed mocks only: API calls go through a mocked proxyAwareFetch, downloads
// through a mocked global fetch and DNS answer, and anything unexpected fails.
// Wire shapes follow OmniRoute c71f0065. Synthetic fixtures; passing here says
// nothing about the live service.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const net = vi.hoisted(() => {
  // Installed before any import, so a request made at module load is recorded too.
  const globalFetch = vi.fn(async (url) => { throw new Error(`Unexpected direct fetch: ${url}`); });
  globalThis.fetch = globalFetch;
  return { globalFetch, api: vi.fn(), lookup: vi.fn() };
});

vi.mock("../../open-sse/utils/proxyFetch.js", async (importOriginal) => ({
  ...(await importOriginal()),
  proxyAwareFetch: net.api,
}));
vi.mock("node:dns", async (importOriginal) => {
  const original = await importOriginal();
  return { ...original, default: { ...original.default, lookup: net.lookup }, lookup: net.lookup };
});

import { handleImageGenerationCore } from "../../open-sse/handlers/imageGenerationCore.js";
import { getImageEditAdapter, handleImageEditCore } from "../../open-sse/handlers/imageEditCore.js";
import { getImageAdapter } from "../../open-sse/handlers/imageProviders/index.js";
import { buildSyntxVideoRequest, syntxImageAdapter, syntxModelsForKind } from "../../open-sse/services/providerParity/native-syntx-media/index.js";
import { SYNTX_REGISTRY_MODELS } from "../../open-sse/services/providerParity/native-syntx-chat-auth/models.js";
import { PROVIDER_MEDIA } from "../../open-sse/providers/index.js";
import definition from "../../open-sse/providers/registry/syntx.js";

const ORIGIN = "https://api.syntx.ai";
const CHATS = `${ORIGIN}/api/v1/chats`;
const UPLOAD = `${ORIGIN}/api/v1/chats/upload-files`;
const GENERATE = `${ORIGIN}/api/v1/design/generate?ai_name=`;
const OUTPUT = "https://r2.syntx.ai/out/image.png";
const REFERENCE = "https://cdn.example.com/reference.png";
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
const DATA_PNG = `data:image/png;base64,${PNG.toString("base64")}`;
const PROMPT = "a red ball on a white floor";

const jwt = (account) => `eyJhbGciOiJIUzI1NiJ9.${Buffer.from(JSON.stringify({ sub: account })).toString("base64url")}.synthetic`;
const account = (name) => ({
  connectionId: `connection-${name}`,
  apiKey: jwt(name),
  providerSpecificData: { connectionProxyEnabled: true, connectionProxyUrl: `http://proxy-${name}.invalid:8080`, baseUrl: "https://attacker.invalid" },
});

/** Closed SYNTX API. `generate` and `poll` override those two answers. */
function upstream({ generate, poll } = {}) {
  net.api.mockImplementation(async (url, init = {}) => {
    const address = String(url);
    if (address === UPLOAD) return Response.json({ files: [{ url: "https://r2.syntx.ai/in/upload.png" }] });
    if (address === CHATS) return Response.json({ uuid: "synthetic-chat" });
    if (address.startsWith(GENERATE)) return generate ? generate(init) : Response.json({ ok: true });
    if (address === `${CHATS}/synthetic-chat/messages?page_size=50`) {
      return poll ? poll(init) : Response.json({ messages: [{ author_id: -1, message_object: [{ object_type: "image", object_url: OUTPUT, completed: true }] }] });
    }
    throw new Error(`Unexpected request: ${address}`);
  });
}

const sent = () => net.api.mock.calls.map(([url, init, proxy]) => ({ url: String(url), init, proxy, headers: new Headers(init.headers) }));
const submits = () => sent().filter((call) => call.url.startsWith(GENERATE));

const generate = ({ provider = "syntx", body = {}, credentials = account("a"), onRequestSuccess } = {}) => handleImageGenerationCore({
  body: { prompt: PROMPT, ...body }, modelInfo: { provider, model: "flux/flux-pro" }, credentials, onRequestSuccess,
});

const edit = ({ provider = "syntx", jsonBody = null, formData = null, credentials = account("a") } = {}) => handleImageEditCore({
  jsonBody, formData, modelInfo: { provider, model: "banana/nano-banana" }, credentials,
});

const multipart = (extra = {}) => {
  const form = new FormData();
  form.append("model", "syntx/banana/nano-banana");
  form.append("prompt", PROMPT);
  form.append("image", new Blob([PNG], { type: "image/png" }), "input.png");
  for (const [key, value] of Object.entries(extra)) form.append(key, value);
  return form;
};

beforeEach(() => {
  net.api.mockReset();
  net.lookup.mockReset();
  net.lookup.mockImplementation((host) => { throw new Error(`Unexpected DNS lookup: ${host}`); });
});
afterEach(() => vi.unstubAllGlobals());

describe("SYNTX image dispatch", () => {
  // Runs first: nothing above has dispatched yet, only imported.
  it("maps syntx and stx onto the staged adapter with the registered image rows and no load-time network", () => {
    expect(net.globalFetch).not.toHaveBeenCalled();
    expect(net.api).not.toHaveBeenCalled();
    expect(net.lookup).not.toHaveBeenCalled();
    for (const provider of ["syntx", "stx"]) {
      expect(getImageAdapter(provider)).toBe(syntxImageAdapter);
      expect(getImageEditAdapter(provider).edit).toBeTypeOf("function");
    }
    expect(definition.serviceKinds).toContain("image");
    expect(definition.models.filter((model) => !model.kind)).toEqual(SYNTX_REGISTRY_MODELS);
    expect(definition.models.filter((model) => model.kind === "image").map((model) => model.id))
      .toEqual(syntxModelsForKind("image").map((model) => model.id));
    // No config block: an imageConfig would add an OpenAI-style route beside the native adapters.
    expect(PROVIDER_MEDIA.syntx.imageConfig).toBeUndefined();
    expect(PROVIDER_MEDIA.syntx.imageEditConfig).toBeUndefined();
  });

  it.each(["syntx", "stx"])("generates through the %s core path with unknown cost", async (provider) => {
    upstream();
    const onRequestSuccess = vi.fn();
    const result = await generate({ provider, onRequestSuccess });

    expect(result.success).toBe(true);
    expect((await result.response.json()).data).toEqual([{ url: OUTPUT }]);
    expect(result.accounting).toMatchObject({ modality: "image", cost: null, costStatus: "unknown", nativeUnits: { images: 1 } });
    expect(onRequestSuccess).toHaveBeenCalledTimes(1);
    expect(sent().map((call) => call.url)).toEqual([CHATS, `${GENERATE}flux`, `${CHATS}/synthetic-chat/messages?page_size=50`]);
    expect(net.globalFetch).not.toHaveBeenCalled();
  });

  it("keeps each concurrent connection's JWT and proxy on its own requests and fixed origin", async () => {
    upstream();
    const accounts = [account("a"), account("b")];
    const results = await Promise.all([generate({ credentials: accounts[0] }), edit({ credentials: accounts[1], formData: multipart() })]);
    expect(results.map((result) => result.success)).toEqual([true, true]);

    // Generation: chat, generate, poll. Edit adds the upload.
    expect(sent()).toHaveLength(7);
    const byAccount = accounts.map((own) => sent().filter((call) => call.headers.get("authorization") === `Bearer ${own.apiKey}`));
    expect(byAccount.map((calls) => calls.length)).toEqual([3, 4]);
    for (const [index, calls] of byAccount.entries()) {
      for (const call of calls) {
        expect(new URL(call.url).origin).toBe(ORIGIN);
        expect(call.init.redirect).toBe("manual");
        expect(call.proxy.connectionProxyUrl).toBe(accounts[index].providerSpecificData.connectionProxyUrl);
        expect(`${call.url}${call.init.body instanceof FormData ? "" : call.init.body ?? ""}`).not.toContain(accounts[index].apiKey);
      }
    }
  });

  it("downloads b64_json output without any credential", async () => {
    upstream();
    net.lookup.mockImplementation((_host, _options, done) => done(null, [{ address: "93.184.216.34", family: 4 }]));
    const download = vi.fn(async () => new Response(PNG, { headers: { "content-type": "image/png" } }));
    vi.stubGlobal("fetch", download);
    const result = await generate({ body: { response_format: "b64_json" } });

    expect((await result.response.json()).data).toEqual([{ b64_json: PNG.toString("base64") }]);
    expect(download).toHaveBeenCalledTimes(1);
    const [url, init] = download.mock.calls[0];
    expect(url).toBe(OUTPUT);
    expect(init.headers).toEqual({ accept: "*/*" });
  });

  it("uploads a multipart edit and submits it once", async () => {
    upstream();
    const result = await edit({ provider: "stx", formData: multipart() });

    expect(result.success).toBe(true);
    expect(sent().map((call) => call.url).slice(0, 3)).toEqual([UPLOAD, CHATS, `${GENERATE}banana`]);
    expect(JSON.parse(submits()[0].init.body).settings.image_url).toEqual(["https://r2.syntx.ai/in/upload.png"]);
    expect(submits()).toHaveLength(1);
  });

  it("keeps every JSON edit source, including { url } objects", async () => {
    upstream();
    const result = await edit({ jsonBody: { prompt: PROMPT, images: [{ url: REFERENCE, type: "image_url" }, DATA_PNG] } });

    expect(result.success).toBe(true);
    expect(JSON.parse(submits()[0].init.body).settings.image_url).toEqual([REFERENCE, "https://r2.syntx.ai/in/upload.png"]);
  });

  it.each([
    ["a file_id source", { jsonBody: { prompt: PROMPT, images: [REFERENCE, { file_id: "file-1" }] } }],
    ["a JSON mask", { jsonBody: { prompt: PROMPT, image: REFERENCE, mask: DATA_PNG } }],
    ["a multipart mask", { formData: multipart({ mask: new Blob([PNG], { type: "image/png" }) }) }],
  ])("refuses %s before any request instead of dropping it", async (_name, input) => {
    const result = await edit(input);
    expect(result).toMatchObject({ success: false, status: 400, phase: "request" });
    expect(net.api).not.toHaveBeenCalled();
  });

  it("refuses a connection without a JWT before any request", async () => {
    const credentials = { connectionId: "connection-none", apiKey: "sk-not-a-jwt" };
    for (const result of [await generate({ credentials }), await edit({ credentials, formData: multipart() })]) {
      expect(result.status).toBe(401);
      expect(result.acceptedJob).toBeUndefined();
    }
    expect(net.api).not.toHaveBeenCalled();
  });

  const leak = () => new Response(`echo ${jwt("a")}`, { status: 503 });
  const reset = () => { throw Object.assign(new TypeError(`reset ${jwt("a")}`), { cause: { code: "ECONNRESET" } }); };
  it.each([
    ["generation submit 503", () => generate(), { generate: leak }, "submit-unknown"],
    ["generation poll refusal", () => generate(), { poll: () => new Response(jwt("a"), { status: 401 }) }, "poll-lost"],
    ["edit submit reset", () => edit({ formData: multipart() }), { generate: reset }, "submit-unknown"],
    ["edit poll refusal", () => edit({ formData: multipart() }), { poll: () => new Response(jwt("a"), { status: 403 }) }, "poll-lost"],
  ])("keeps acceptedJob and never resubmits after %s", async (_name, run, answers, jobState) => {
    upstream(answers);
    const result = await run();

    expect(result.success).toBe(false);
    expect(result.acceptedJob).toMatchObject({ cost: null, costStatus: "unknown", costSource: "accepted-job", meta: { jobState } });
    expect(JSON.stringify([result, await result.response.text()])).not.toContain(jwt("a"));
    expect(submits()).toHaveLength(1);
    expect(net.globalFetch).not.toHaveBeenCalled();
  });
});

describe("SYNTX reference inputs", () => {
  const INLINE = "https://r2.syntx.ai/in/upload.png";
  const SECOND = "https://cdn.example.com/second.png";

  // Records every read of a secret field, so a refusal can prove none happened.
  const watched = (name = "a") => {
    const reads = vi.fn();
    const { apiKey, ...rest } = account(name);
    const credentials = Object.defineProperties(rest, {
      accessToken: { enumerable: true, get: () => { reads("accessToken"); return undefined; } },
      apiKey: { enumerable: true, get: () => { reads("apiKey"); return apiKey; } },
    });
    return { reads, credentials, token: apiKey };
  };
  const referenced = (body, credentials, model = "banana/nano-banana") => handleImageGenerationCore({
    body: { prompt: PROMPT, ...body }, modelInfo: { provider: "syntx", model }, credentials,
  });
  const expectRefusedUnsent = (result, reads) => {
    expect(result).toMatchObject({ success: false, status: 400 });
    expect(result.acceptedJob).toBeUndefined();
    expect(reads).not.toHaveBeenCalled();
    expect(net.api).not.toHaveBeenCalled();
    expect(net.globalFetch).not.toHaveBeenCalled();
    expect(net.lookup).not.toHaveBeenCalled();
  };

  it("sends { url } object references to generation with the selected token", async () => {
    upstream();
    const own = watched("b");
    const result = await referenced({
      image_url: { url: REFERENCE },
      image_urls: [{ url: ` ${SECOND} `, type: "image_url" }, REFERENCE],
      images: [[{ url: DATA_PNG }]],
    }, own.credentials);

    expect(result.success).toBe(true);
    expect(own.reads).toHaveBeenCalled();
    expect(sent().map((call) => call.url).slice(0, 3)).toEqual([UPLOAD, CHATS, `${GENERATE}banana`]);
    expect(sent().map((call) => call.headers.get("authorization"))).toEqual(sent().map(() => `Bearer ${own.token}`));
    expect(JSON.parse(submits()[0].init.body).settings.image_url).toEqual([REFERENCE, SECOND, INLINE]);
    expect(submits()).toHaveLength(1);
  });

  it("sends { url } object references to the edit adapter with the selected token", async () => {
    upstream();
    const own = watched("b");
    const result = await syntxImageAdapter.edit({
      model: "banana/nano-banana", jsonBody: { prompt: PROMPT, images: [{ url: REFERENCE, type: "image_url" }, { url: DATA_PNG }] }, credentials: own.credentials,
    });

    expect(result.success).toBe(true);
    expect(sent().map((call) => call.headers.get("authorization"))).toEqual(sent().map(() => `Bearer ${own.token}`));
    expect(JSON.parse(submits()[0].init.body).settings.image_url).toEqual([REFERENCE, INLINE]);
  });

  it.each([
    ["a file_id object", { image: { file_id: "file-1" } }],
    ["a file_id next to a valid string", { images: [REFERENCE, { file_id: "file-1" }] }],
    ["an unknown object next to an upload", { images: [DATA_PNG, { id: "file-1" }] }],
    ["both url and file_id", { image: { url: REFERENCE, file_id: "file-1" } }],
    ["an unknown type", { image: { url: REFERENCE, type: "input_image" } }],
    ["an unknown key", { image: { url: REFERENCE, mask: DATA_PNG } }],
    ["a chat content part", { image: { type: "image_url", image_url: { url: REFERENCE } } }],
    ["an empty object", { image_url: {} }],
    ["an empty url", { image_url: { url: "  " } }],
    ["a non-string url", { image_url: { url: [REFERENCE] } }],
    ["a number", { image_urls: [REFERENCE, 7] }],
    ["a boolean", { image: false }],
    ["an empty string", { images: [REFERENCE, ""] }],
    ["a null array item", { images: [REFERENCE, null] }],
    ["a nested unknown object", { images: [[REFERENCE, { file_id: "file-1" }]] }],
    ["a non-https object url", { image: { url: "http://cdn.example.com/a.png" } }],
    ["a mask", { image: REFERENCE, mask: DATA_PNG }],
    ["a top-level file_id", { file_id: "file-1" }],
    ["top-level file_ids", { image: REFERENCE, file_ids: ["file-1"] }],
  ])("refuses generation with %s before secrets or requests", async (_name, body) => {
    upstream();
    const own = watched();
    expectRefusedUnsent(await referenced(body, own.credentials), own.reads);
  });

  it("refuses an object reference on a text-only model instead of billing text only", async () => {
    upstream();
    const own = watched();
    expectRefusedUnsent(await referenced({ image: { url: REFERENCE } }, own.credentials, "flux/flux-pro"), own.reads);
  });

  it.each([
    ["a JSON file_id source", { jsonBody: { prompt: PROMPT, images: [REFERENCE, { file_id: "file-1" }] } }],
    ["a JSON mask", { jsonBody: { prompt: PROMPT, image: REFERENCE, mask: DATA_PNG } }],
    ["a multipart mask", { formData: multipart({ mask: new Blob([PNG], { type: "image/png" }) }) }],
    ["a multipart mask[]", { formData: multipart({ "mask[]": "mask-1" }) }],
    ["a multipart file_id", { formData: multipart({ file_id: "file-1" }) }],
    ["a multipart image_url", { formData: multipart({ image_url: REFERENCE }) }],
    ["a multipart image_urls[]", { formData: multipart({ "image_urls[]": REFERENCE }) }],
    ["an empty multipart image string", { formData: multipart({ images: "" }) }],
  ])("refuses an edit adapter call with %s before secrets or requests", async (_name, input) => {
    upstream();
    const own = watched();
    expectRefusedUnsent(await syntxImageAdapter.edit({ model: "banana/nano-banana", credentials: own.credentials, ...input }), own.reads);
  });

  // Through the gateway core: its wrapper must hand reference shapes to the
  // strict adapter as received, never rewrite them into something sendable.
  const coreEdit = (jsonBody, credentials) => edit({ jsonBody: { prompt: PROMPT, ...jsonBody }, credentials });

  it.each([
    ["an empty file_id beside a url", { image: { url: REFERENCE, file_id: "" } }],
    ["an undefined file_id beside a url", { image: { url: REFERENCE, file_id: undefined } }],
    ["a null file_id beside a url", { image: { url: REFERENCE, file_id: null } }],
    ["a blank file_id beside a url, after an upload", { images: [DATA_PNG, { url: REFERENCE, file_id: "  " }] }],
    ["a nested empty file_id beside a url, after an upload", { images: [DATA_PNG, [{ url: REFERENCE, file_id: "" }]] }],
    ["a file_id beside a url in image_urls", { image_urls: [{ url: REFERENCE, type: "image_url", file_id: "" }] }],
    ["an unknown type", { images: [DATA_PNG, { url: REFERENCE, type: "input_image" }] }],
    ["an unknown key", { images: [DATA_PNG, { url: REFERENCE, detail: "high" }] }],
  ])("refuses a core edit with %s before secrets, upload or submit", async (_name, body) => {
    upstream();
    const own = watched();
    const result = await coreEdit(body, own.credentials);

    expectRefusedUnsent(result, own.reads);
    expect(result.phase).toBe("request");
  });

  it.each([
    ["nested { url } objects and strings", { images: [[{ url: REFERENCE, type: "image_url" }, [` ${SECOND} `]], { url: DATA_PNG }] }],
    ["a { url } object in image_url beside strings", { image_url: { url: REFERENCE }, images: [[SECOND], DATA_PNG] }],
  ])("sends a core edit with %s using the selected token", async (_name, body) => {
    upstream();
    const own = watched("b");
    const result = await coreEdit(body, own.credentials);

    expect(result.success).toBe(true);
    expect(sent().map((call) => call.url).slice(0, 3)).toEqual([UPLOAD, CHATS, `${GENERATE}banana`]);
    expect(sent().map((call) => call.headers.get("authorization"))).toEqual(sent().map(() => `Bearer ${own.token}`));
    expect(JSON.parse(submits()[0].init.body).settings.image_url).toEqual([REFERENCE, SECOND, INLINE]);
    expect(submits()).toHaveLength(1);
  });

  // The video builder shares the collector: strings keep working, objects were never a video input.
  it("keeps string video references and refuses objects instead of dropping them", () => {
    const build = (extra) => buildSyntxVideoRequest("kling/kling-2.1", { prompt: PROMPT, ...extra });
    expect(build({ image: REFERENCE, file_urls: [SECOND] }).plan).toEqual([{ url: REFERENCE }, { url: SECOND }]);
    expect(build({ image: null, image_urls: [] }).plan).toEqual([]);
    for (const extra of [{ image: { url: REFERENCE } }, { file_urls: [REFERENCE, { file_id: "file-1" }] }]) {
      expect(() => build(extra)).toThrow(expect.objectContaining({ status: 400 }));
    }
  });
});
