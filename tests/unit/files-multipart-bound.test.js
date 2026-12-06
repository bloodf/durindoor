import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("@/sse/services/resourceOwnership.js", () => ({ resolveResourceOwner: vi.fn() }));

// The core Files + Batches module keeps its real export shape.
//
// The app adapter (src/sse/services/localFilesBatches.js) binds its public
// exports from this module at import scope — the batch-size limit, the JSONL
// validator, the Anthropic request validator and the storage calls — and the
// app route imports that adapter. A three-export factory therefore severed
// that binding and broke collection of this whole file with
// `No "validateOpenAIJsonl" export is defined on the ... mock`, so none of
// the cases below ran.
//
// The partial mock below spreads the real module, so the validators and the
// limit stay the real implementations the app adapter re-exports, and it
// closes only the two storage seams this suite replaces with test doubles:
// `uploadFile` (the file write) and `listFiles` (the directory read). No file
// is written, no directory is scanned, no provider is contacted. The app
// adapter itself is not mocked, so it keeps binding the app data directory
// and forwarding the ownership context.
vi.mock("open-sse/services/localFilesBatches.js", async (importOriginal) => ({
  ...(await importOriginal()),
  uploadFile: vi.fn(async ({ purpose }) => ({ purpose })),
  listFiles: vi.fn(),
}));

import { POST } from "../../src/app/api/v1/files/route.js";
import { resolveResourceOwner } from "@/sse/services/resourceOwnership.js";
import { uploadFile } from "open-sse/services/localFilesBatches.js";

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

// The real limit reader takes MAX_BATCH_BYTES from the environment. The mock
// this file replaces defaulted that limit to 100 bytes; the suite pins the
// same value through the real reader, so the oversized fixtures below stay
// oversized and every case keeps its original meaning. Cases that need
// another bound override it themselves.
beforeEach(() => { vi.stubEnv("MAX_BATCH_BYTES", "100"); });

function formRequest(purpose, content) {
  const form = new FormData();
  form.append("file", new Blob([content]), "test.txt");
  form.append("purpose", purpose);
  return new Request("http://localhost/v1/files", { method: "POST", body: form });
}

describe("file upload admission", () => {
  it("authenticates before reading an oversized request", async () => {
    resolveResourceOwner.mockResolvedValue({ authorized: false });
    const request = new Request("http://localhost/v1/files", { method: "POST", headers: { "content-type": "multipart/form-data; boundary=x", "content-length": "2000000" }, body: "x" });
    expect((await POST(request)).status).toBe(401);
    expect(request.bodyUsed).toBe(false);
  });

  it("rejects declared and streamed oversized requests before multipart parsing", async () => {
    resolveResourceOwner.mockResolvedValue({ authorized: true });
    vi.stubEnv("MAX_BATCH_BYTES", "8");
    const headers = { "content-type": "multipart/form-data; boundary=x" };
    const declared = new Request("http://localhost/v1/files", { method: "POST", headers: { ...headers, "content-length": "1048585" }, body: "x" });
    expect((await POST(declared)).status).toBe(413);
    expect(declared.bodyUsed).toBe(false);
    const stream = new ReadableStream({ start(controller) { controller.enqueue(new Uint8Array(1048585)); controller.close(); } });
    const unknown = new Request("http://localhost/v1/files", { method: "POST", headers, body: stream, duplex: "half" });
    expect((await POST(unknown)).status).toBe(413);
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it("returns a malformed body response when the upload stream is interrupted", async () => {
    resolveResourceOwner.mockResolvedValue({ authorized: true });
    const stream = new ReadableStream({
      start(controller) {
        controller.enqueue(new TextEncoder().encode("--x\r\n"));
        controller.error(new Error("upload interrupted"));
      },
    });
    const request = new Request("http://localhost/v1/files", {
      method: "POST", headers: { "content-type": "multipart/form-data; boundary=x" }, body: stream, duplex: "half",
    });
    const response = await POST(request);
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ error: { message: "Invalid multipart body" } });
    expect(uploadFile).not.toHaveBeenCalled();
  });

  it("retains the batch file limit and accepts other purposes", async () => {
    resolveResourceOwner.mockResolvedValue({ authorized: true });
    vi.stubEnv("MAX_BATCH_BYTES", "8");
    expect((await POST(formRequest("batch", "123456789"))).status).toBe(400);
    expect((await POST(formRequest("assistants", "123456789"))).status).toBe(201);
    expect(uploadFile).toHaveBeenCalledWith(
      expect.objectContaining({ purpose: "assistants" }),
      expect.objectContaining({ authorized: true }),
    );
    expect((await POST(formRequest("batch", "12345678"))).status).toBe(201);
  });

  it("keeps the core export shape the app adapter binds", async () => {
    const core = await import("open-sse/services/localFilesBatches.js");
    const adapter = await import("../../src/sse/services/localFilesBatches.js");

    // The validators and the limit are the real implementations, not
    // permissive stubs that wave every input through.
    expect(vi.isMockFunction(core.validateOpenAIJsonl)).toBe(false);
    expect(vi.isMockFunction(core.validateAnthropicRequests)).toBe(false);
    expect(vi.isMockFunction(core.maxBatchBytes)).toBe(false);

    // Adapter identity: the app adapter re-exports the very same functions
    // the core module exposes, so the binding the route relies on survives.
    expect(adapter.validateOpenAIJsonl).toBe(core.validateOpenAIJsonl);
    expect(adapter.validateAnthropicRequests).toBe(core.validateAnthropicRequests);
    expect(adapter.maxBatchBytes).toBe(core.maxBatchBytes);

    // Only the two storage seams are closed, and the adapter seam itself is
    // not mocked: the real adapter still forwards to the closed core seam.
    expect(vi.isMockFunction(core.uploadFile)).toBe(true);
    expect(vi.isMockFunction(core.listFiles)).toBe(true);
    expect(vi.isMockFunction(adapter.uploadFile)).toBe(false);

    // Real validation, real size bound: a malformed JSONL row is reported
    // instead of accepted, and the env-driven limit still rejects an
    // oversized document.
    expect(core.validateOpenAIJsonl("{not json}").errors).toEqual([{ line: 1, error: "invalid JSON" }]);
    expect(core.validateOpenAIJsonl("{not json}").rows).toEqual([]);
    expect(core.validateAnthropicRequests([{ custom_id: "a" }]).errors).toEqual([
      { line: 1, custom_id: "a", error: "params required" },
    ]);
    const limit = core.maxBatchBytes();
    expect(limit).toBe(Number(process.env.MAX_BATCH_BYTES));
    expect(core.validateOpenAIJsonl("x".repeat(limit + 1)).errors).toEqual([
      { error: `batch exceeds MAX_BATCH_BYTES limit of ${limit} bytes` },
    ]);
  });

  it("forwards the ownership context and the app storage binding to the closed upload seam", async () => {
    resolveResourceOwner.mockResolvedValue({ authorized: true, ownerId: "local", allowAllOwners: false });
    expect((await POST(formRequest("assistants", "hello"))).status).toBe(201);
    expect(uploadFile).toHaveBeenCalledTimes(1);
    const [input, context] = uploadFile.mock.calls[0];
    expect(input).toMatchObject({ purpose: "assistants" });
    // The mandatory proxy context is forwarded, not dropped: the admission
    // decision and the ownership scope the core reads for every file.
    expect(context).toMatchObject({ authorized: true, ownerId: "local", allowAllOwners: false });
    // The app adapter's storage binding travels with that context.
    expect(typeof context.getDataDir).toBe("function");
  });
});
