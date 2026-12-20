"use client";

import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import { get, post } from "@/shared/utils/api.js";

const API = "/api/providers/web-login";

/**
 * Same-origin JSON transport for the web-login dashboard endpoints.
 *
 * `status` stays a bare read: no JSON content type is advertised and the
 * response is never cached. Every other action is a JSON POST, and `cancel`
 * keeps `keepalive` so the session cookie is released even while the page
 * unloads.
 *
 * `strictJson` with `parseEmptyJson` keeps the previous `response.json()`
 * contract: a malformed or empty body still raises the parse error instead of
 * degrading into a null result, and a valid JSON `null` body still surfaces as
 * `null` rather than as an empty default.
 *
 * HTTP failures keep the shared client's structured status and parsed body, and
 * reuse this module's own label when the payload carries no `error` field.
 */
async function request(action, provider, extra = {}) {
  const url = `${API}/${action}`;
  try {
    if (action === "status") {
      return await get(url, {
        cache: "no-store",
        defaultHeaders: false,
        strictJson: true,
        parseEmptyJson: true,
      });
    }
    return await post(url, { provider, ...extra }, {
      keepalive: action === "cancel",
      strictJson: true,
      parseEmptyJson: true,
    });
  } catch (err) {
    // The shared client labels HTTP failures with the response status text.
    // This module always surfaced the payload's `error` field instead, or its
    // own fixed label when the payload had none. A JSON `null` payload still
    // raises here while reading `error`, exactly as this call used to.
    if (err instanceof Error && "body" in err && "status" in err) {
      err.message = err.body.error || "Web login request failed.";
    }
    throw err;
  }
}

function isolatedPageUrl(value) {
  const url = new URL(value);
  const dashboard = new URL(window.location.href);
  if (!["https:", "http:"].includes(url.protocol) || url.hostname === dashboard.hostname || url.username || url.password) {
    throw new Error("Login requires a separate, configured hostname. Use manual cookie paste instead.");
  }
  return url.href;
}

export default function WebLoginModal({ isOpen, provider, providerName, initialName = "", onSuccess, onClose }) {
  // Keep cancellation ordering across openings, but seed a fresh form only once per session.
  const sessionRef = useRef(null);
  return isOpen ? (
    <WebLoginSession key={provider} sessionRef={sessionRef} provider={provider} providerName={providerName}
      initialName={initialName} onSuccess={onSuccess} onClose={onClose} />
  ) : null;
}

function WebLoginSession({ sessionRef, provider, providerName, initialName, onSuccess, onClose }) {
  const [pageUrl, setPageUrl] = useState(null);
  const [name, setName] = useState(initialName);
  const [captured, setCaptured] = useState([]);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [popupBusy, setPopupBusy] = useState(false);
  const onCloseRef = useRef(onClose);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    const previous = sessionRef.current;
    const session = { active: true, started: false, finished: false, timer: null, popup: null };
    sessionRef.current = session;
    const cancel = () => request("cancel", provider).catch(() => {});
    const poll = async () => {
      try {
        const status = await request("status", provider);
        if (!session.active || session.finished) return;
        if (status.provider !== provider) throw new Error("Login session changed. Close and start again.");
        setCaptured(status.captured || []);
        setReady(status.ready === true);
        setError("");
      } catch (err) {
        if (!session.active || session.finished) return;
        setReady(false);
        setError(err.message);
      }
      if (session.active && !session.finished) session.timer = setTimeout(poll, 2000);
    };
    // A rapid close/reopen must finish cancelling the old session before start
    // replaces the operator's session cookie (also covers StrictMode remounts).
    session.startPromise = Promise.resolve(previous?.cleanupPromise).then(() => {
      if (session.active) return request("start", provider);
    }).then((data) => {
      if (!data) return;
      session.started = true;
      if (!session.active) return;
      setPageUrl(isolatedPageUrl(data.pageUrl));
      session.timer = setTimeout(poll, 2000);
    }).catch((err) => {
      if (session.active) setError(err.message);
    });
    const dispose = () => {
      if (!session.active) return;
      session.active = false;
      clearTimeout(session.timer);
      session.popup?.close();
      session.cleanupPromise = session.startPromise.then(() => {
        if (session.started && !session.finished) return cancel();
      });
    };
    const restore = (event) => {
      // BFCache preserves React state, but pagehide already cancelled authority.
      // Return to manual entry rather than showing a stale, inactive login.
      if (event.persisted && !session.active) onCloseRef.current();
    };
    window.addEventListener("pagehide", dispose);
    window.addEventListener("pageshow", restore);
    return () => {
      window.removeEventListener("pagehide", dispose);
      window.removeEventListener("pageshow", restore);
      dispose();
    };
  }, [provider, sessionRef]);

  const openPopup = async () => {
    const session = sessionRef.current;
    // Preopen from the gesture, then sever the opener before any remote document
    // loads. Opening with the noopener feature directly returns no usable handle.
    const popup = window.open("about:blank", "_blank", "popup,width=600,height=760");
    if (!popup) {
      setError("Popup blocked. Allow popups for this dashboard or use manual cookie paste.");
      return;
    }
    popup.opener = null;
    const referrer = popup.document.createElement("meta");
    referrer.name = "referrer";
    referrer.content = "no-referrer";
    popup.document.head.appendChild(referrer);
    session.popup?.close();
    session.popup = popup;
    setPopupBusy(true);
    setError("");
    try {
      const data = await request("popup", provider);
      if (!session.active) return popup.close();
      popup.location.replace(isolatedPageUrl(data.pageUrl));
    } catch (err) {
      popup.close();
      if (session.active) setError(err.message);
    } finally {
      if (session.active) setPopupBusy(false);
    }
  };

  const save = async () => {
    if (!ready || !name.trim() || saving) return;
    const session = sessionRef.current;
    setSaving(true);
    setError("");
    try {
      const connection = await request("finish", provider, { name: name.trim() });
      session.finished = true;
      clearTimeout(session.timer);
      if (session.active) {
        onSuccess?.(connection);
        onClose();
      }
    } catch (err) {
      if (session.active) setError(err.message);
    } finally {
      if (session.active) setSaving(false);
    }
  };

  return (
    <Modal surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" open title={`Sign in to ${providerName || provider}`} size="xl" onClose={onClose} pending={saving}
      footer={<><Button size="sm" variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button><Button size="sm" variant="primary" onClick={save} loading={saving} disabled={!ready || !name.trim() || saving}>Save connection</Button></>}>
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap items-end gap-2">
          <div className="min-w-0 flex-1 basis-48">
            <Input size="sm" label="Connection name" value={name} onChange={(event) => setName(event.target.value)} disabled={saving} />
          </div>
          <Button size="sm" variant="secondary" onClick={openPopup} disabled={!pageUrl || popupBusy || saving} loading={popupBusy}>Open in popup</Button>
        </div>
        <p className="text-xs text-dd-muted">Sign in on the isolated page below. If it won’t load, open a popup or cancel and paste the cookie manually.</p>
        {error ? <p role="alert" className="break-words text-[13px] text-dd-danger">{error}</p> : null}
        <p role="status" className="break-words text-xs text-dd-muted">
          <strong className={ready ? "text-dd-success" : "text-dd-text"}>{ready ? "Ready to save." : pageUrl ? "Waiting for sign-in…" : "Starting login…"}</strong>{" "}
          Captured cookies: {captured.length ? captured.join(", ") : "none"}
        </p>
        {pageUrl ? <iframe title={`${providerName || provider} login`} src={pageUrl} sandbox="allow-forms allow-scripts allow-same-origin allow-popups" referrerPolicy="no-referrer" className="h-[55dvh] min-h-60 w-full rounded-dd-lg border border-dd-border bg-white" /> : null}
      </div>
    </Modal>
  );
}

WebLoginModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  provider: PropTypes.string.isRequired,
  providerName: PropTypes.string,
  initialName: PropTypes.string,
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired,
};
