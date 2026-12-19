"use client";

import { useState } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal";
import Button from "@/shared/ui/components/Button";
import Input from "@/shared/ui/components/Input";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import OAuthModal from "./OAuthModal";
import AuthMethodButton from "./AuthMethodButton.jsx";
import { isBrowser } from "../utils/typeChecks.js";
import api from "../utils/api.js";

const GITLAB_COM = "https://gitlab.com";

function getRedirectUri() {
  if (!isBrowser()) return "http://localhost/callback";
  const port = window.location.port || (window.location.protocol === "https:" ? "443" : "80");
  return `http://localhost:${port}/callback`;
}

/**
 * GitLab Duo Authentication Modal
 * Supports two modes:
 * - OAuth (PKCE): requires OAuth App Client ID (and optional Client Secret)
 * - PAT: requires Personal Access Token
 */
export default function GitLabAuthModal({
  isOpen,
  provider,
  providerInfo,
  onSuccess,
  onClose,
  proxyPools = [],
  proxyPoolsReady = false
}) {
  const providerId = provider || "gitlab";
  const [mode, setMode] = useState(null); // null | "oauth" | "pat"
  const [baseUrl, setBaseUrl] = useState(GITLAB_COM);
  const [clientId, setClientId] = useState("");
  const [clientSecret, setClientSecret] = useState("");
  const [pat, setPat] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);
  const [showOAuth, setShowOAuth] = useState(false);
  const [oauthMeta, setOauthMeta] = useState(null);

  const reset = () => {
    setMode(null);
    setBaseUrl(GITLAB_COM);
    setClientId("");
    setClientSecret("");
    setPat("");
    setError(null);
    setLoading(false);
    setShowOAuth(false);
    setOauthMeta(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleOAuthStart = () => {
    if (!clientId.trim()) {
      setError("Client ID is required");
      return;
    }
    setError(null);
    setOauthMeta({ baseUrl: baseUrl.trim() || GITLAB_COM, clientId: clientId.trim(), clientSecret: clientSecret.trim() });
    setShowOAuth(true);
  };

  const handlePATSubmit = async () => {
    if (!pat.trim()) {
      setError("Personal Access Token is required");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // strictJson + parseEmptyJson: an unreadable, empty or 204/205 reply is a failure, never a connection.
      await api.post(
        "/api/oauth/gitlab/pat",
        { provider: providerId, token: pat.trim(), baseUrl: baseUrl.trim() || GITLAB_COM },
        { strictJson: true, parseEmptyJson: true }
      ).catch((err) => {
        // Only HTTP rejections carry a status; network and parse errors keep their own message.
        if (err.status === undefined) throw err;
        // A JSON `null` error body still fails on this property read instead of gaining a default.
        throw new Error(err.body.error || "Authentication failed");
      });
      onSuccess?.();
      handleClose();
    } catch (err) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };
  if (!isOpen) return null;

  // Sub-modal for OAuth PKCE flow
  if (showOAuth && oauthMeta) {
    return (
      <OAuthModal
        isOpen
        provider={providerId}
        providerInfo={providerInfo}
        oauthMeta={oauthMeta}
        proxyPools={proxyPools}
        proxyPoolsReady={proxyPoolsReady}
        onSuccess={() => {onSuccess?.();handleClose();}}
        onClose={() => {setShowOAuth(false);setOauthMeta(null);}} />);


  }

  return (
    <Modal surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" open={isOpen} title="Connect GitLab Duo" onClose={handleClose} size="lg">
      <div className="flex flex-col gap-3">
        {!mode && (
          <div className="divide-y divide-dd-border-subtle">
            {[
              ["oauth", "lock_open", "OAuth app", "Use a GitLab application client ID."],
              ["pat", "key", "Personal access token", "Use a token with api, read_user and ai_features scopes."],
            ].map(([method, icon, name, description]) => (
              <AuthMethodButton
                key={method}
                icon={icon}
                title={name}
                description={description}
                onClick={() => setMode(method)}
              />
            ))}
          </div>
        )}

        {mode && (
          <Input size="sm" label="GitLab base URL" value={baseUrl} onChange={(e) => setBaseUrl(e.target.value)} placeholder={GITLAB_COM} />
        )}

        {mode === "oauth" && (
          <div className="flex flex-col gap-3">
            <Input size="sm" label="Client ID" value={clientId} onChange={(e) => setClientId(e.target.value)} placeholder="Your OAuth application client ID" />
            <Input size="sm"
              label="Client secret (optional for PKCE)"
              value={clientSecret}
              onChange={(e) => setClientSecret(e.target.value)}
              placeholder="Leave empty for public PKCE app"
              type="password"
              autoComplete="off"
            />
            <Disclosure title="Register an OAuth app" icon="help" summary="Redirect URI">
              <p className="text-xs text-dd-muted">
                In{" "}
                <a
                  href={`${baseUrl.trim() || GITLAB_COM}/-/profile/applications`}
                  target="_blank"
                  rel="noreferrer"
                  className="text-dd-accent underline outline-none focus-visible:shadow-dd-focus"
                >
                  GitLab applications
                </a>
                , create an app with this redirect URI.
              </p>
              <code className="mt-1 block select-all break-all font-mono text-xs text-dd-text">{getRedirectUri()}</code>
            </Disclosure>
            {error && <p className="text-xs text-dd-danger" role="alert">{error}</p>}
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button size="sm" onClick={() => {setMode(null);setError(null);}} variant="ghost">Back</Button>
              <Button size="sm" onClick={handleOAuthStart} variant="primary" disabled={!clientId.trim()} icon="lock_open">Authorize</Button>
            </div>
          </div>
        )}

        {mode === "pat" && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-dd-muted">
              In{" "}
              <a
                href={`${baseUrl.trim() || GITLAB_COM}/-/user_settings/personal_access_tokens`}
                target="_blank"
                rel="noreferrer"
                className="text-dd-accent underline outline-none focus-visible:shadow-dd-focus"
              >
                GitLab access tokens
              </a>
              , select the <code>api</code>, <code>read_user</code>, and <code>ai_features</code> scopes.
            </p>
            <Input size="sm"
              label="Personal access token"
              value={pat}
              onChange={(e) => setPat(e.target.value)}
              placeholder="glpat-****************"
              type="password"
              autoComplete="off"
              error={error || undefined}
            />
            <div className="flex flex-wrap items-center justify-end gap-2">
              <Button size="sm" onClick={() => {setMode(null);setError(null);}} variant="ghost">Back</Button>
              <Button size="sm" onClick={handlePATSubmit} variant="primary" disabled={!pat.trim() || loading} loading={loading} icon="key">Connect</Button>
            </div>
          </div>
        )}
      </div>
    </Modal>
  );
}

GitLabAuthModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  provider: PropTypes.string,
  providerInfo: PropTypes['shape']({ name: PropTypes.string }),
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired,
  proxyPools: PropTypes.arrayOf(PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    isActive: PropTypes.bool
  })),
  proxyPoolsReady: PropTypes.bool
};