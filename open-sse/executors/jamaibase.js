import { DefaultExecutor } from "./default.js";
import { buildJamaiBaseProjectHeaders } from "../providers/registry/jamaibase.js";

export class JamaiBaseExecutor extends DefaultExecutor {
  constructor() { super("jamaibase"); }
  buildHeaders(credentials, stream = true) {
    return { ...super.buildHeaders(credentials, stream), ...buildJamaiBaseProjectHeaders(credentials.providerSpecificData?.projectId) };
  }
  transformRequest(model, body, stream, credentials, requestContext = null, targetUrl = null) {
    const request = { ...super.transformRequest(model, body, stream, credentials, requestContext, targetUrl), model, stream };
    delete request.response_format;
    return request;
  }
  async execute(input) {
    const result = await super.execute(input);
    if (result.response.status < 400) return result;
    // Error envelopes can echo request headers. Keep status and backoff, never credentials.
    const retryAfter = result.response.headers.get("retry-after");
    void result.response.body?.cancel().catch(() => {});
    return { ...result, response: Response.json({ error: { message: `JamAI Base request failed (HTTP ${result.response.status}).` } }, { status: result.response.status, headers: retryAfter ? { "Retry-After": retryAfter } : {} }) };
  }
}
