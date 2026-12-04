"use client";

import api from "@/shared/utils/api";

import { useEffect, useState } from "react";

// Cancelling a flow that does not exist changes nothing and sends no request,
// so it doubles as the "is the opt-in on?" probe: the flow answers
// `unknown_flow` only while DURINDOOR_UC_CONSUMER_SIGNIN=1.
const PROBE_FLOW_ID = "00000000-0000-4000-8000-000000000000";

/**
 * Email-code sign-in and cookie import for the UC (uncensored.com) consumer
 * session. Rendered only while the server reports the flow enabled; every call
 * goes to the authenticated dashboard routes, which re-check the opt-in and
 * the per-call consent. No live sign-in has been verified.
 */
export default function UcSignInPanel() {
  const [enabled, setEnabled] = useState(false);
  const [consent, setConsent] = useState(false);
  const [email, setEmail] = useState("");
  const [code, setCode] = useState("");
  const [flowId, setFlowId] = useState("");
  const [clientCookie, setClientCookie] = useState("");
  const [sid, setSid] = useState("");
  const [uid, setUid] = useState("");
  const [jar, setJar] = useState("{}");
  const [message, setMessage] = useState("No live sign-in has been verified.");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let active = true;
    api.post("/api/providers/uc/signin/cancel", { flowId: PROBE_FLOW_ID })
      .catch((error) => ({ body: error.body }))
      .then((data) => { if (active) setEnabled(data?.body?.kind === "unknown_flow"); });
    return () => { active = false; };
  }, []);

  async function run(action) {
    setBusy(true);
    try {
      const data = await action();
      return data;
    } catch (error) {
      setMessage(error.status ? error.body?.error || "UC sign-in failed" : "UC sign-in failed");
      return null;
    } finally { setBusy(false); }
  }

  async function start(event) {
    event.preventDefault();
    const data = await run(() => api.post("/api/providers/uc/signin/start", { email, consent }));
    if (!data) return;
    setFlowId(data.flowId);
    setCode("");
    setMessage(`Code sent. ${data.attemptsLeft} attempts, valid until ${new Date(data.expiresAt).toLocaleTimeString()}.`);
  }

  async function verify(event) {
    event.preventDefault();
    const data = await run(() => api.post("/api/providers/uc/signin/verify", { flowId, code }));
    if (!data) return;
    setFlowId("");
    setCode("");
    setMessage(`Signed in. Connection ${data.connectionId} saved.`);
  }

  async function cancel() {
    const data = await run(() => api.post("/api/providers/uc/signin/cancel", { flowId }));
    if (!data) return;
    setFlowId("");
    setCode("");
    setMessage("Sign-in cancelled.");
  }

  async function importCookies(event) {
    event.preventDefault();
    let cookies;
    try { cookies = JSON.parse(jar); } catch { setMessage("The cookie jar must be a JSON object."); return; }
    const data = await run(() => api.post("/api/providers/uc/cookies/import", { consent, fields: { ucClientCookie: clientCookie, ucSid: sid, ucUid: uid, ucCookies: cookies } }));
    if (!data) return;
    setClientCookie("");
    setSid("");
    setUid("");
    setJar("{}");
    setMessage(`Cookies imported. Connection ${data.connectionId} saved.`);
  }

  if (!enabled) return null;

  return <section className="flex flex-col gap-4">
    <h2>UC (uncensored.com) consumer sign-in</h2>
    <p>Opt-in and mock-verified only: no live uncensored.com account, mailbox or browser was used, and a signed-in connection serves no model until a service kind is registered for it. This is not the metered uc-direct gateway.</p>
    <label><input type="checkbox" checked={consent} onChange={(event) => setConsent(event.target.checked)} />I consent to sign in to uncensored.com with this server</label>
    <form onSubmit={start} className="flex flex-col gap-2">
      <label>Email<input type="email" value={email} maxLength={254} onChange={(event) => setEmail(event.target.value)} /></label>
      <button disabled={busy || !consent} type="submit">Send sign-in code</button>
    </form>
    {flowId ? <form onSubmit={verify} className="flex flex-col gap-2">
      <label>Six-digit code<input inputMode="numeric" value={code} maxLength={6} onChange={(event) => setCode(event.target.value)} /></label>
      <div><button disabled={busy} type="submit">Verify code</button><button disabled={busy} type="button" onClick={cancel}>Cancel</button></div>
    </form> : null}
    <form onSubmit={importCookies} className="flex flex-col gap-2">
      <h3>Import a session you signed in to yourself</h3>
      <label>__client cookie<input value={clientCookie} onChange={(event) => setClientCookie(event.target.value)} /></label>
      <label>Session id<input value={sid} onChange={(event) => setSid(event.target.value)} /></label>
      <label>User id<input value={uid} onChange={(event) => setUid(event.target.value)} /></label>
      <label>Cookie jar JSON<textarea value={jar} rows={6} onChange={(event) => setJar(event.target.value)} /></label>
      <button disabled={busy || !consent} type="submit">Import cookies</button>
    </form>
    <p role="status">{message}</p>
  </section>;
}
