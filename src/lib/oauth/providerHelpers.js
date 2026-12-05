/**
 * Public compatibility surface for app callers. The profile protocol helpers
 * live in open-sse so token refresh does not depend on the app (#2255, #2314).
 * @module src/lib/oauth/providerHelpers
 */
export * from "../../../open-sse/services/oauthProfiles.js";
