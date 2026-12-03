// UC (uncensored.com) consumer web-cookie provider. The email-code sign-in and
// cookie import that mint this provider's credential live in
// open-sse/services/providerParity/native-uc-signin and are reachable only
// through the authenticated dashboard routes, and only while
// DURINDOOR_UC_CONSUMER_SIGNIN=1 (see docs/providers/uc.md).
//
// Source row: OmniRoute c71f0065a7efe9230ec23b96a12253b050c4d7ad
// src/shared/constants/providers/web-cookie.ts (`uc`, alias `ucn`), read here
// through the staged provider definition so the id, alias and display cannot
// drift from it.
//
// The existing `uc-direct` entry (api.uncensored.com, metered REST, `uai_` API
// key) is a different backend and is unchanged. Chat adds its own kind and
// model rows; speech (register-wave3-uc-tts) appends the tts kind and the
// `jade` row behind them and runs the `uc` adapter in TTS_ADAPTERS, so no
// ttsConfig is needed at runtime. Both answer 403 unless the opt-in is set.
import { UC_CHAT_PROVIDER_DEFINITION } from "../../services/providerParity/native-uc-chat/config.js";
import { UC_CHAT_REGISTRY_MODELS } from "../../services/providerParity/native-uc-chat/catalog.js";
import { UC_PROVIDER_DEFINITION, UC_TTS_MODELS } from "../../services/providerParity/native-uc-tts/config.js";

export default {
  id: UC_PROVIDER_DEFINITION.id,
  alias: UC_PROVIDER_DEFINITION.alias,
  display: {
    ...UC_PROVIDER_DEFINITION.display,
    notice: {
      text: "Consumer web session of uncensored.com. Sign-in is off unless DURINDOOR_UC_CONSUMER_SIGNIN=1; no live compatibility is verified.",
      apiKeyUrl: "https://uncensored.com",
    },
  },
  category: "webCookie",
  // Every webCookie entry in this registry stores its connection as a cookie
  // credential; the source's own "web-cookie" spelling stays in the staged
  // definition this entry reads.
  authType: "cookie",
  authHint: "Sign in with an email code in the dashboard, or paste the __client cookie, session id, user id and cookie jar of a session you signed in to yourself.",
  serviceKinds: [...UC_CHAT_PROVIDER_DEFINITION.serviceKinds, ...UC_PROVIDER_DEFINITION.serviceKinds],
  transport: { baseUrl: UC_CHAT_PROVIDER_DEFINITION.executor.baseUrl, format: "openai", executor: "uc", authType: "cookie" },
  models: [...UC_CHAT_REGISTRY_MODELS, ...UC_TTS_MODELS.map(({ id, name }) => ({ id, name, kind: "tts" }))],
};
