"use client";

import { useState, useEffect, useRef } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import api from "@/shared/utils/api.js";

/**
 * Xiaomi MiMo account auth modal (the "OAuth" entry of the dual-auth provider).
 *
 * Two ways to link a Xiaomi account, whose weekly Desktop quota then serves the
 * v2.6 models on the account-service route:
 *   1. Import local MiMo Desktop credentials (~/.local/share/mimocode/auth.json
 *      plus Desktop's cookie store), via /api/oauth/xiaomi-mimo/auto-import.
 *   2. Browser login, no Desktop needed: pick a cluster, sign in on the real
 *      Xiaomi page served through the DurinDoor login proxy, and the captured
 *      passToken is stored on a session-only connection.
 *
 * The cloud sk- API key keeps using the standard "Add API Key" entry.
 *
 * All four requests are same-origin JSON calls through the shared client, and
 * each keeps the HTTP policy it already had:
 *   - auto-import and login status are bare reads (no JSON content type) whose
 *     HTTP status never decided anything: the parsed body is the payload even
 *     on a rejection, and parsing stays strict on every status, 204 and 205
 *     included, so a malformed or empty body keeps rejecting instead of
 *     degrading into a payload.
 *   - login start posts strict JSON on every status, 204 and 205 included, and
 *     needs both an OK reply and a pageUrl.
 *   - saving credentials stays tolerant: an unreadable, empty or 204/205 body
 *     falls back to `{}` on every status, so only the `success` flag decides.
 * An HTTP rejection reports the payload's own `error` field, or this module's
 * fixed label when the payload carries none; a transport or parse failure keeps
 * its own message. No credential is logged, tracked or sent anywhere else.
 */

const CLUSTERS = [
  { id: "cn", name: "China (Mainland)", host: "mimo-server-cn" },
  { id: "sgp", name: "Singapore", host: "mimo-server-sgp" },
  { id: "ams", name: "Europe · Amsterdam", host: "mimo-server-ams" },
  { id: "ru", name: "Russia", host: "mimo-server-ru" },
  { id: "in", name: "India", host: "mimo-server-in" },
];
const POLL_MS = 2500;
const LOGIN_TIMEOUT_MS = 14 * 60 * 1000;
const POPUP = ["mimo-session-login", "width=500,height=760"];

/**
 * Return the parsed body of a non-OK reply so a read keeps its own status
 * handling. The shared client sets `body` on HTTP errors only, so a transport
 * or parse failure carries no `status` and is rethrown untouched.
 */
function httpErrorBody(err) {
  if (!err || !Object.hasOwn(err, "status")) throw err;
  return err.body;
}

/**
 * Saving credentials keeps its tolerant contract: every status, 204 and 205
 * included, parses with an `{}` fallback, so an unreadable or empty body is
 * never mistaken for a saved connection and only `success` decides. A parsed
 * JSON `null` still fails on the `success` read, and an HTTP rejection reports
 * the payload's own `error` under this module's label.
 */
async function postCredentials(payload) {
  let data;
  try {
    data = await api.post("/api/oauth/xiaomi-mimo/api-key", payload, { jsonParseFallback: {}, parseEmptyJson: true });
  } catch (err) {
    // Only an HTTP rejection carries a status; network and parse errors keep their own message.
    if (!err || !Object.hasOwn(err, "status")) throw err;
    // A JSON `null` error body still fails on this property read instead of gaining a default.
    throw new Error(err.body.error || "Failed to save credentials");
  }
  if (!data.success) throw new Error(data.error || "Failed to save credentials");
  return data.connection;
}

function ClusterOptions({ onSelect }) {
  return CLUSTERS.map((c) => (
    <Button size="sm" key={c.id} variant="ghost" onClick={() => onSelect(c.id)} className="flex-wrap justify-between">
      <span className="text-dd-text">{c.name}</span>
      <span className="font-mono text-xs text-dd-muted">{c.host}</span>
    </Button>
  ));
}

export default function XiaomiMimoAuthModal({ isOpen, onSuccess, onClose }) {
  // A new opening starts in detection, with no previous credentials or login UI.
  return isOpen ? <MimoSession onSuccess={onSuccess} onClose={onClose} /> : null;
}

function MimoSession({ onSuccess, onClose }) {
  const [phase, setPhase] = useState("detecting"); // detecting | found | not-found | importing
  const [detected, setDetected] = useState(null);
  const [error, setError] = useState(null);
  const [pickCluster, setPickCluster] = useState(false);
  const [loginBusy, setLoginBusy] = useState(false);
  const [loginPageUrl, setLoginPageUrl] = useState(null);
  const [loginError, setLoginError] = useState(null);
  const activeRef = useRef(false);
  const pollRef = useRef(null);

  const stopPoll = () => {
    if (pollRef.current) clearInterval(pollRef.current);
    pollRef.current = null;
    setLoginPageUrl(null);
  };

  useEffect(() => {
    activeRef.current = true;
    let cancelled = false;
    // A bare same-origin read with the same 5000 ms timeout signal: no JSON
    // content type, strict parsing on every status, and the parsed body of a
    // rejection is still the detection payload.
    api.get("/api/oauth/xiaomi-mimo/auto-import", {
      defaultHeaders: false,
      strictJson: true,
      parseEmptyJson: true,
      signal: AbortSignal.timeout(5000),
    })
      .catch(httpErrorBody)
      .then((data) => {
        if (cancelled) return;
        if (data.found && data.apiKey) {
          setDetected(data);
          setPhase("found");
        } else {
          setPhase("not-found");
        }
      })
      .catch(() => !cancelled && setPhase("not-found"));
    return () => {
      cancelled = true;
      activeRef.current = false;
      clearInterval(pollRef.current);
      pollRef.current = null;
    };
  }, []);

  const finish = (connection) => {
    if (!activeRef.current) return;
    onSuccess?.(connection);
    onClose();
  };

  const importLocal = async () => {
    setPhase("importing");
    setError(null);
    try {
      finish(await postCredentials({
        apiKey: detected.apiKey,
        uid: detected.uid,
        baseUrl: detected.baseUrl,
        mimoPassToken: detected.mimoPassToken || null,
        mimoUserId: detected.mimoUserId || null,
        mimoCUserId: detected.mimoCUserId || null,
      }));
    } catch (err) {
      setPhase("found");
      setError(err.message);
    }
  };

  const pollLogin = async (state, region, startedAt, timer) => {
    if (Date.now() - startedAt > LOGIN_TIMEOUT_MS) {
      stopPoll();
      setLoginError("Login timed out. Please retry.");
      return;
    }
    try {
      // Same read policy as the probe: a bare request, strict parsing on every
      // status, and the parsed body of a rejection is still the session status.
      const status = await api.get(`/api/oauth/xiaomi-mimo/login/status?state=${encodeURIComponent(state)}`, {
        defaultHeaders: false,
        strictJson: true,
        parseEmptyJson: true,
      }).catch(httpErrorBody);
      if (pollRef.current !== timer) return;
      if (status.status === "pending") return;
      stopPoll();
      if (status.status !== "done") throw new Error(status.error || "Login session expired — please retry.");
      finish(await postCredentials({
        uid: status.userId || null,
        mimoPassToken: status.passToken,
        mimoUserId: status.userId || null,
        mimoCUserId: status.cUserId || null,
        region: status.region || region,
      }));
    } catch (err) {
      if (pollRef.current && pollRef.current !== timer) return;
      stopPoll();
      setLoginError(err.message);
    }
  };

  const startLogin = async (region) => {
    setPickCluster(false);
    setLoginBusy(true);
    setLoginError(null);
    try {
      // Strict JSON on every status, 204 and 205 included: an unreadable body
      // keeps raising its own parse error, an HTTP rejection reports the
      // payload's `error` under this module's label, and the flow still needs
      // both an OK reply and a pageUrl.
      const data = await api.post("/api/oauth/xiaomi-mimo/login/start", { region }, { strictJson: true, parseEmptyJson: true })
        .catch((err) => {
          // Only an HTTP rejection carries a status; network and parse errors keep their own message.
          if (!err || !Object.hasOwn(err, "status")) throw err;
          // A JSON `null` error body still fails on this property read instead of gaining a default.
          throw new Error(err.body.error || "Failed to start login");
        });
      if (!activeRef.current) return;
      if (!data.pageUrl) throw new Error(data.error || "Failed to start login");
      setLoginPageUrl(data.pageUrl);
      window.open(data.pageUrl, ...POPUP);
      // Measure the timeout from opening the login window, independent of re-renders.
      const startedAt = Date.now();
      const timer = setInterval(() => pollLogin(data.state, region, startedAt, timer), POLL_MS);
      pollRef.current = timer;
    } catch (err) {
      setLoginError(err.message);
    } finally {
      setLoginBusy(false);
    }
  };

  const browserLogin = (
    <section className="flex flex-col gap-2 border-t border-dd-border-subtle pt-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <p className="flex items-center gap-1.5 text-[13px] font-semibold text-dd-text">
          <span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none text-dd-accent">login</span>
          Browser Login
        </p>
        <span className="text-xs text-dd-muted">No Desktop required</span>
      </div>
      {loginPageUrl ? (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p role="status" aria-live="polite" className="text-xs text-dd-muted">Waiting for login...</p>
          <Button variant="ghost" size="sm" onClick={() => window.open(loginPageUrl, ...POPUP)}>Reopen login window</Button>
        </div>
      ) : pickCluster ? (
        <fieldset className="flex min-w-0 flex-col gap-1">
          <legend className="mb-1 text-xs text-dd-muted">Select your Xiaomi account region to sign in.</legend>
          <ClusterOptions onSelect={startLogin} />
          <Button size="sm" variant="ghost" className="self-start" onClick={() => setPickCluster(false)}>Back</Button>
        </fieldset>
      ) : (
        <Button size="sm" variant={phase === "found" && detected ? "secondary" : "primary"} className="self-start" loading={loginBusy} onClick={() => setPickCluster(true)}>
          Choose cluster & sign in
        </Button>
      )}
      {loginError ? <p role="alert" className="text-xs text-dd-danger">{loginError}</p> : null}
    </section>
  );

  const busy = phase === "detecting" || phase === "importing";

  return (
    <Modal
      surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2"
      open
      title="Connect Xiaomi MiMo"
      subtitle="Link a Xiaomi account to use its weekly MiMo quota."
      onClose={onClose}
      pending={phase === "importing"}
      closeOnEscape={phase !== "importing"}
      closeOnOverlay={phase !== "importing"}
    >
      <div className="flex flex-col gap-3">
        {busy ? (
          <div role="status" aria-live="polite" className="py-3 text-center">
            <span aria-hidden="true" className="material-symbols-outlined animate-spin text-[24px] leading-none text-dd-accent">progress_activity</span>
            <p className="mt-3 text-sm text-dd-muted">{phase === "importing" ? "Connecting..." : "Reading local MiMo Desktop credentials..."}</p>
          </div>
        ) : (
          <>
            {phase === "found" && detected ? (
              <section className="flex flex-col gap-3">
                <div className="flex items-start gap-2 text-[13px] text-dd-success">
                  <span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none">check_circle</span>
                  <div>
                    <p className="font-medium">Xiaomi MiMo Desktop credentials found!</p>
                    <p className="mt-0.5 break-all text-xs text-dd-muted">UID: {detected.uid || "—"}</p>
                  </div>
                </div>
                {error ? <p role="alert" className="break-words text-[13px] text-dd-danger">{error}</p> : null}
                <Button size="sm" variant="primary" className="self-start" onClick={importLocal}>Connect with local credentials</Button>
              </section>
            ) : (
              <p className="text-[13px] text-dd-muted">No local Desktop credentials found</p>
            )}
            {browserLogin}
            <div className="flex justify-end">
              <Button size="sm" variant="ghost" onClick={onClose}>Cancel</Button>
            </div>
          </>
        )}
      </div>
    </Modal>
  );
}

XiaomiMimoAuthModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired,
};
