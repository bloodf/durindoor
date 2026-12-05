// Adobe Firefly consumer web UI: registered experimental video adapter.
// See docs/providers/adobe-firefly-web.md.
//
// The adapter runs the guarded browser flow in services/fireflyWebUi through
// the `.generate({ model, body, credentials, signal, log })` contract and
// returns `{ success, response, accounting }` or an error result that keeps
// `acceptedJob` when the submit may have been taken. It has no useExecutor
// path, which would drop that accepted job.
//
// Output is this gateway's own local synchronous b64_json body,
// `{ created, data: [{ b64_json, mime_type, output_format }] }`, built from
// the verified downloaded MP4 or WebM file (mime_type and output_format name
// the verified container). It is not an Adobe API response. An omitted
// response_format means b64_json; any other format is refused before launch.
import { runFireflyWebUiGeneration } from "../../services/fireflyWebUi/flow.js";
import { RESPONSE_FORMAT } from "../../services/fireflyWebUi/config.js";

// Profile storage boundary: this core module never imports the app data
// directory. `deps.dataDir` is an absolute path or an (async) callback the
// flow calls only after the config and request validate, right before it
// resolves the browser profile. The app supplies a lazy DATA_DIR callback
// through src/sse/services/fireflyWebAdapters.js; without one, profile
// resolution fails closed (500) before any browser launch.

/** @param {object} [deps] - launcher, dataDir, journal, tmpRoot; see runFireflyWebUiGeneration */
export function createAdobeFireflyWebVideoAdapter(deps = {}) {
  return {
    async: true,
    defaultResponseFormat: RESPONSE_FORMAT,
    responseFormats: [RESPONSE_FORMAT],
    generate: ({ model, body, credentials, signal, log }) => runFireflyWebUiGeneration({
      kind: "video", model, body, credentials, signal, log, deps,
    }),
  };
}

export default createAdobeFireflyWebVideoAdapter();
// There is no /v1/videos job or cancel route for this provider: the flow is
// synchronous, Adobe's UI documents no job id or cancellation, and none is
// invented here.
