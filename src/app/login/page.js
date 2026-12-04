"use client";

import { useState, useEffect } from "react";
import { safeNextPath } from "@/lib/auth/safeNextPath";
import { post } from "../../shared/utils/api.js";
import { isBrowser } from "../../shared/utils/typeChecks.js";
import { LoginView } from "./LoginView.js";

export const passkeyCeremony = {
  async startAuthentication(options) {
    // Literal import lets the bundler resolve the installed browser package.
    const browser = await import("@simplewebauthn/browser");
    return browser.startAuthentication(options);
  },
};

function loginDestination(path) {
  const basePath = process.env.NEXT_PUBLIC_BASE_PATH || "";
  return basePath && (path === basePath || path.startsWith(`${basePath}/`) || path.startsWith(`${basePath}?`)) ? path : basePath + path;
}

// Login-page copy for OIDC callback/start refusals (#2195).
const OIDC_LOGIN_ERRORS = Object.freeze({
  oidc_allowlist_empty:
    "OIDC sign-in is refused because no identity is allowlisted. Set oidcAllowedSubjects, oidcAllowedEmails or " +
    "oidcAllowedDomains under Profile > OIDC (sign in with a password, open the dashboard from loopback, " +
    "or use the CLI token).",
  oidc_not_allowed:
    "This OIDC identity is not on the allowlist. Ask an operator to add your subject, verified email or domain.",
});

export default function LoginPage() {
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [resetHint, setResetHint] = useState("");
  const [retryAfter, setRetryAfter] = useState(0);
  const [loading, setLoading] = useState(false);
  const [hasPassword, setHasPassword] = useState(null);
  const [usingDefaultPassword, setUsingDefaultPassword] = useState(false);
  const [authMode, setAuthMode] = useState("password");
  const [passwordAvailable, setPasswordAvailable] = useState(true);
  const [oidcAvailable, setOidcAvailable] = useState(false);
  const [oidcConfigured, setOidcConfigured] = useState(false);
  const [oidcLoginLabel, setOidcLoginLabel] = useState("Sign in with OIDC");
  const [mustChange, setMustChange] = useState(false);
  const [passwordChangeProof, setPasswordChangeProof] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [nextPath, setNextPath] = useState("/dashboard");
  const [mfaRequired, setMfaRequired] = useState(false);
  const [mfaCode, setMfaCode] = useState("");

  useEffect(() => {
    if (retryAfter <= 0) return undefined;
    const id = setInterval(() => setRetryAfter((s) => (s > 0 ? s - 1 : 0)), 1000);
    return () => clearInterval(id);
  }, [retryAfter]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    setNextPath(safeNextPath(params.get("next")));
    const oidcError = params.get("error");
    if (oidcError && Object.prototype.hasOwnProperty.call(OIDC_LOGIN_ERRORS, oidcError)) {
      setError(OIDC_LOGIN_ERRORS[oidcError]);
    }
  }, []);

  useEffect(() => {
    async function checkAuth() {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 5000);
      const baseUrl = isBrowser() ? window.location.origin : "";
      const redirectPath = safeNextPath(new URLSearchParams(window.location.search).get("next"));
      try {
        // Raw fetch: the 5s abort covers headers only. api.get cannot clear it before reading the body.
        const res = await fetch(`${baseUrl}/api/auth/status`, { signal: controller.signal });
        clearTimeout(timeoutId);
        const data = await res.json();
        if (data.authenticated === true || data.requireLogin === false) {
          window.location.assign(loginDestination(redirectPath));
          return;
        }
        setHasPassword(!!data.hasPassword);
        setUsingDefaultPassword(data.usingDefaultPassword === true && data.passwordAvailable === true);
        setAuthMode(data.authMode || "password");
        setPasswordAvailable(data.passwordAvailable === true && data.passwordLoginAllowed !== false);
        setPasskeyAvailable(data.passkeyAvailable === true && data.passkeyMode !== "off");
        setOidcAvailable(data.oidcAvailable === true);
        setOidcConfigured(data.oidcConfigured === true);
        setOidcLoginLabel(data.oidcLoginLabel || "Sign in with OIDC");
      } catch (err) {
        clearTimeout(timeoutId);
        setHasPassword(true);
      }
    }
    checkAuth();
  }, []);

  const handlePasskeyLogin = async () => {
    if (loading || retryAfter > 0) return;
    setError("");
    if (!window.isSecureContext || !window.PublicKeyCredential) {
      setError("Passkeys require a supported browser and a secure connection.");
      return;
    }
    setLoading(true);
    try {
      /** JSON transport for both passkey steps. Empty or malformed bodies reject on every status. */
      const request = async (path, body) => {
        try {
          return await post(`/api/auth/passkey/login/${path}`, body, { strictJson: true, parseEmptyJson: true });
        } catch (err) {
          // Network and parse failures carry no HTTP status.
          if (err?.status === undefined) throw err;
          const data = err.body;
          if (data.retryAfter) setRetryAfter(Number(data.retryAfter));
          throw new Error(data.error || "Passkey sign-in failed. Please try again.");
        }
      };
      const optionsJSON = await request("options", {});
      const response = await passkeyCeremony.startAuthentication({ optionsJSON });
      const data = await request("verify", { response });
      if (data.mfaRequired) {
        setPassword(""); setMfaCode(""); setMfaRequired(true);
      } else if (data.success === true) {
        window.location.assign(loginDestination(nextPath));
      } else {
        setError(data.error || "Passkey sign-in was not completed. Please try again.");
      }
    } catch (err) {
      setError(err.name === "NotAllowedError" ? "Passkey sign-in was cancelled or timed out. Please try again." : err.message || "Passkey sign-in failed. Please try again.");
    } finally { setLoading(false); }
  };

  // The login, MFA and password-change posts stay on raw fetch. On a rejected status, a non-JSON body
  // keeps the fixed field error while a literal JSON null reports a generic failure; api.post returns
  // null for both.
  const handleLogin = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    setResetHint("");
    setMustChange(false);
    setPasswordChangeProof("");
    try {
      const res = await fetch("/api/auth/login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ password }) });
      const data = await res.json().catch(() => ({}));
      if (data.mustChangePassword) {
        if (data.requiresPasswordChange && data.proof) setPasswordChangeProof(data.proof);
        setMustChange(true);
        return;
      }
      // Password accepted but a second factor is still owed -- no session yet.
      if (data.mfaRequired) {
        setMfaRequired(true);
        setPassword("");
        return;
      }
      if (res.ok) { window.location.assign(loginDestination(nextPath)); return; }
      setError(data.error || "Invalid password");
      if (data.resetHint) setResetHint(data.resetHint);
      if (data.retryAfter) setRetryAfter(Number(data.retryAfter));
    } catch (err) {
      setError("An error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  // Login step 2: exchange a TOTP or backup code for the real session.
  const handleMfaSubmit = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/mfa/verify", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ code: mfaCode }) });
      const data = await res.json().catch(() => ({}));
      if (res.ok) { window.location.assign(loginDestination(nextPath)); return; }
      setError(data.error || "Invalid code");
      setMfaCode("");
      if (data.retryAfter) setRetryAfter(Number(data.retryAfter));
      // Pending window expired -- fall back to step 1 rather than stranding the user.
      if (res.status === 401 && /expired/i.test(data.error || "")) setMfaRequired(false);
    } catch (err) {
      setError("An error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleSetNewPassword = async (e) => {
    e.preventDefault();
    setLoading(true);
    setError("");
    try {
      const res = await fetch("/api/auth/change-password", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ proof: passwordChangeProof, newPassword }) });
      const data = await res.json().catch(() => ({}));
      if (data.reauthenticate) {
        setPassword(""); setNewPassword(""); setPasswordChangeProof(""); setMustChange(false);
        setError("Password updated. Please sign in with your new password.");
        return;
      }
      if (res.ok) { window.location.assign(loginDestination(nextPath)); return; }
      setError(data.error || "Failed to set password");
    } catch (err) {
      setError("An error occurred. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  const handleOidcLogin = () => { window.location.href = (process.env.NEXT_PUBLIC_BASE_PATH || "") + "/api/auth/oidc/start"; };

  if (hasPassword === null) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-dd-bg p-4" role="status" aria-live="polite">
        <div className="text-center">
          <span aria-hidden="true" className="material-symbols-outlined mx-auto block animate-spin text-[32px] text-dd-accent">progress_activity</span>
          <p className="mt-4 text-[13px] text-dd-muted">Loading…</p>
        </div>
      </main>
    );
  }

  return (
    <LoginView
      passkeyAvailable={passkeyAvailable}
      handlePasskeyLogin={handlePasskeyLogin}
      authMode={authMode}
      oidcConfigured={oidcConfigured}
      oidcLoginLabel={oidcLoginLabel}
      oidcAvailable={oidcAvailable}
      passwordAvailable={passwordAvailable}
      usingDefaultPassword={usingDefaultPassword}
      hasPassword={hasPassword}
      mustChange={mustChange}
      passwordChangeProof={passwordChangeProof}
      error={error}
      password={password}
      setPassword={setPassword}
      newPassword={newPassword}
      setNewPassword={setNewPassword}
      loading={loading}
      retryAfter={retryAfter}
      resetHint={resetHint}
      handleLogin={handleLogin}
      handleSetNewPassword={handleSetNewPassword}
      handleOidcLogin={handleOidcLogin}
      mfaRequired={mfaRequired}
      mfaCode={mfaCode}
      setMfaCode={setMfaCode}
      handleMfaSubmit={handleMfaSubmit}
      onBackToPassword={() => { setMfaRequired(false); setMfaCode(""); setError(""); }}
    />
  );
}
