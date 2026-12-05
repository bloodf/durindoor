/**
 * App compatibility facade for the Codex protocol primitives.
 *
 * Boundary: the pure implementation lives in open-sse/services/codexProtocol.js
 * so the shared runtime layer does not depend on the app. Core callers import
 * that module; app callers may keep importing this path. The `./registration.json`
 * named in the core header is the manifest beside this facade. Add no logic here.
 * @module src/lib/oauth/providerParity/codex
 */
export * from "../../../../../open-sse/services/codexProtocol.js";
