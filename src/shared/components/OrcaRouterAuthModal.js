"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Button from "./Button";
import Input from "./Input";
import Modal from "./Modal";
import { orcaApiKeySaveRequest, orcaApiKeyTarget } from "@/shared/utils/orcaApiKeySave";
import api from "@/shared/utils/api";

const AUTH_BASE = "https://www.orcarouter.ai";

// The shared JSON client marks an HTTP failure with `status`/`statusText`/`body`.
// A transport failure or a body that never parsed carries no status, which is
// how these flows keep "the server refused" apart from "the request never
// landed" and still show the server's own message when it sent one.
const isHttpFailure = (err) => err?.status !== undefined;

/**
 * OrcaRouter connect modal — the two ways to connect are shown side by side:
 *
 *  - **API key**: paste an existing `sk-orca-…` key.
 *  - **Sign in**: OAuth 2.0 + PKCE, out-of-band code (`callback_url=oob`).
 *    DurinDoor is self-hosted, so its address and port differ per deployment and
 *    a loopback redirect is not reliably reachable; the code is shown on the
 *    consent screen and pasted back here. S256 is always used.
 *
 * The login lock (busy/hint) is released on every terminal path: success,
 * denial, exchange error, timeout, explicit cancel, closing the modal, unmount,
 * reload/window close (`pagehide`). A monotonic generation guards against a late
 * response from an aborted attempt overwriting a newer one.
 */
export default function OrcaRouterAuthModal({ isOpen, providerInfo, onSuccess, onClose }) {
  const [tab, setTab] = useState("oauth");
  const [apiKey, setApiKey] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(null);
  const [authorizeUrl, setAuthorizeUrl] = useState(null);
  const [hint, setHint] = useState(null);
  const [code, setCode] = useState("");
  const [done, setDone] = useState(false);
  // Non-secret summary of an already-saved key: `GET /api/providers` strips the
  // credential, so the browser can only ever show a redacted handle, never the
  // key itself. `keyHint` is derived server-side from the secret's own shape.
  const [storedKey, setStoredKey] = useState(null);
  const [apiKeyTargetId, setApiKeyTargetId] = useState(null);

  // Attempt generation + in-flight request state. `attemptRef` increments on
  // every start; every async continuation confirms it still owns the current
  // generation before touching state or credentials.
  const attemptRef = useRef(0);
  const authDataRef = useRef(null);
  const abortRef = useRef(null);
  // The synchronous pagehide path must never write React state during unmount,
  // so it reads these flags instead of the state values.
  const busyRef = useRef(false);
  const cancelledRef = useRef(false);

  const generation = () => attemptRef.current;

  const releaseLoginLock = useCallback(() => {
    busyRef.current = false;
    abortRef.current?.abort?.();
    abortRef.current = null;
    setBusy(false);
    setHint(null);
  }, []);

  // Invalidate the current attempt and release the server-side work. Called for
  // cancel, close, tab switch and unmount.
  const cancelAttempt = useCallback(() => {
    attemptRef.current += 1;
    releaseLoginLock();
    // Aborting the fetch alone does not stop the server from saving the
    // connection, so release the bound flow too. Best effort: a flow that
    // already committed or expired simply reports nothing to cancel.
    const authData = authDataRef.current;
    authDataRef.current = null;
    if (authData?.flowId) {
      // Best effort: the release answer carries nothing this flow needs, so a
      // refused or unreachable release stays swallowed exactly as before.
      api.post("/api/oauth/orcarouter/cancel", { flowId: authData.flowId, state: authData.state }).catch(() => {});
    }
    setAuthorizeUrl(null);
    setCode("");
  }, [releaseLoginLock]);

  // Load the redacted status of any already-saved OrcaRouter key when the modal
  // opens. This only ever reads non-secret fields (`keyHint`, `createdAt`).
  useEffect(() => {
    if (!isOpen) return undefined;
    let cancelled = false;
    (async () => {
      try {
        // A bare read of the redacted provider list: `defaultHeaders: false`
        // keeps it header-free like the plain fetch it replaces,
        // `strictJson` keeps a malformed body an error, and `skipErrorBody`
        // leaves a failed read's body unread so the branch below stays quiet.
        const data = await api.get("/api/providers", { defaultHeaders: false, strictJson: true, skipErrorBody: true });
        const connections = data.connections || [];
        // The stored key shown is the one a pasted key replaces, never a
        // PKCE sign-in's key, which a paste leaves in place.
        const conn = orcaApiKeyTarget(connections);
        if (!cancelled) {
          setStoredKey(conn?.keyHint ? { keyHint: conn.keyHint, name: conn.name, createdAt: conn.createdAt } : null);
          setApiKeyTargetId(conn?.id || null);
        }
      } catch (err) {
        // An HTTP failure is not an error state here: the read stays quiet and
        // keeps the summary it already had. Only a transport or parse failure
        // clears it.
        if (isHttpFailure(err)) return;
        if (!cancelled) setStoredKey(null);
      }
    })();
    return () => {cancelled = true;};
  }, [isOpen, done]);

  // `pagehide` needs its own handler: the browser may restore this page from the
  // back-forward cache, so the guarded `finally` blocks correctly refuse to
  // mutate state and would leave the restored page permanently busy. Clear the
  // lock synchronously here. `cancelledRef` tells an in-flight `finally` not to
  // re-arm UI state on a live (bfcache-restored) page.
  useEffect(() => {
    if (!globalThis.window) return undefined;
    const onPageHide = () => {
      if (!busyRef.current) return;
      cancelledRef.current = true;
      attemptRef.current += 1;
      busyRef.current = false;
      abortRef.current?.abort?.();
      abortRef.current = null;
      setBusy(false);
      setHint(null);
      setAuthorizeUrl(null);
    };
    window.addEventListener("pagehide", onPageHide);
    // A restored-from-bfcache page fires `pageshow`; let a new attempt start.
    const onPageShow = () => {cancelledRef.current = false;};
    window.addEventListener("pageshow", onPageShow);
    return () => {
      window.removeEventListener("pagehide", onPageHide);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, []);

  // Unmount / close: cancel server work without writing state.
  useEffect(() => {
    if (isOpen) return undefined;
    attemptRef.current += 1;
    busyRef.current = false;
    cancelledRef.current = true;
    abortRef.current?.abort?.();
    abortRef.current = null;
    // Deferred on purpose: a synchronous setState in an effect body schedules a
    // cascading render. The cleanup flag drops this reset if the modal reopens
    // before the microtask runs, so a reopen never inherits the closed state.
    let reopened = false;
    queueMicrotask(() => {
      if (reopened) return;
      setBusy(false);
      setError(null);
      setHint(null);
      setAuthorizeUrl(null);
      setCode("");
      setDone(false);
    });
    return () => {reopened = true;};
  }, [isOpen]);

  const startOAuth = useCallback(async () => {
    // Every attempt gets a fresh generation, a fresh PKCE verifier and a fresh
    // state value — the server generates both per authorize call.
    const attempt = generation() + 1;
    attemptRef.current = attempt;
    cancelledRef.current = false;
    setError(null);
    setHint(null);
    setDone(false);
    setBusy(true);
    busyRef.current = true;

    const controller = new AbortController();
    abortRef.current = controller;

    try {
      // Fork flow: the PKCE verifier stays server-side in a bound flow record,
      // so the browser only ever holds the opaque `flowId` + `state` pair.
      // `defaultHeaders: false` keeps the read bare, and `strictSuccessJson`
      // keeps a malformed success body an error while still capturing the
      // server's error body on a refused attempt. `parseEmptyJson` restores the
      // plain fetch's behaviour on an empty 204/205: its body is still read, so
      // the parse failure keeps the fixed label instead of a null-read TypeError.
      const data = await api.get("/api/oauth/orcarouter/authorize?redirect_uri=oob", {
        defaultHeaders: false,
        strictSuccessJson: true,
        parseEmptyJson: true,
        signal: controller.signal,
        cache: "no-store"
      });
      if (attemptRef.current !== attempt || cancelledRef.current) return;
      if (!data.authUrl || !data.flowId) {
        throw new Error(data.error || "Failed to start the OrcaRouter sign-in");
      }
      authDataRef.current = data;
      setAuthorizeUrl(data.authUrl);
      setHint("Open the link, approve access, then paste the code shown on the page.");
    } catch (err) {
      if (attemptRef.current !== attempt || cancelledRef.current) return;
      if (err?.name === "AbortError") return;
      if (isHttpFailure(err)) {
        // The server refused the attempt and said why; keep that message.
        setError(err.body?.error || "Failed to start the OrcaRouter sign-in");
        return;
      }
      if (err?.name === "SyntaxError") {
        // A malformed body carries no details, same as the empty object the
        // plain fetch used to fall back to.
        setError("Failed to start the OrcaRouter sign-in");
        return;
      }
      setError(err.message);
    } finally {
      // A pagehide/unmount that already cleared the lock must not re-arm it.
      if (attemptRef.current === attempt && !cancelledRef.current) {
        setBusy(false);
        busyRef.current = false;
      }
    }
  }, []);

  const submitCode = useCallback(async (event) => {
    event?.preventDefault?.();
    const authData = authDataRef.current;
    const attempt = generation() + 1;
    attemptRef.current = attempt;
    setError(null);

    if (!authData) {
      setError("Start the sign-in first, then paste the code.");
      return;
    }
    const trimmed = code.trim();
    if (!trimmed) {
      setError("Paste the code shown on the OrcaRouter page.");
      return;
    }

    setBusy(true);
    busyRef.current = true;
    const controller = new AbortController();
    abortRef.current = controller;
    try {
      const data = await api.post("/api/oauth/orcarouter/exchange", {
        code: trimmed,
        state: authData.state,
        flowId: authData.flowId
        // An empty 204/205 is still read as JSON, as the plain fetch did, so it
        // fails as a parse error with the fixed label rather than a TypeError.
      }, { strictSuccessJson: true, parseEmptyJson: true, signal: controller.signal });
      if (attemptRef.current !== attempt || cancelledRef.current) return;
      if (!data.success) {
        throw new Error(data.error || "OrcaRouter did not accept that code");
      }
      // Terminal success releases the whole lock. The flow is consumed, so
      // there is nothing left for a later cancel to release.
      authDataRef.current = null;
      attemptRef.current += 1;
      releaseLoginLock();
      setCode("");
      setAuthorizeUrl(null);
      setHint(null);
      setDone(true);
      onSuccess?.();
    } catch (err) {
      if (attemptRef.current !== attempt || cancelledRef.current) return;
      if (err?.name === "AbortError") return;
      // The server's own message wins; a malformed body keeps the fixed label.
      const message = isHttpFailure(err)
        ? (err.body?.error || "OrcaRouter did not accept that code")
        : err?.name === "SyntaxError"
          ? "OrcaRouter did not accept that code"
          : err.message;
      // A rejected/expired/reused code is not recoverable in place: clear the
      // attempt so the user can start a clean one.
      setError(message);
      setAuthorizeUrl(null);
      authDataRef.current = null;
    } finally {
      if (attemptRef.current === attempt && !cancelledRef.current) {
        setBusy(false);
        busyRef.current = false;
      }
    }
  }, [code, onSuccess, releaseLoginLock]);

  const submitApiKey = useCallback(async (event) => {
    event?.preventDefault?.();
    const trimmed = apiKey.trim();
    setError(null);
    if (!trimmed) {
      setError("Enter your OrcaRouter API key.");
      return;
    }
    setBusy(true);
    try {
      const save = orcaApiKeySaveRequest(apiKeyTargetId, trimmed);
      // `orcaApiKeySaveRequest` answers POST for a new key and PUT for the row
      // a paste replaces; the shared client has one wrapper per verb.
      if (save.method === "PUT") await api.put(save.url, save.body);
      else await api.post(save.url, save.body);
      // Success is the only place the secret leaves memory; it is never stored
      // in component state beyond this input.
      setApiKey("");
      setDone(true);
      onSuccess?.();
    } catch (err) {
      // The server's own message wins; a refused save keeps the fixed label.
      setError(isHttpFailure(err) ? (err.body?.error || "Could not save the OrcaRouter API key") : err.message);
    } finally {
      setBusy(false);
      busyRef.current = false;
    }
  }, [apiKey, apiKeyTargetId, onSuccess]);

  const handleClose = useCallback(() => {
    cancelAttempt();
    onClose?.();
  }, [cancelAttempt, onClose]);

  const switchTab = useCallback((next) => {
    // Switching auth method cancels the in-flight attempt instead of leaving it
    // running and then surfacing under the other tab.
    cancelAttempt();
    setError(null);
    setDone(false);
    setTab(next);
  }, [cancelAttempt]);

  // Redacted handle for a stored key. `keyHint` is computed server-side from the
  // secret's own shape; the browser never receives the credential, so this is the
  // only representation of a saved key that may be rendered.
  const maskedKey = storedKey?.keyHint || "";

  const closeButton = (
    <Button type="button" size="sm" variant="ghost" onClick={handleClose}>
      {busy ? "Cancel" : "Close"}
    </Button>
  );

  return (
    <Modal className="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" isOpen={isOpen} onClose={handleClose} title={`Connect ${providerInfo?.name || "OrcaRouter"}`}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-1 self-start rounded-dd border border-dd-border-subtle p-0.5" role="group" aria-label="OrcaRouter authentication method">
          <Button
            size="sm"
            variant={tab === "oauth" ? "secondary" : "ghost"}
            onClick={() => switchTab("oauth")}
            aria-pressed={tab === "oauth"}
            data-testid="orca-tab-auth"
          >
            Browser sign-in
          </Button>
          <Button
            size="sm"
            variant={tab === "apikey" ? "secondary" : "ghost"}
            onClick={() => switchTab("apikey")}
            aria-pressed={tab === "apikey"}
            data-testid="orca-tab-api"
          >
            API key
          </Button>
        </div>
        <p className="text-xs text-dd-muted">
          Both methods use a key billed to your OrcaRouter account.
        </p>

        {error && (
          <p role="alert" className="break-words text-xs text-dd-danger">
            {error}
          </p>
        )}

        {done && !error && (
          <p className="text-xs text-dd-success">Connected. You can close this window.</p>
        )}

        {tab === "apikey" ? (
          <form className="flex flex-col gap-3" onSubmit={submitApiKey}>
            <Input size="sm"
              label="OrcaRouter API key"
              type="password"
              autoComplete="off"
              spellCheck={false}
              placeholder="sk-orca-…"
              value={apiKey}
              onChange={(e) => setApiKey(e.target.value)}
              disabled={busy}
              data-testid="orca-api-key-input" />

            {maskedKey && (
              <div className="flex flex-col gap-1" data-testid="orca-stored-key">
                <p className="text-xs text-dd-muted" data-testid="orca-api-key-masked">
                  Stored key: <span className="font-mono">{maskedKey}</span>
                </p>
                <p className="text-xs text-dd-muted">
                  Saving a new key replaces it. Remove it from the connection list to revoke this installation.
                </p>
              </div>
            )}
            <p className="text-xs text-dd-muted">
              Create or revoke keys in the{" "}
              <a href={`${AUTH_BASE}/console/authorized-apps`} target="_blank" rel="noreferrer" className="underline">
                OrcaRouter console
              </a>
              .
            </p>
            <div className="flex flex-wrap justify-end gap-2">
              {closeButton}
              <Button type="submit" size="sm" disabled={busy} icon="key">
                {busy ? "Saving…" : "Save API key"}
              </Button>
            </div>
          </form>
        ) : (
          <div className="flex flex-col gap-3">
            <div className="flex flex-wrap justify-end gap-2">
              {!authorizeUrl && closeButton}
              <Button size="sm" variant={authorizeUrl ? "secondary" : "primary"} icon="lock" onClick={startOAuth} disabled={busy}>
                {busy ? "Waiting…" : authorizeUrl ? "Restart sign-in" : "Sign in with OrcaRouter"}
              </Button>
            </div>

            {authorizeUrl && (
              <div className="flex flex-col gap-2">
                <p className="text-xs text-dd-muted">{hint}</p>
                <a
                  href={authorizeUrl}
                  target="_blank"
                  rel="noreferrer"
                  className="text-xs break-all underline"
                  data-testid="orca-authorize-url">

                  {authorizeUrl}
                </a>
                <form className="flex flex-col gap-2" onSubmit={submitCode}>
                  <Input size="sm"
                    label="Authorization code"
                    autoComplete="off"
                    spellCheck={false}
                    placeholder="Paste the code from the OrcaRouter page"
                    value={code}
                    onChange={(e) => setCode(e.target.value)}
                    disabled={busy}
                    data-testid="orca-code-input" />

                  <div className="flex flex-wrap justify-end gap-2">
                    {closeButton}
                    <Button type="submit" size="sm" disabled={busy} data-testid="orca-connect-submit">
                      Connect
                    </Button>
                  </div>
                </form>
              </div>
            )}
          </div>
        )}
      </div>
    </Modal>
  );
}

OrcaRouterAuthModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  providerInfo: PropTypes['shape']({ name: PropTypes.string }),
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired
};
