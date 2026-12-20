"use client";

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

async function readAutoImport() {
  // Hosted mode is opt-in: only an explicit `hosted: true` disables
  // auto-import here. The server guard still rejects it when hosted.
  // A non-OK reply is not read and a malformed one is null; network failures reject.
  const mode = await api
    .get("/api/deployment-mode", { cache: "no-store", defaultHeaders: false, skipErrorBody: true })
    .catch(httpErrorBody);
  if (mode?.hosted === true) {
    return { error: "Auto-import is local-only. Enter your access token and machine ID below." };
  }
  // The route's JSON is rendered whatever the status.
  return api
    .get("/api/oauth/cursor/auto-import", { ...STRICT_JSON, defaultHeaders: false })
    .catch(httpErrorBody);
}

/**
 * Cursor Auth Modal
 * Auto-detect and import token from Cursor IDE's local SQLite database
 */
export default function CursorAuthModal({ isOpen, onSuccess, onClose }) {
  // Keep the existing cancel request tied to closing an active login.
  const loginSessionRef = useRef(null);
  useEffect(() => {
    if (isOpen) return;
    const sessionId = loginSessionRef.current;
    loginSessionRef.current = null;
    if (sessionId) {
      void api.post("/api/oauth/cursor/login/cancel", { sessionId }).catch(() => {});
    }
  }, [isOpen]);

  // Scope typed credentials and pending detection results to a single opening.
  return isOpen ? <CursorSession loginSessionRef={loginSessionRef} onSuccess={onSuccess} onClose={onClose} /> : null;
}

function CursorSession({ loginSessionRef, onSuccess, onClose }) {
  const [accessToken, setAccessToken] = useState("");
  const [machineId, setMachineId] = useState("");
  const [refreshToken, setRefreshToken] = useState("");
  const [loginBusy, setLoginBusy] = useState(false);
  const activeRef = useRef(false);
  const [error, setError] = useState(null);
  const [autoDetectError, setAutoDetectError] = useState(null);
  const [importing, setImporting] = useState(false);
  const [autoDetecting, setAutoDetecting] = useState(true);
  const [autoDetected, setAutoDetected] = useState(false);
  const [windowsManual, setWindowsManual] = useState(false);

  const runAutoDetect = () => {
    return readAutoImport().then((data) => {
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
    }).catch(() => {
      setAutoDetectError("Failed to auto-detect tokens");
    }).finally(() => setAutoDetecting(false));
  };

  const retryAutoDetect = () => {
    setAutoDetecting(true);
    setAutoDetectError(null);
    setAutoDetected(false);
    setWindowsManual(false);
    void runAutoDetect();
  };

  useEffect(() => {
    activeRef.current = true;
    void runAutoDetect();
    return () => {
      activeRef.current = false;
    };
  }, []);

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
      if (!activeRef.current) return;
      if (!session.sessionId || !session.loginUrl) throw startFailure(session);
      loginSessionRef.current = session.sessionId;
      window.open(session.loginUrl, "_blank", "noopener,noreferrer");
      const deadline = Date.now() + (session.expiresInSeconds || 60) * 1000;
      while (loginSessionRef.current === session.sessionId && Date.now() < deadline) {
        await new Promise((resolve) => setTimeout(resolve, 2000));
        if (!activeRef.current || loginSessionRef.current !== session.sessionId) return;
        // The poll outcome comes from the body, not the status.
        const body = await api
          .post("/api/oauth/cursor/login/poll", { sessionId: session.sessionId }, STRICT_JSON)
          .catch(httpErrorBody);
        if (!activeRef.current || loginSessionRef.current !== session.sessionId) return;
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
    <Modal surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" open title="Connect Cursor IDE" onClose={onClose} pending={importing} closeOnEscape={!importing} closeOnOverlay={!importing}>
      <div className="flex flex-col gap-3">
        {autoDetecting ? <LoadingState title="Auto-detecting tokens…" message="Reading from Cursor IDE database" /> : <>
          {autoDetected ? <Notice tone="success" icon="check_circle" message="Tokens auto-detected from Cursor IDE successfully." /> : null}
          {windowsManual && (
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-44 text-xs">
                <p className="font-medium text-dd-warning">Could not read Cursor database automatically.</p>
                <p className="text-dd-muted">Open Cursor IDE and retry, or paste your tokens below.</p>
              </div>
              <Button size="sm" variant="secondary" onClick={retryAutoDetect}>Retry</Button>
            </div>
          )}
          {!autoDetected && !windowsManual && !autoDetectError ? <Notice tone="info" icon="info" message="Cursor IDE not detected. Please paste your tokens manually." /> : null}
          {autoDetectError ? <p role="alert" className="break-words text-[13px] text-dd-danger">{autoDetectError}</p> : null}
          <Textarea label="Access Token" required value={accessToken} onChange={(event) => setAccessToken(event.target.value)} placeholder="Paste your Cursor access token" rows={2} className="resize-none font-mono" error={error} />
          <Input size="sm" label="Machine ID" required value={machineId} onChange={(event) => setMachineId(event.target.value)} placeholder="Paste your Cursor machine ID" className="font-mono" />
          {/* Auto-detection may have filled this field, so keep the renewal warning visible. */}
          <Notice tone="warning" icon="info" message="Attaching a refresh token lets DurinDoor renew this session. Renewal may sign the source Cursor IDE out." />
          <Textarea label="Refresh Token (optional)" value={refreshToken} onChange={(event) => setRefreshToken(event.target.value)} placeholder="From cursorAuth/refreshToken. Leave empty to import the access token only." rows={2} className="resize-none font-mono" />
          <div className="flex flex-wrap items-center justify-end gap-2">
            <Button size="sm" variant="secondary" className="mr-auto" loading={loginBusy} onClick={() => { void startIdeLogin(); }}>Sign in with Cursor</Button>
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => { void stopIdeLogin(); onClose(); }} disabled={importing}>Cancel</Button>
              <Button size="sm" variant="primary" loading={importing} disabled={!accessToken.trim() || !machineId.trim()} onClick={handleImportToken}>Import Token</Button>
            </div>
          </div>
        </>}
      </div>
    </Modal>
  );
}

function Notice({ tone, icon, message }) {
  const tones = { info: "border-dd-info/30 bg-dd-info/10 text-dd-info", success: "border-dd-success/30 bg-dd-success/10 text-dd-success", warning: "border-dd-warning/30 bg-dd-warning/10 text-dd-warning" };
  return <div className={`flex items-start gap-2 rounded-dd border px-2.5 py-2 text-xs ${tones[tone]}`}><span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none">{icon}</span><p>{message}</p></div>;
}

function LoadingState({ title, message }) {
  return <div role="status" aria-live="polite" className="py-3 text-center"><span aria-hidden="true" className="material-symbols-outlined animate-spin text-[24px] leading-none text-dd-accent">progress_activity</span><h3 className="mt-2 text-sm font-semibold text-dd-text">{title}</h3><p className="mt-1 text-xs text-dd-muted">{message}</p></div>;
}

CursorAuthModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired,
};
