/*
MIT License

Copyright (c) 2026 diegosouzapw

Permission is hereby granted, free of charge, to any person obtaining a copy
of this software and associated documentation files (the "Software"), to deal
in the Software without restriction, including without limitation the rights
to use, copy, modify, merge, publish, distribute, sublicense, and/or sell
copies of the Software, and to permit persons to whom the Software is
furnished to do so, subject to the following conditions:

The above copyright notice and this permission notice shall be included in all
copies or substantial portions of the Software.

THE SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR
IMPLIED, INCLUDING BUT NOT LIMITED TO THE WARRANTIES OF MERCHANTABILITY,
FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE
AUTHORS OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER
LIABILITY, WHETHER IN AN ACTION OF CONTRACT, TORT OR OTHERWISE, ARISING FROM,
OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE
SOFTWARE.
*/
import { createLocalJWKSet, decodeProtectedHeader, jwtVerify } from "jose";
import { GUID, parseEntraConfig } from "./config.js";
import { EntraTokenError, fetchEntraJwks } from "./transport.js";
export { EntraTokenError } from "./transport.js";

// Only public key material is cached, never tokens or authorization decisions.
const cache = new Map();
const TTL = 300000;
const MAX_PARTITIONS = 32;

/**
 * Verify a delegated commercial tenant-v2 inference access token. `now` is a
 * Date or epoch milliseconds (or a function returning either). Returned expiry
 * is epoch milliseconds. Groups overage is denied; Graph is never queried.
 * Configuration must be the enabled parser's config. No dashboard ID tokens,
 * app-only tokens, endpoint headers, retries, or unknown-kid refresh fallback.
 * Design reference: MIT OmniRoute PR14665, d221a73cb335e4c68899b842837ab41cc737ec85.
 * SPDX-License-Identifier: MIT
 */
export async function verifyEntraAccessToken(token, { config, signal, now = Date.now } = {}) {
  const controller = new AbortController();
  const abort = () => controller.abort();
  const timer = setTimeout(abort, 5000);
  signal?.addEventListener("abort", abort, { once: true });
  if (signal?.aborted) abort();
  let rejectAbort;
  const cancelled = new Promise((_, reject) => { rejectAbort = () => reject(new EntraTokenError("ENTRA_UNAVAILABLE")); });
  controller.signal.addEventListener("abort", rejectAbort, { once: true });
  try {
    controller.signal.throwIfAborted();
    return await Promise.race([cancelled, (async () => {
      const parsed = parseEntraConfig({ ...config, enabled: true });
      if (parsed.state !== "enabled") throw new EntraTokenError("ENTRA_CONFIG_INVALID");
      const c = parsed.config;
      const date = new Date(typeof now === "function" ? now() : now);
      if (!Number.isFinite(date.getTime()) || typeof token !== "string" || token.length > 65536) throw new EntraTokenError();
      const header = decodeProtectedHeader(token);
      if (header.alg !== "RS256" || typeof header.kid !== "string" || !header.kid || header.kid.length > 256 || header.jku !== undefined || header.x5u !== undefined || header.jwk !== undefined || header.x5c !== undefined) throw new EntraTokenError();
      const partition = JSON.stringify([c.tenantId, c.audience, c.requiredScope, c.allowedClientIds?.slice().sort()]);
      const clock = Date.now();
      for (const [key, entry] of cache) if (entry.until <= clock) cache.delete(key);
      let keys = cache.get(partition)?.keys;
      if (!keys) {
        const body = await fetchEntraJwks(`https://login.microsoftonline.com/${c.tenantId}/discovery/v2.0/keys`, controller.signal);
        controller.signal.throwIfAborted();
        if (!body || !Array.isArray(body.keys) || !body.keys.length || body.keys.length > 32 || !body.keys.every((k) => k && k.kty === "RSA" && typeof k.n === "string" && k.n.length <= 2048 && typeof k.e === "string" && k.e.length <= 16 && typeof k.kid === "string" && k.kid.length <= 256 && !k.d && !k.p && !k.q)) throw new EntraTokenError();
        keys = createLocalJWKSet(body);
        if (cache.size >= MAX_PARTITIONS) cache.delete(cache.keys().next().value);
        cache.set(partition, { keys, until: clock + TTL });
      }
      const { payload: p } = await jwtVerify(token, keys, {
        algorithms: ["RS256"], issuer: `https://login.microsoftonline.com/${c.tenantId}/v2.0`,
        audience: c.audience, requiredClaims: ["exp", "nbf", "iat", "tid", "oid", "scp"], currentDate: date,
      });
      if (p.ver !== "2.0" || p.tid !== c.tenantId || typeof p.oid !== "string" || !GUID.test(p.oid) || p.aud !== c.audience || p.iat > date.getTime() / 1000 || p.iat > p.exp || p.nbf >= p.exp || p.idtyp === "app" || p.nonce !== undefined || typeof p.scp !== "string" || !p.scp.split(" ").includes(c.requiredScope)) throw new EntraTokenError();
      if (p._claim_names !== undefined || p.hasgroups !== undefined || !Array.isArray(p.groups) || p.groups.length > 256 || !p.groups.every((g) => typeof g === "string" && GUID.test(g))) throw new EntraTokenError();
      const clientId = p.azp;
      if (typeof clientId !== "string" || !GUID.test(clientId) || (c.allowedClientIds && !c.allowedClientIds.includes(clientId.toLowerCase()))) throw new EntraTokenError();
      controller.signal.throwIfAborted();
      return { tid: p.tid, oid: p.oid.toLowerCase(), groups: [...new Set(p.groups.map((g) => g.toLowerCase()))], expiresAt: p.exp * 1000, clientId: clientId.toLowerCase() };
    })()]);
  } catch (error) {
    throw error instanceof EntraTokenError ? error : new EntraTokenError();
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener("abort", abort);
    controller.signal.removeEventListener("abort", rejectAbort);
  }
}
