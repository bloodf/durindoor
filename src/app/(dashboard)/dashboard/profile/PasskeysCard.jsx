"use client";

import { useEffect, useRef, useState } from "react";
import { Card, CardHeader, CardContent } from "@/shared/ui/components/Card.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import { post, patch, del } from "@/shared/utils/api.js";

export const passkeyCeremony = {
  async startRegistration(options) {
    // Literal import lets the bundler resolve the installed browser package.
    const browser = await import("@simplewebauthn/browser");
    return browser.startRegistration(options);
  },
};

const REQUEST_FAILED = "Passkey request failed. Please retry.";

// These endpoints answer with JSON on every status, so the body is parsed
// strictly on success and on failure. `parseEmptyJson` keeps a content-less
// 204/205 a parse failure instead of a silent null, and `strictJson` keeps a
// malformed body an error instead of an empty default.
const JSON_OPTIONS = { strictJson: true, parseEmptyJson: true };

// Only public credential metadata is retained. Reauthentication stays in memory
// for this dialog and uses the existing password/MFA API fields.
export default function PasskeysCard({ mfaEnabled = false }) {
  const summaryRef = useRef(null);
  const [state, setState] = useState(null);
  const [opened, setOpened] = useState(false);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [pending, setPending] = useState(false);
  const [action, setAction] = useState(null);
  const [name, setName] = useState("");
  const [currentPassword, setPassword] = useState("");
  const [mfaCode, setCode] = useState("");
  const [needsMfa, setNeedsMfa] = useState(mfaEnabled);
  const [retryAfter, setRetryAfter] = useState(0);

  useEffect(() => {
    if (!retryAfter) return;
    const timer = setTimeout(() => setRetryAfter(Math.max(0, retryAfter - 1)), 1000);
    return () => clearTimeout(timer);
  }, [retryAfter]);

  /**
   * A rejected request still carries its parsed payload. Reauthentication and
   * rate-limit hints are read from it before the module's own message is
   * raised, exactly as the previous inline fetch did.
   */
  function fail(error) {
    const data = error.body;
    if (data?.code === "REAUTH_REQUIRED") setNeedsMfa(data.mfaRequired === true);
    if (data?.retryAfter) setRetryAfter(Number(data.retryAfter));
    throw new Error(data?.error || REQUEST_FAILED);
  }

  /**
   * Raw read on purpose: the shared client omits the explicit GET method, and
   * this module's credential read is contracted to send it, so the read keeps
   * a direct fetch with the same parsed-body rules.
   */
  async function read(path, signal) {
    const res = await fetch(path, { method: "GET", signal });
    const data = await res.json();
    if (!res.ok) {
      const error = new Error(REQUEST_FAILED);
      error.status = res.status;
      error.body = data;
      throw error;
    }
    return data;
  }

  async function request(path, method = "GET", body, signal) {
    try {
      if (method === "GET") return await read(path, signal);
      if (method === "POST") return await post(path, body, { ...JSON_OPTIONS, signal });
      if (method === "PATCH") return await patch(path, body, { ...JSON_OPTIONS, signal });
      // The credential removal carries no body, so it keeps sending no JSON
      // content type, exactly as the previous inline fetch did.
      if (method === "DELETE") return await del(path, { ...JSON_OPTIONS, defaultHeaders: false, signal });
      throw new Error(`Unsupported passkey request method: ${method}`);
    } catch (error) {
      // A network failure or an unreadable body keeps its own message; only a
      // rejected response carries the parsed payload.
      if (!Object.hasOwn(error, "status")) throw error;
      fail(error);
    }
  }
  async function refresh(signal) {
    const data = await request("/api/auth/passkey/credentials", "GET", undefined, signal);
    if (!Array.isArray(data.passkeys) || data.maxPasskeys !== 20 ||
        !["off", "on", "only"].includes(data.passkeyMode) ||
        !["off", "on", "only"].includes(data.effectivePasskeyMode) ||
        ![null, "override", "sso", "no-remote-passkey"].includes(data.passkeyModeReason)) {
      throw new Error("Passkey management is unavailable on this server. Please retry after the server is updated.");
    }
    if (!signal?.aborted) setState({
      passkeyMode: data.passkeyMode,
      effectivePasskeyMode: data.effectivePasskeyMode,
      passkeyModeReason: data.passkeyModeReason,
      maxPasskeys: data.maxPasskeys,
      passkeys: data.passkeys.map(({ id, name, rpId, deviceType, backedUp, createdAt, lastUsedAt }) => ({ id, name, rpId, deviceType, backedUp, createdAt, lastUsedAt })),
    });
  }
  async function load() {
    if (pending) return;
    setOpened(true); setError(""); setPending(true);
    try { await refresh(); }
    catch (err) { setError(err.message || "Passkeys could not be loaded. Please retry."); }
    finally { setPending(false); }
  }

  function close() {
    if (pending) return;
    setAction(null); setPassword(""); setCode(""); setName(""); setError("");
  }
  function open(next) {
    setError(""); setMessage(""); setPassword(""); setCode("");
    setNeedsMfa(mfaEnabled); setName(next.passkey?.name || ""); setAction(next);
  }
  async function submit(event) {
    event.preventDefault();
    if (pending || retryAfter) return;
    setPending(true); setError(""); setMessage("");
    try {
      const reauth = { currentPassword };
      if (mfaCode) reauth.mfaCode = mfaCode;
      if (action.kind === "add") {
        if (!window.isSecureContext || !window.PublicKeyCredential) throw new Error("Passkeys require a supported browser and a secure connection.");
        const optionsJSON = await request("/api/auth/passkey/register/options", "POST", reauth);
        const response = await passkeyCeremony.startRegistration({ optionsJSON });
        const verification = { response };
        if (name.trim()) verification.name = name.trim();
        const verified = await request("/api/auth/passkey/register/verify", "POST", verification);
        if (verified.success !== true) throw new Error(verified.error || "Passkey registration was not completed. Please retry.");
      } else if (action.kind === "mode") {
        await request("/api/settings", "PATCH", { passkeyMode: action.mode, ...reauth });
      } else {
        await request(`/api/auth/passkey/credentials/${encodeURIComponent(action.passkey.id)}`, action.kind === "delete" ? "DELETE" : "PATCH", action.kind === "delete" ? undefined : { name: name.trim() });
      }
      const removed = action.kind === "delete";
      setPassword(""); setCode(""); setName(""); setAction(null);
      setMessage("Passkeys updated.");
      await refresh();
      if (removed) summaryRef.current?.focus();
    } catch (err) {
      setError(err.name === "NotAllowedError" ? "Passkey registration was cancelled or timed out. Please retry." : err.message || "Passkey request failed. Please retry.");
    } finally { setPending(false); }
  }
  const reauth = action && ["add", "mode"].includes(action.kind);
  return <Card padding={false}>
    <CardHeader icon="key" title="Passkeys" subtitle="Manage passwordless sign-in to this dashboard" />
    <CardContent className="flex flex-col gap-4" aria-busy={pending}>
      {error ? <p role="alert" className="text-xs text-dd-danger">{error}</p> : null}
      {message ? <p role="status" className="text-xs text-dd-muted">{message}</p> : null}
      {!opened ? <div><Button onClick={load}>Manage passkeys</Button></div> : !state ? <>
        <p role="status">{pending ? "Loading passkeys…" : "Passkeys could not be loaded."}</p>
        {!pending ? <div><Button onClick={load}>Retry</Button></div> : null}
      </> : <>
        <p ref={summaryRef} tabIndex={-1} className="text-[13px] text-dd-muted">Mode: {state.passkeyMode}. Effective mode: {state.effectivePasskeyMode}. {state.passkeyModeReason}</p>
        <p className="text-xs text-dd-muted">Only mode requires a remote passkey. The last remote passkey cannot be removed while it protects access. Local recovery and server policy may allow a password fallback.</p>
        {state.passkeys.length === 0 ? <p>No passkeys yet. Add a passkey to sign in with your device.</p> : <ul className="flex flex-col gap-4">{state.passkeys.map((passkey) => <li key={passkey.id} className="min-w-0 break-words border-b border-dd-border-subtle pb-3">
          <p className="font-medium">{passkey.name || "Unnamed passkey"}</p>
          <p className="text-xs text-dd-muted">{passkey.rpId} · {passkey.deviceType} · {passkey.backedUp ? "Backed up" : "Not backed up"}</p>
          <p className="text-xs text-dd-muted">Created: {new Date(passkey.createdAt).toLocaleString()}. Last used: {passkey.lastUsedAt ? new Date(passkey.lastUsedAt).toLocaleString() : "Never"}</p>
          <div className="mt-2 flex flex-wrap gap-2"><Button disabled={pending} onClick={() => open({ kind: "rename", passkey })} aria-label={`Rename ${passkey.name}`}>Rename</Button><Button variant="danger" disabled={pending} onClick={() => open({ kind: "delete", passkey })} aria-label={`Remove ${passkey.name}`}>Remove</Button></div>
        </li>)}</ul>}
        <p className="text-xs text-dd-muted">{state.passkeys.length} / {state.maxPasskeys} passkeys</p>
        <div><Button disabled={pending || state.passkeys.length >= state.maxPasskeys} onClick={() => open({ kind: "add" })}>Add passkey</Button></div>
        {state.passkeys.length >= state.maxPasskeys ? <p>Passkey limit reached. Remove one before adding another.</p> : null}
        <div className="flex flex-wrap gap-2" aria-label="Passkey mode">{["off", "on", "only"].map((mode) => <Button key={mode} disabled={pending || state.passkeyMode === mode} onClick={() => open({ kind: "mode", mode })}>Set mode {mode}</Button>)}</div>
      </>}
      {retryAfter > 0 ? <p role="status">Locked. Retry in {retryAfter}s.</p> : null}
    </CardContent>
    <Modal open={!!action} onClose={close} pending={pending} title={action?.kind === "delete" ? "Remove passkey" : action?.kind === "mode" ? `Set passkey mode ${action.mode}` : action?.kind === "rename" ? "Rename passkey" : "Add passkey"} size="sm">
      <form onSubmit={submit} className="flex flex-col gap-4">
        {action?.kind === "delete" ? <p>Remove {action.passkey.name}? This invalidates sessions using this passkey. The server protects the last remote passkey.</p> : null}
        {["add", "rename"].includes(action?.kind) ? <Input label="Passkey name" value={name} maxLength={100} onChange={(e) => setName(e.target.value)} required={action.kind === "rename"} /> : null}
        {reauth ? <><Input label="Current password" type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setPassword(e.target.value)} required /><Input label="Authentication or backup code" autoComplete="one-time-code" value={mfaCode} onChange={(e) => setCode(e.target.value)} required={needsMfa} /></> : null}
        {error ? <p role="alert" className="text-xs text-dd-danger">{error}</p> : null}
        <Button type="submit" variant={action?.kind === "delete" ? "danger" : "primary"} loading={pending} disabled={retryAfter > 0}>Confirm</Button>
        <Button type="button" disabled={pending} onClick={close}>Cancel</Button>
      </form>
    </Modal>
  </Card>;
}
