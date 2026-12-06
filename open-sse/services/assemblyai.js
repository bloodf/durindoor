import { PROVIDERS } from "../config/providers.js";
import { isAuthFailureStatus } from "../utils/authFailureStatuses.js";

/** Probe AssemblyAI without submitting audio or mistaking service failures for bad keys. */
export async function probeAssemblyAiKey(apiKey, fetcher) {
  const response = await fetcher(PROVIDERS.assemblyai.validateUrl, { headers: { Authorization: apiKey } });
  if (response.ok) return { valid: true, error: null };
  if (isAuthFailureStatus(response.status)) return { valid: false, error: "Invalid API key" };
  return { valid: false, error: `Unable to verify API key (AssemblyAI returned ${response.status})` };
}
