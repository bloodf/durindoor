import { DefaultExecutor } from "./default.js";
import { INFERBASE_AUTO_MODEL } from "../providers/registry/inferbase.js";
import { errorResponse } from "../utils/error.js";

export class InferbaseExecutor extends DefaultExecutor {
  constructor() {
    super("inferbase");
  }

  transformRequest(model, body, stream, credentials, requestContext = null, targetUrl = null) {
    const transformed = super.transformRequest(model, body, stream, credentials, requestContext, targetUrl);
    return { ...transformed, model };
  }

  async execute(input) {
    // Only Auto is a supported account routing choice; reject before credentialed dispatch.
    if (input.model !== INFERBASE_AUTO_MODEL) {
      return { response: errorResponse(400, "Inferbase supports only the auto routing model.") };
    }
    const result = await super.execute(input);
    if (result.response.status !== 402) return result;
    // Never expose provider billing internals in the client-facing refusal.
    void result.response.body?.cancel().catch(() => {});
    return {
      ...result,
      response: errorResponse(402, "Inferbase refused the request because a plan or spending limit was reached, or credit is insufficient."),
    };
  }
}
