"use client";

import { useState, useEffect, useRef } from "react";
import { safeNextPath } from "@/lib/auth/safeNextPath";
import { post } from "../../shared/utils/api.js";
import { isBrowser } from "../../shared/utils/typeChecks.js";
import { LoginBrand } from "./LoginBrand.js";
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

// Bound the network steps independently so the passkey prompt keeps its own deadline.
const REQUEST_TIMEOUT = 30000;

async function submitCredentials(path, body) {
  const signal = AbortSignal.timeout(REQUEST_TIMEOUT);
  const res = await fetch(path, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    signal,
  });
  const data = await res.json().catch(() => ({}));
  // A timed-out response body must never fall through to the HTTP success branch.
  signal.throwIfAborted();
  return { res, data };
}

export default function LoginPage() {
  const [passkeyAvailable, setPasskeyAvailable] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [resetHint, setResetHint] = useState("");
  const [retryAfter, setRetryAfter] = useState(0);
  const [pending, setPending] = useState("");
  const inFlight = useRef("");
  const [errorSource, setErrorSource] = useState("oidc");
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
    const controller = new AbortController();
    let disposed = false;
    let timeoutId;
    async function checkAuth() {
      timeoutId = setTimeout(() => controller.abort(), 5000);
      const baseUrl = isBrowser() ? window.location.origin : "";
      const params = new URLSearchParams(window.location.search);
      const redirectPath = safeNextPath(params.get("next"));
      const oidcError = params.get("error");
      try {
        // Raw fetch: the 5s abort covers headers only. api.get cannot clear it before reading the body.
        const res = await fetch(`${baseUrl}/api/auth/status`, { signal: controller.signal });
        if (disposed) return;
        clearTimeout(timeoutId);
        timeoutId = setTimeout(() => controller.abort(), REQUEST_TIMEOUT);
        const data = await res.json();
        if (disposed) return;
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
        if (!disposed) setHasPassword(true);
      } finally {
        clearTimeout(timeoutId);
        if (!disposed) {
          setNextPath(redirectPath);
          if (oidcError && Object.prototype.hasOwnProperty.call(OIDC_LOGIN_ERRORS, oidcError)) {
            setError(OIDC_LOGIN_ERRORS[oidcError]);
          }
        }
      }
    }
    checkAuth();
    return () => {
      disposed = true;
      clearTimeout(timeoutId);
      controller.abort();
    };
  }, []);

  // A synchronous guard also covers two submits before React disables the controls.
  function begin(method) {
    if (inFlight.current || (method !== "oidc" && retryAfter > 0)) return false;
    inFlight.current = method;
    setPending(method);
    setErrorSource(method);
    setError("");
    setResetHint("");
    return true;
  }

  function finish() {
    inFlight.current = "";
    setPending("");
  }

  function redirectAfterLogin() {
    window.location.assign(loginDestination(nextPath));
    inFlight.current = "redirect";
    setPending("redirect");
  }

  function finishRequest() {
    if (inFlight.current !== "redirect") finish();
  }

  // Restore sign-in after a cancelled navigation or a back/forward cache restore.
  useEffect(() => {
    if (pending !== "oidc" && pending !== "redirect") return;
    const timer = setTimeout(finish, REQUEST_TIMEOUT);
    window.addEventListener("pageshow", finish);
    return () => {
      clearTimeout(timer);
      window.removeEventListener("pageshow", finish);
    };
  }, [pending]);

  const handlePasskeyLogin = async () => {
    if (!begin("passkey")) return;
    if (!window.isSecureContext || !window.PublicKeyCredential) {
      setError("Passkeys require a supported browser and a secure connection.");
      finishRequest();
      return;
    }
    try {
      /** JSON transport for both passkey steps. Empty or malformed bodies reject on every status. */
      const request = async (path, body) => {
        try {
          return await post(`/api/auth/passkey/login/${path}`, body, { strictJson: true, parseEmptyJson: true, signal: AbortSignal.timeout(REQUEST_TIMEOUT) });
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
        redirectAfterLogin();
      } else {
        setError(data.error || "Passkey sign-in was not completed. Please try again.");
      }
    } catch (err) {
      setError(err.name === "NotAllowedError" ? "Passkey sign-in was cancelled or timed out. Please try again." : err.message || "Passkey sign-in failed. Please try again.");
    } finally { finishRequest(); }
  };

  // The login, MFA and password-change posts stay on raw fetch. On a rejected status, a non-JSON body
  // keeps the fixed field error while a literal JSON null reports a generic failure; api.post returns
  // null for both.
  const handleLogin = async (e) => {
    e.preventDefault();
    if (!begin("password")) return;
    setMustChange(false);
    setPasswordChangeProof("");
    try {
      const { res, data } = await submitCredentials("/api/auth/login", { password });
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
      if (res.ok) { redirectAfterLogin(); return; }
      setError(data.error || "Invalid password");
      if (data.resetHint) setResetHint(data.resetHint);
      if (data.retryAfter) setRetryAfter(Number(data.retryAfter));
    } catch (err) {
      setError("An error occurred. Please try again.");
    } finally {
      finishRequest();
    }
  };

  // Login step 2: exchange a TOTP or backup code for the real session.
  const handleMfaSubmit = async (e) => {
    e.preventDefault();
    if (!begin("mfa")) return;
    try {
      const { res, data } = await submitCredentials("/api/auth/mfa/verify", { code: mfaCode });
      if (res.ok) { redirectAfterLogin(); return; }
      setError(data.error || "Invalid code");
      setMfaCode("");
      if (data.retryAfter) setRetryAfter(Number(data.retryAfter));
      // Pending window expired -- fall back to step 1 rather than stranding the user.
      if (res.status === 401 && /expired/i.test(data.error || "")) setMfaRequired(false);
    } catch (err) {
      setError("An error occurred. Please try again.");
    } finally {
      finishRequest();
    }
  };

  const handleSetNewPassword = async (e) => {
    e.preventDefault();
    if (!begin("change")) return;
    try {
      const { res, data } = await submitCredentials("/api/auth/change-password", { proof: passwordChangeProof, newPassword });
      if (data.reauthenticate) {
        setPassword(""); setNewPassword(""); setPasswordChangeProof(""); setMustChange(false);
        setError("Password updated. Please sign in with your new password.");
        return;
      }
      if (res.ok) { redirectAfterLogin(); return; }
      setError(data.error || "Failed to set password");
    } catch (err) {
      setError("An error occurred. Please try again.");
    } finally {
      finishRequest();
    }
  };

  const handleOidcLogin = () => {
    if (!begin("oidc")) return;
    try {
      window.location.href = (process.env.NEXT_PUBLIC_BASE_PATH || "") + "/api/auth/oidc/start";
    } catch {
      setError("An error occurred. Please try again.");
      finish();
    }
  };

  if (hasPassword === null) {
    return (
      <main className="flex min-h-screen items-center justify-center bg-dd-bg p-4" role="status" aria-live="polite">
        <div className="flex flex-col items-center gap-3">
          <LoginBrand />
          <span aria-hidden="true" className="material-symbols-outlined mx-auto block motion-safe:animate-spin text-[24px] text-dd-accent">progress_activity</span>
          <p className="text-[13px] text-dd-muted">Checking sign-in…</p>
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
      pending={pending}
      errorSource={errorSource}
      loading={Boolean(pending)}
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
