/**
 * Public compatibility surface for app callers. The SSRF guard lives in
 * open-sse so the shared runtime layer can own it without depending on the app.
 * Keep policy edits in the core module. Core consumers that still import this
 * facade are retargeted by their own predicate units (#2255/#2314).
 * @module src/shared/utils/ssrfGuard
 */
export * from "../../../open-sse/utils/ssrfGuard.js";
