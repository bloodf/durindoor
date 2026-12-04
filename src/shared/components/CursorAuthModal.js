"use client";

import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";

import { useState, useEffect, useRef } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import api from "@/shared/utils/api.js";

/** Replies that must be JSON: empty, 204/205 and malformed bodies reject instead of reading as null. */
const STRICT_JSON = { strictJson: true, parseEmptyJson: true };

/**
 * Return the body of a non-OK reply so each call site keeps its own status handling.
 * The shared client sets `body` on HTTP errors only; network and parse errors are rethrown.
 */
function httpErrorBody(err) {
  if (!err || !Object.hasOwn(err, "body")) throw err;
  return err.body;
}

/**
 * Cursor Auth Modal
 * Auto-detect and import token from Cursor IDE's local SQLite database
 */
export default function CursorAuthModal({ isOpen, onSuccess, onClose }) {
  const uiV5 = useUiV5();
  const [accessToken, setAccessToken] = useState("");
  const [machineId, setMachineId] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const loginSessionRef = useRef(null);
  const [error, setError] = useState(null);
  const [autoDetectError, setAutoDetectError] = useState(null);
  const [importing, setImporting] = useState(false);
  const [autoDetecting, setAutoDetecting] = useState(false);
  const [autoDetected, setAutoDetected] = useState(false);
  const [windowsManual, setWindowsManual] = useState(false);

  const runAutoDetect = async () => {
    setAutoDetecting(true);
    setAutoDetectError(null);
    setAutoDetected(false);
    setWindowsManual(false);

    try {
      // Hosted mode is opt-in: only an explicit `hosted: true` disables
      // auto-import here. The server guard still rejects it when hosted.
      // A non-OK reply is not read and a malformed one is null; network failures reject.
      const mode = await api
        .get("/api/deployment-mode", { cache: "no-store", defaultHeaders: false, skipErrorBody: true })
        .catch(httpErrorBody);
      if (mode?.hosted === true) {
        setAutoDetectError("Auto-import is local-only. Enter your access token and machine ID below.");
        return;
      }
      // The route's JSON is rendered whatever the status.
      const data = await api
        .get("/api/oauth/cursor/auto-import", { ...STRICT_JSON, defaultHeaders: false })
        .catch(httpErrorBody);

      if (data.found) {
        setAccessToken(data.accessToken);
        setMachineId(data.machineId);
        if (data.refreshToken) setRefreshToken(data.refreshToken);
        setAutoDetected(true);
      } else if (data.windowsManual) {
        setWindowsManual(true);
      } else {
        setAutoDetectError(data.error || "Could not auto-detect tokens");
      }
    } catch (err) {
      setAutoDetectError("Failed to auto-detect tokens");
    } finally {
      setAutoDetecting(false);
    }
  };

  // Auto-detect tokens when the modal opens, and clear the typed credential when
  // it closes. Without the reset the access token and machine ID survived a
  // cancel and were still populated the next time the modal was opened — a
  // credential left sitting in a form field, visible to anyone who reopens it.
  useEffect(() => {
    if (!isOpen) {
      const sessionId = loginSessionRef.current;
      loginSessionRef.current = null;
      if (sessionId) {
        void api.post("/api/oauth/cursor/login/cancel", { sessionId }).catch(() => {});
      }
      setAccessToken("");
      setMachineId("");
      setRefreshToken("");
      setError(null);
      setAutoDetectError(null);
      setAutoDetected(false);
      setWindowsManual(false);
      return;
    }
    runAutoDetect();
  }, [isOpen]);

  const handleImportToken = async () => {
    if (!accessToken.trim()) {
      setError("Please enter an access token");
      return;
    }

    if (!machineId.trim()) {
      setError("Please enter a machine ID");
      return;
    }

    setImporting(true);
    setError(null);
    setAutoDetectError(null);

    try {
      await api
        .post("/api/oauth/cursor/import", {
          accessToken: accessToken.trim(),
          machineId: machineId.trim(),
          ...(refreshToken.trim() ? { refreshToken: refreshToken.trim() } : null),
        }, STRICT_JSON)
        .catch((err) => {
          throw new Error(httpErrorBody(err).error || "Import failed");
        });

      onSuccess?.();
      onClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  };

  const stopIdeLogin = async () => {
    const sessionId = loginSessionRef.current;
    loginSessionRef.current = null;
    if (!sessionId) return;
    await api.post("/api/oauth/cursor/login/cancel", { sessionId }).catch(() => {});
  };

  const startIdeLogin = async () => {
    setLoginBusy(true);
    setError(null);
    try {
      const startFailure = (body) => new Error(body.error || "Could not start Cursor login");
      // Bodyless POST. A non-OK reply fails even if it carries a session.
      const session = await api
        .post("/api/oauth/cursor/login/start", undefined, { ...STRICT_JSON, defaultHeaders: false })
        .catch((err) => {
          throw startFailure(httpErrorBody(err));
        });
      if (!session.sessionId || !session.loginUrl) throw startFailure(session);
      loginSessionRef.current = session.sessionId;
      window.open(session.loginUrl, "_blank", "noopener,noreferrer");
      const deadline = Date.now() + (session.expiresInSeconds || 60) * 1000;
      while (loginSessionRef.current === session.sessionId && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (loginSessionRef.current !== session.sessionId) return;
        // The poll outcome comes from the body, not the status.
        const body = await api
          .post("/api/oauth/cursor/login/poll", { sessionId: session.sessionId }, STRICT_JSON)
          .catch(httpErrorBody);
        if (body.status === "pending") continue;
        if (body.status === "ok" || body.success) {
          loginSessionRef.current = null;
          onSuccess?.();
          onClose();
          return;
        }
        throw new Error(body.error || "Cursor login did not finish");
      }
    } catch (err) {
      setError(err.message || "Cursor login failed");
    } finally {
      setLoginBusy(false);
    }
  };

  return (
    <Modal {...(uiV5 ? { surfaceClassName: "max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" } : {})} open={isOpen} title="Connect Cursor IDE" subtitle="Detect or paste tokens from Cursor IDE." onClose={onClose} pending={importing} closeOnEscape={!importing} closeOnOverlay={!importing}>
      <div className="flex flex-col gap-4">
        {autoDetecting ? <LoadingState title="Auto-detecting tokens…" message="Reading from Cursor IDE database" /> : <>
          {autoDetected ? <Notice tone="success" icon="check_circle" message="Tokens auto-detected from Cursor IDE successfully." /> : null}
          {windowsManual ? <div className="flex flex-col gap-2"><Notice tone="warning" icon="info" message="Could not read Cursor database automatically." /><p className="text-xs text-dd-muted">Make sure Cursor IDE has been opened at least once, then click <strong>Retry</strong>. If the problem persists, paste your tokens manually below.</p><Button variant="secondary" onClick={runAutoDetect}>Retry</Button></div> : null}
          {!autoDetected && !windowsManual && !autoDetectError ? <Notice tone="info" icon="info" message="Cursor IDE not detected. Please paste your tokens manually." /> : null}
          {autoDetectError ? <p role="alert" className="rounded-dd border border-dd-danger/30 bg-dd-danger/10 p-3 text-[13px] text-dd-danger">{autoDetectError}</p> : null}
          <Textarea label="Access Token" required value={accessToken} onChange={(event) => setAccessToken(event.target.value)} placeholder="Access token will be auto-filled..." rows={3} className="resize-none font-mono" error={error} />
          <Input label="Machine ID" required value={machineId} onChange={(event) => setMachineId(event.target.value)} placeholder="Machine ID will be auto-filled..." className="font-mono" />
          <Notice tone="warning" icon="info" message="Attaching a refresh token lets DurinDoor renew this session. Renewal may sign the source Cursor IDE out." />
          <Textarea label="Refresh Token (optional)" value={refreshToken} onChange={(event) => setRefreshToken(event.target.value)} placeholder="From cursorAuth/refreshToken. Leave empty to import the access token only." rows={2} className="resize-none font-mono" />
          <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
            <Button variant="ghost" onClick={() => { void stopIdeLogin(); onClose(); }} disabled={importing}>Cancel</Button>
            <Button variant="secondary" loading={loginBusy} onClick={() => { void startIdeLogin(); }}>Sign in with Cursor</Button>
            <Button variant="primary" loading={importing} disabled={!accessToken.trim() || !machineId.trim()} onClick={handleImportToken}>Import Token</Button>
          </div>
        </>}
      </div>
    </Modal>
  );
}

function Notice({ tone, icon, message }) {
  const tones = { info: "border-dd-info/30 bg-dd-info/10 text-dd-info", success: "border-dd-success/30 bg-dd-success/10 text-dd-success", warning: "border-dd-warning/30 bg-dd-warning/10 text-dd-warning" };
  return <div className={`flex gap-2 rounded-dd border p-3 text-[13px] ${tones[tone]}`}><span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none">{icon}</span><p>{message}</p></div>;
}

function LoadingState({ title, message }) {
  return <div role="status" aria-live="polite" className="py-8 text-center"><span aria-hidden="true" className="material-symbols-outlined animate-spin text-[32px] leading-none text-dd-accent">progress_activity</span><h3 className="mt-3 font-semibold text-dd-text">{title}</h3><p className="mt-1 text-xs text-dd-muted">{message}</p></div>;
}

CursorAuthModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired,
};
