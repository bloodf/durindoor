/**
 * Z.ai Web credential replacement (#2034).
 *
 * A zai-web row holds one session token, either as the imported Local Storage item
 * (`providerSpecificData.token`) or as a value pasted in Add Connection (`apiKey`). The executor's
 * `resolveZaiWebSession` refuses a row whose two copies differ, and treats a stored `token` that is
 * not a usable string as malformed. Replacing the token must therefore keep both copies on one value.
 *
 * A stored CAPTCHA proof (`captcha_verify_param` and its two source aliases) was issued to the
 * browser session that held the previous token. The source defines no account binding or verifier
 * for it, so it is never carried over to another token: a replacement with a different token sets
 * the stored aliases to null, and the next request needs a fresh proof. The same token keeps it.
 */
import { extractZaiWebToken } from "open-sse/executors/zai-web.js";
import { resolveZaiWebSession } from "open-sse/executors/zai-web/session.js";
import { isRecord, isString } from "@/shared/utils/typeChecks";

export const ZAI_WEB_PROVIDER = "zai-web";
export const ZAI_PROOF_KEYS = Object.freeze(["captcha_verify_param", "captchaVerifyParam", "zaiCaptchaVerifyParam"]);

/** The token the executor would use for this row, or "" when it has none or the copies disagree. */
export function storedZaiWebToken(connection) {
  return resolveZaiWebSession({
    apiKey: connection?.apiKey,
    accessToken: connection?.accessToken,
    providerSpecificData: connection?.providerSpecificData,
  }, extractZaiWebToken);
}

/** Null out the stored proof aliases the row carries, when the replacement token differs. */
export function zaiProofResetPatch(existing, nextToken) {
  if (isString(nextToken) && nextToken && storedZaiWebToken(existing) === nextToken) return {};
  const psd = isRecord(existing?.providerSpecificData) ? existing.providerSpecificData : {};
  return Object.fromEntries(ZAI_PROOF_KEYS.filter((key) => Object.hasOwn(psd, key) && psd[key] !== null).map((key) => [key, null]));
}

/**
 * providerSpecificData patch for an Edit (PUT) that replaces the pasted value of a zai-web row.
 * A row that also holds the imported `token` item gets the same value there, so the two copies
 * never disagree. A value with no usable token is refused before anything is written.
 * @returns {{ ok: true, providerSpecificData: Record<string, unknown> } | { ok: false, error: string }}
 */
export function zaiWebPastedTokenUpdate(existing, apiKey) {
  const next = extractZaiWebToken(apiKey);
  if (!next) return { ok: false, error: "Paste the chat.z.ai Local Storage token, a token=<value> pair or a Bearer value" };
  const psd = isRecord(existing?.providerSpecificData) ? existing.providerSpecificData : {};
  const patch = zaiProofResetPatch(existing, next);
  if (Object.hasOwn(psd, "token")) patch.token = next;
  return { ok: true, providerSpecificData: patch };
}
