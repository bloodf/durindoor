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
import { guardedProbeFetch } from "open-sse/utils/outboundUrlGuard.js";
import { proxyAwareFetch } from "open-sse/utils/proxyFetch.js";

/** Sanitized denial: never retain a provider error, token, or response payload. */
export class EntraTokenError extends Error {
  constructor(code = "ENTRA_TOKEN_DENIED") {
    super("Entra inference authentication denied");
    this.name = "EntraTokenError";
    this.code = code;
  }
}

/**
 * Public DNS-pinned, proxy-aware JWKS GET. Redirects and transport replay are
 * forbidden. The caller owns the deadline through the entire body read.
 * SPDX-License-Identifier: MIT
 */
export async function fetchEntraJwks(url, signal) {
  const response = await guardedProbeFetch(url, {
    method: "GET", signal, redirect: "error", cache: "no-store", noTransportReplay: true,
    headers: { accept: "application/json" },
  }, "public-only", (target, init) => proxyAwareFetch(target, { ...init, noTransportReplay: true }));
  if (!response.ok || response.redirected || Number(response.headers.get("content-length")) > 131072) {
    void response.body?.cancel().catch(() => {});
    throw new EntraTokenError();
  }
  if (!response.body) throw new EntraTokenError();
  const reader = response.body.getReader();
  const cancel = () => { void reader.cancel().catch(() => {}); };
  signal.addEventListener("abort", cancel, { once: true });
  const chunks = [];
  let size = 0;
  try {
    for (;;) {
      signal.throwIfAborted();
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > 131072) throw new EntraTokenError();
      chunks.push(value);
    }
    signal.throwIfAborted();
    return JSON.parse(Buffer.concat(chunks).toString("utf8"));
  } finally {
    signal.removeEventListener("abort", cancel);
    void reader.cancel().catch(() => {});
    reader.releaseLock();
  }
}
