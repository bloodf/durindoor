import { describe, expect, it, vi } from "vitest";
import { CopilotM365WebExecutor } from "../../open-sse/executors/copilot-m365-web.js";
import { WebSessionExecutor } from "../../open-sse/executors/webSessionBase.js";

const png = `data:image/png;base64,${Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 73, 72, 68, 82]).toString("base64")}`;

describe("recovered M365 session transport", () => {
  it("uses the shared execute and routes image setup and socket turns through their respective transports", async () => {
    const executor = new CopilotM365WebExecutor();
    expect(executor).toBeInstanceOf(WebSessionExecutor);
    expect(Object.hasOwn(CopilotM365WebExecutor.prototype, "execute")).toBe(false);
    const send = vi.fn(async () => Response.json({ docId: "fixture-doc" }));
    const sendBillable = vi.fn(async (_url, _init, options) => {
      expect(options.transport).toBeTypeOf("function");
      return { done: Promise.resolve() };
    });
    const result = await executor.runSession({
      body: { messages: [{ role: "user", content: [{ type: "text", text: "describe" }, { type: "image_url", image_url: { url: png } }] }] },
      credentials: { apiKey: "access_token=synthetic; chathubPath=user@tenant" },
      stream: false,
    }, { send, sendBillable });
    expect(result.response.status).toBe(200);
    expect(send).toHaveBeenCalledOnce();
    expect(send.mock.calls[0][0]).toContain("/m365Copilot/UploadFile");
    expect(sendBillable).toHaveBeenCalledOnce();
    expect(sendBillable.mock.calls[0][0]).toContain("/m365Copilot/Chathub");
    expect(sendBillable.mock.calls[0][0]).not.toContain("synthetic");
  });
});
