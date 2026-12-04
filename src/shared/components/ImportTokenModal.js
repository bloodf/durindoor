"use client";

import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";

import { useState } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal";
import Button from "@/shared/ui/components/Button";
import Input from "@/shared/ui/components/Input";
import api from "@/shared/utils/api.js";

/** Failed imports keep the token in private state for retry; feedback never echoes remote errors. */
export default function ImportTokenModal({ isOpen, provider, providerInfo, onBrowserSignIn, onSuccess, onClose }) {
  const uiV5 = useUiV5();
  const [token, setToken] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState(null);

  const reset = () => {
    setToken("");
    setLoading(false);
    setError(null);
  };

  const handleClose = () => {
    reset();
    onClose();
  };

  const handleSubmit = async () => {
    if (!token.trim()) {
      setError("Token is required");
      return;
    }
    setLoading(true);
    setError(null);
    try {
      // A success must carry parseable JSON (null included): empty, 204/205 and malformed replies fail.
      // HTTP error bodies may echo the credential, so the rejection is discarded below.
      await api.post(`/api/oauth/${provider}/import-token`, { accessToken: token.trim() }, {
        strictSuccessJson: true,
        parseEmptyJson: true,
      });
      onSuccess?.();
      handleClose();
    } catch {
      setError("Import failed. Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <Modal {...(uiV5 ? { surfaceClassName: "max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" } : {})} open={isOpen} title={`Connect ${providerInfo?.name || provider}`} onClose={handleClose} size="sm">
      <div className="flex flex-col gap-5">
        <div className="flex items-start gap-3 rounded-dd border border-dd-border-subtle bg-dd-surface-2 p-3 text-dd-muted">
          <span className="material-symbols-outlined text-[20px]" aria-hidden="true">vpn_key</span>
          <p className="text-[13px] leading-relaxed">{provider === "devin-desktop" ?
            "Paste a Devin session token (devin-session-token$…) or an API key from an authenticated Devin session. Session tokens do not refresh; sign in again when one is rejected." :
            `Paste your ${providerInfo?.name || provider} access token to create a connection.`}</p>
        </div>
        <Input
          label="Access token"
          value={token}
          onChange={(e) => setToken(e.target.value)}
          placeholder="Paste token here"
          type="password"
          autoComplete="off"
          error={error || undefined}
        />
        <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
          <Button onClick={handleClose} variant="ghost">Cancel</Button>
          {onBrowserSignIn && <Button onClick={onBrowserSignIn} variant="secondary" disabled={loading}>Sign in with browser</Button>}
          <Button onClick={handleSubmit} variant="primary" disabled={!token.trim() || loading} loading={loading} icon="link">Connect</Button>
        </div>
      </div>
    </Modal>
  );
}

ImportTokenModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  provider: PropTypes.string.isRequired,
  providerInfo: PropTypes.object,
  onBrowserSignIn: PropTypes.func,
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired,
};
