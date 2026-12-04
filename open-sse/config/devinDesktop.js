// Devin Desktop protocol constants: public endpoints, client identity and loopback callback.
// Core owns them because the provider registry reads them; the app sign-in service
// (src/lib/oauth/services/devin-desktop.js) imports and re-exports this same binding.
// open-sse must not import from src/ to get them.
//
// Ported from OmniRoute release/v3.8.55 (4265bb2ad5477450a07d3a43ea33a62c6c874878),
// DEVIN_DESKTOP_CONFIG in src/lib/oauth/constants/oauth.ts (MIT).
export const DEVIN_DESKTOP_CONFIG = Object.freeze({
  apiServerUrl: "https://server.codeium.com",
  inferenceUrl: "https://inference.codeium.com",
  ideName: "windsurf",
  defaultVersion: "3.6.27",
  authorizeUrl: "https://app.devin.ai/auth/cli/continue",
  tokenUrl: "https://api.devin.ai/auth/cli/token",
  codeChallengeMethod: "S256",
  callbackPort: 59653,
  callbackPath: "/callback",
  callbackHost: "127.0.0.1",
});
