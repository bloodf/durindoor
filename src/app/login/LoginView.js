"use client";

import { useEffect, useRef } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import { LoginBrand } from "./LoginBrand.js";
import GateScene from "@/shared/ui/v5/login/GateScene.jsx";
import "./signin.css";

export function LoginView({
  passkeyAvailable,
  handlePasskeyLogin,
  authMode,
  oidcConfigured,
  oidcLoginLabel,
  oidcAvailable,
  passwordAvailable,
  usingDefaultPassword,
  hasPassword,
  mustChange,
  passwordChangeProof,
  error,
  password,
  setPassword,
  newPassword,
  setNewPassword,
  loading,
  pending,
  errorSource = "password",
  retryAfter,
  resetHint,
  handleLogin,
  handleSetNewPassword,
  handleOidcLogin,
  mfaRequired,
  mfaCode,
  setMfaCode,
  handleMfaSubmit,
  onBackToPassword,
}) {
  const field = useRef(null);
  const alternative = useRef(null);
  const locked = retryAfter > 0;
  const passwordError = passwordAvailable && errorSource === "password" ? error : "";
  const updated = errorSource === "change" && !mustChange;
  const heading = mfaRequired ? "Verify your identity" : mustChange ? "Update your password" : "Welcome back";

  // Focus the new step or failed control once, without interrupting typing during a countdown.
  useEffect(() => {
    if (loading) return;
    const useAlternative = !mfaRequired && !mustChange &&
      (!passwordAvailable || (error && (errorSource === "passkey" || errorSource === "oidc")));
    const target = useAlternative ? alternative.current : field.current;
    target?.focus();
  }, [mfaRequired, mustChange, passwordAvailable, error, errorSource, loading]);

  return (
    <main className="v5-login v5-login-review v5-login-production">
      <section className="v5-login-scene" aria-label="DurinDoor gateway">
        <GateScene desktopOnly />
        <div className="v5-login-scene-caption"><p>Speak, friend, and enter.</p></div>
      </section>
      <div className="v5-login-form">
        <div className="v5-login-heading mb-5">
          <div className="mb-5"><LoginBrand /></div>
          <h1>{heading}</h1>
        </div>
        <div className="v5-login-fields flex flex-col gap-3">
          <span role="status" className="sr-only">
            {loading ? (mfaRequired ? "Verifying…" : mustChange ? "Updating password…" : "Signing in…") : ""}
          </span>
          {locked && !mustChange ? (
            <p role="timer" className="text-xs text-dd-warning">
              Locked. Retry in <span className="font-mono dd-tnum">{retryAfter}s</span>.
            </p>
          ) : null}
          {mfaRequired ? (
            <form aria-label="Sign in" onSubmit={handleMfaSubmit} className="flex flex-col gap-3">
              <Input
                id="mfa-code"
                type="text"
                inputMode="text"
                autoComplete="one-time-code"
                label="Authentication code"
                placeholder="Authenticator or backup code"
                value={mfaCode}
                onChange={(event) => setMfaCode(event.target.value)}
                error={error || undefined}
                required
                ref={field}
                readOnly={loading}
              />
              <p className="text-xs text-dd-muted">Lost your device? Enter one of your backup codes instead.</p>
              <Button type="submit" variant="primary" className="w-full" loading={loading} disabled={!mfaCode || retryAfter > 0}>
                Verify
              </Button>
              <Button type="button" variant="ghost" size="sm" disabled={loading} onClick={onBackToPassword}>
                Back to sign in
              </Button>
            </form>
          ) : mustChange && passwordChangeProof ? (
            <form aria-label="Sign in" onSubmit={handleSetNewPassword} className="flex flex-col gap-3">
              <Badge tone="warning" size="sm" icon="warning">Password update required</Badge>
              <p className="text-center text-[13px] text-dd-warning">Set a new password before accessing the dashboard remotely.</p>
              <Input
                id="new-password"
                type="password"
                label="New password"
                autoComplete="new-password"
                value={newPassword}
                onChange={(event) => setNewPassword(event.target.value)}
                error={error || undefined}
                required
                ref={field}
                readOnly={loading}
              />
              <Button type="submit" variant="primary" className="w-full" loading={loading} disabled={!newPassword}>Set password</Button>
            </form>
          ) : mustChange ? (
            <div role="alert" className="flex flex-col gap-3 text-center">
              <Badge tone="warning" size="sm" icon="warning" className="mx-auto">Default password</Badge>
              <p className="text-[13px] text-dd-warning">This dashboard is still using the default password. Sign in from the local machine to set a new password before remote access is allowed.</p>
            </div>
          ) : (
            <div className="flex flex-col gap-3">
              {error && !passwordError ? (
                <p role={updated ? "status" : "alert"} className={updated ? "text-sm text-dd-success" : "text-sm text-dd-danger"}>{error}</p>
              ) : null}
              {passwordAvailable ? (
                <form aria-label="Sign in" onSubmit={handleLogin} className="flex flex-col gap-3">
                  {!oidcConfigured && ["sso", "oidc", "both"].includes(authMode) ? (
                    <p className="text-center text-xs text-dd-warning">OIDC login is enabled, but the issuer/client fields are not configured yet. Password login is still available for recovery.</p>
                  ) : null}
                  <Input
                    id="dashboard-password"
                    type="password"
                    label="Password"
                    autoComplete="current-password"
                    value={password}
                    onChange={(event) => setPassword(event.target.value)}
                    error={passwordError || undefined}
                    required
                    ref={field}
                    readOnly={loading}
                  />
                  {resetHint ? (
                    <p className="text-xs text-dd-muted">Forgot password? Open <code className="rounded bg-dd-surface-2 px-1 text-dd-text">durindoor</code> CLI on the host → <b>Settings</b> → <b>Reset Password to Default</b>.</p>
                  ) : null}
                  <Button type="submit" variant="primary" className="w-full" loading={pending === "password"} disabled={loading || locked}>
                    Login
                  </Button>
                  {usingDefaultPassword ? (
                    <p className="mt-2 text-center text-xs text-dd-muted">The configured default password must be changed before remote access is allowed.</p>
                  ) : null}
                  {hasPassword === false ? (
                    <p className="text-center text-xs text-dd-warning">Security risk: no password set. You will be asked to set one when logging in remotely.</p>
                  ) : null}
                </form>
              ) : null}
              {passwordAvailable && (passkeyAvailable || oidcAvailable) ? (
                <div className="flex items-center gap-3 text-xs text-dd-muted" aria-hidden="true">
                  <span className="h-px grow bg-dd-border" />or<span className="h-px grow bg-dd-border" />
                </div>
              ) : null}
              {passkeyAvailable ? (
                <Button
                  ref={!oidcAvailable || errorSource === "passkey" ? alternative : undefined}
                  variant={passwordAvailable ? "secondary" : "primary"}
                  loading={pending === "passkey"}
                  disabled={loading || locked}
                  onClick={handlePasskeyLogin}
                >
                  Sign in with a passkey
                </Button>
              ) : null}
              {oidcAvailable ? (
                <Button
                  ref={!passkeyAvailable || errorSource !== "passkey" ? alternative : undefined}
                  variant={passwordAvailable || passkeyAvailable ? "secondary" : "primary"}
                  disabled={Boolean(pending)}
                  loading={pending === "oidc"}
                  onClick={handleOidcLogin}
                >
                  {oidcLoginLabel}
                </Button>
              ) : null}
              {!passwordAvailable && !oidcAvailable && !passkeyAvailable ? (
                <p role="alert" className="text-sm text-dd-warning">No sign-in method is available. Contact your administrator.</p>
              ) : null}
            </div>
          )}
        </div>
      </div>
    </main>
  );
}
