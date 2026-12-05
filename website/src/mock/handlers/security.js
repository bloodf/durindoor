// The security-management surface the public demo deliberately does not
// implement: dashboard authentication enrollment (MFA, passkeys, Entra
// settings) and external identity callbacks.
//
// The product has these routes and the dashboard UI calls them, but the demo
// signs in with its own local session and has no identity provider to enroll
// against. Instead of letting them fall through to the generic "unsupported
// demo endpoint" fallback, each one answers an explicit refusal: status 501,
// a fixed message and `outcome: "unavailable"`, the same shape the Firefly
// host-setup refusal uses in handlers/providers/connections.js.
//
// Nothing is enrolled, no credential is read or stored, and no request leaves
// the browser. A refusal never changes the demo session.
import { reply } from "../http.js";

/** Enrollment the demo cannot perform, whatever the caller asks for. */
const ENROLLMENT_REFUSAL = {
  error: "Authentication enrollment is unavailable in the public demo. It runs only on a self-hosted DurinDoor host.",
  outcome: "unavailable",
};

/** A callback from an identity provider the demo has no session for. */
const CALLBACK_REFUSAL = {
  error: "External identity callbacks are unavailable in the public demo. The demo signs in with its own local session.",
  outcome: "unavailable",
};

function refuse(body) {
  return reply(body, { status: 501 });
}

export default function registerSecurity(router) {
  // Entra inference settings.
  router.get("/api/auth/entra-settings", () => refuse(ENROLLMENT_REFUSAL));
  router.put("/api/auth/entra-settings", () => refuse(ENROLLMENT_REFUSAL));
  router.post("/api/auth/entra-settings/principals", () => refuse(ENROLLMENT_REFUSAL));

  // MFA enrollment.
  router.post("/api/auth/mfa/setup", () => refuse(ENROLLMENT_REFUSAL));
  router.post("/api/auth/mfa/enable", () => refuse(ENROLLMENT_REFUSAL));
  router.post("/api/auth/mfa/disable", () => refuse(ENROLLMENT_REFUSAL));
  router.post("/api/auth/mfa/verify", () => refuse(ENROLLMENT_REFUSAL));

  // Passkeys.
  router.get("/api/auth/passkey/credentials", () => refuse(ENROLLMENT_REFUSAL));
  router.patch("/api/auth/passkey/credentials/:id", () => refuse(ENROLLMENT_REFUSAL));
  router.delete("/api/auth/passkey/credentials/:id", () => refuse(ENROLLMENT_REFUSAL));
  router.post("/api/auth/passkey/register/options", () => refuse(ENROLLMENT_REFUSAL));
  router.post("/api/auth/passkey/register/verify", () => refuse(ENROLLMENT_REFUSAL));

  // External identity callbacks.
  router.get("/api/auth/oidc/callback", () => refuse(CALLBACK_REFUSAL));
}
