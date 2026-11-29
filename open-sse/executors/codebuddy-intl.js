import { randomUUID } from "node:crypto";
import { applyCodeBuddyHeaders, codeBuddyKey } from "./codebuddy-auth.js";
import { DefaultExecutor } from "./default.js";
import { normalizeCodeBuddyRequest, normalizeCodeBuddyResponse, sanitizeCodeBuddyMessages } from "./codebuddy-protocol.js";
import { ROLE } from "../translator/schema/index.js";

// OmniRoute bd9b1324 open-sse/executors/codebuddy-intl.ts requires a leading
// system message. Apply identity-line sanitization while retaining its provider
// specific request conversion and leading-system-message behavior.
//
// Wire identity (frozen #5132): the international gateway follows one
// conversation message per request and expects its own message id. The shared
// executor aliases the conversation-message id to the request id, so this
// executor mints a fresh conversation-message uuid for every dispatch. The
// request id, the root-request id and the account/session conversation
// derivation stay as the shared executor produced them. The override covers
// every international credential mode: OAuth, mixed credentials and the pure
// API-key WorkBuddy mode all carry the fresh message id. Only the China
// gateway keeps the shared alias untouched.
export class CodeBuddyIntlExecutor extends DefaultExecutor {
  constructor() { super("codebuddy-intl"); }

  /**
   * Build the international gateway headers.
   *
   * The conversation-message id is the only field this executor overrides: it
   * becomes a fresh uuid distinct from the request id in every credential
   * mode, including the pure API-key WorkBuddy mode. `X-Request-ID`,
   * `X-Conversation-Request-ID` and `X-Root-Request-ID` keep their shared
   * relationship, and `X-Conversation-ID` keeps the account/session
   * derivation (a fresh conversation when the request carries no session).
   * The WorkBuddy auth, channel, regional, proxy and account/session
   * contracts are otherwise unchanged.
   */
  buildHeaders(credentials = {}, stream = true, requestContext = null, model = "", body = null, wireBody = body) {
    const local = { ...credentials };
    if (!local.accessToken) local.apiKey = codeBuddyKey(local);
    const headers = super.buildHeaders(local, stream, requestContext, model, body, wireBody);
    applyCodeBuddyHeaders(headers, this.provider, credentials, requestContext, body);
    headers["X-Conversation-Message-ID"] = randomUUID();
    return headers;
  }

  transformRequest(model, body, stream, credentials, requestContext) {
    const result = super.transformRequest(model, structuredClone(body), stream, credentials, requestContext);
    result.stream = true;
    if (Array.isArray(result.messages)) {
      result.messages = sanitizeCodeBuddyMessages(this.provider, result.messages);
    }
    if (Array.isArray(result.messages) && result.messages[0]?.role !== ROLE.SYSTEM) {
      result.messages = [{ role: ROLE.SYSTEM, content: "You are a helpful assistant." }, ...result.messages];
    }
    return normalizeCodeBuddyRequest(result);
  }

  async execute(options) {
    return normalizeCodeBuddyResponse(await super.execute(options));
  }
}
