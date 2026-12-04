// Compatibility facade for app-side imports (#2034).
//
// The Kimi device identity implementation lives in the open-sse core so the
// core executors do not depend on the app. App callers keep this path; every
// export is the core binding itself. Add identity logic to the core module,
// not here.
export * from "../../../../../open-sse/shared/kimiIdentity.js";
