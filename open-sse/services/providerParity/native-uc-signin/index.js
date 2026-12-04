// UC (uncensored.com) consumer email sign-in and scoped Clerk session
// controllers (#1241, #2034), registered by register-wave3-uc-signin. Only the
// authenticated dashboard routes in src/app/api/providers/uc/ import this
// module, and only while DURINDOOR_UC_CONSUMER_SIGNIN=1; ./registration.json
// is the contract. Source attribution is in ./config.js.
export * from "./config.js";
export { clerkErrorCode, clerkResource, parseSetCookies, ucClerkForm, ucClerkHeaders, ucClerkPost, ucClerkUrl } from "./transport.js";
export {
  buildUcConnectionMetadata,
  clampRefreshSkew,
  createUcSessionController,
  expFromSessionJwt,
  mergeCookies,
  mintUcSession,
  sessionJwtClaims,
  ucFailure,
} from "./session.js";
export { createUcSignInController } from "./signin.js";
export { importUcCookies } from "./cookieImport.js";
