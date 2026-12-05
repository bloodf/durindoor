// App binding for the core combo runtime (#2255/#2314).
//
// Callback boundary: open-sse core never imports the app database or the UI
// provider table. This wrapper is the single app-side place that binds
//   - `getComboByName` from the app DB into `getComboRoutingPolicy`, and
//   - the app's synchronous `resolveProviderId` into `handleComboChat`.
// Both are passed as per-call arguments only. Nothing is registered globally,
// stored in credentials, or written to a serialized payload. App combo callers
// import from here; the remaining core combo API is re-exported unchanged for
// compatibility.
import { getComboByName } from "@/lib/localDb";
import { resolveProviderId } from "@/shared/constants/providers.js";
import { handleComboChat as coreHandleComboChat } from "open-sse/services/combo.js";
import { getComboRoutingPolicy as coreGetComboRoutingPolicy } from "open-sse/services/comboRoutingPolicy.js";

export { mergeComboRouting } from "open-sse/services/comboRoutingPolicy.js";
export * from "open-sse/services/combo.js";

/** Resolve a combo's persisted routing policy through the app DB. */
export function getComboRoutingPolicy(name) {
  return coreGetComboRoutingPolicy(name, { getComboByName });
}

/** Run a combo with the app's provider alias table bound in. */
export function handleComboChat(options) {
  return coreHandleComboChat({ ...options, resolveProviderId });
}
