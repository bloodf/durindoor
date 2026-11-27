import { errorResponse } from "open-sse/utils/error.js";
import { LOCAL_REQUEST_ERROR } from "open-sse/services/combo.js";
import { createModelVisibilityLookup, getRequestVisibilitySnapshot } from "../../services/hiddenModelLookup.js";
import { isProviderModelDisabled } from "../../services/disabledModelGate.js";

/** Run after API-key authorization, before credentials. Local 404s may fall back
 * without penalizing provider health. Only server routing supplies the context. */
export async function hiddenModelGate(ctx) {
  const { provider, model } = ctx;
  if (await isProviderModelDisabled(provider, model)) {
    return errorResponse(403, `Model '${provider}/${model}' is disabled. Enable it in the dashboard to use it.`);
  }
  const snapshot = await (ctx.visibilitySnapshot || getRequestVisibilitySnapshot(ctx.request, ctx.settings));
  const lookup = createModelVisibilityLookup(snapshot);
  const blocked = ctx.visibilityContext === "stored" ? lookup.isHiddenInCombo(provider, model)
    : lookup.isBlockedFromDirectUse(provider, model);
  if (!blocked) return null;
  const response = errorResponse(404, "Model not found", { code: "model_not_found", type: "invalid_request_error" });
  response[LOCAL_REQUEST_ERROR] = true;
  return response;
}
