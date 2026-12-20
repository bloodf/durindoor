"use client";

import { useState } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import api from "@/shared/utils/api";
import AuthMethodButton from "./AuthMethodButton.jsx";

/**
 * Kiro Auth Method Selection Modal
 * Auto-detects token from AWS SSO cache or allows manual import
 */
function Notice({ tone, icon, message }) {
  const tones = { info: "border-dd-info/30 bg-dd-info/10 text-dd-info", success: "border-dd-success/30 bg-dd-success/10 text-dd-success", warning: "border-dd-warning/30 bg-dd-warning/10 text-dd-warning" };
  return <div className={`flex items-start gap-2 rounded-dd border px-2.5 py-2 text-xs ${tones[tone]}`}><span aria-hidden="true" className="material-symbols-outlined text-[18px] leading-none">{icon}</span><p className="min-w-0 break-words">{message}</p></div>;
}

function LoadingState({ title, message }) {
  return <div role="status" aria-live="polite" className="py-3 text-center"><span aria-hidden="true" className="material-symbols-outlined animate-spin text-[24px] leading-none text-dd-accent">progress_activity</span><h3 className="mt-2 text-sm font-semibold text-dd-text">{title}</h3><p className="mt-1 text-xs text-dd-muted">{message}</p></div>;
}
// Amazon Q shares Kiro's AWS device login; the Kiro-only import, API-key and
// social paths create Kiro connections, so they are hidden for it.
const DEVICE_METHODS = new Set(["builder-id", "idc"]);

/**
 * The import writes answer with a JSON body the operator never reads, but an
 * unreadable, empty or 204/205 reply must stay a failure instead of a silent
 * connection, so the body is parsed strictly.
 */
const WRITE_OPTIONS = { strictJson: true, parseEmptyJson: true };

/**
 * The auto-import probe answers with the payload the operator reads, and that
 * payload was rendered whatever the HTTP status was. The shared client rejects
 * a non-OK reply, so the structured body is read back out of that rejection; a
 * transport or parse failure carries no body and stays a detection failure.
 */
async function readAutoImport() {
  try {
    // A bare same-origin read: no JSON Content-Type, like the old call.
    return await api.get("/api/oauth/kiro/auto-import", { defaultHeaders: false, strictJson: true, parseEmptyJson: true });
  } catch (err) {
    if (!Object.hasOwn(err, "status") || err.body === null || err.body === undefined) throw err;
    return err.body;
  }
}

/**
 * One import write: a rejected reply reports the server's own message under a
 * fixed label, while a transport or parse failure keeps its own message, so a
 * malformed body is never reported as a successful import.
 */
async function postImport(url, payload, label) {
  try {
    await api.post(url, payload, WRITE_OPTIONS);
  } catch (err) {
    // Only an HTTP rejection carries a status; network and parse errors keep their own message.
    if (!Object.hasOwn(err, "status")) throw err;
    // A JSON `null` error body still fails on this property read instead of gaining a default.
    throw new Error(err.body.error || label);
  }
}

export default function KiroAuthModal({ isOpen, onMethodSelect, onClose, provider = "kiro" }) {
  // Closing or switching providers discards the form, including all credential fields.
  return isOpen ? <KiroSession key={provider} provider={provider} onMethodSelect={onMethodSelect} onClose={onClose} /> : null;
}

function KiroSession({ provider, onMethodSelect, onClose }) {
  const deviceOnly = provider !== "kiro";
  const providerName = provider === "amazon-q" ? "Amazon Q" : "Kiro";
  const [selectedMethod, setSelectedMethod] = useState(null);
  const [idcStartUrl, setIdcStartUrl] = useState("");
  const [idcRegion, setIdcRegion] = useState("us-east-1");
  const [refreshToken, setRefreshToken] = useState("");
  const [cliProxyJson, setCliProxyJson] = useState("");
  const [apiKey, setApiKey] = useState("");
  const [apiKeyRegion, setApiKeyRegion] = useState("auto");
  const [error, setError] = useState(null);
  const [importing, setImporting] = useState(false);
  const [autoDetecting, setAutoDetecting] = useState(false);
  const [autoDetected, setAutoDetected] = useState(false);
  const [idcCredentials, setIdcCredentials] = useState(null);

  const autoDetect = async () => {
    setAutoDetecting(true);
    setError(null);
    setAutoDetected(false);
    setIdcCredentials(null);

    try {
      const data = await readAutoImport();

      if (data.found) {
        setRefreshToken(data.refreshToken);
        setAutoDetected(true);
        // Store IDC/organization credentials if present
        if (data.clientId && data.clientSecret) {
          setIdcCredentials({
            clientId: data.clientId,
            clientSecret: data.clientSecret,
            region: data.region,
            authMethod: data.authMethod,
            profileArn: data.profileArn,
          });
        }
      } else {
        setError(data.error || "Could not auto-detect token");
      }
    } catch (err) {
      setError("Failed to auto-detect token");
    } finally {
      setAutoDetecting(false);
    }
  };

  const handleMethodSelect = (method) => {
    setSelectedMethod(method);
    if (method === "import") void autoDetect();
    setError(null);
  };

  const handleBack = () => {
    setSelectedMethod(null);
    setError(null);
  };

  const handleImportToken = async () => {
    if (!refreshToken.trim()) {
      setError("Please enter a refresh token");
      return;
    }

    setImporting(true);
    setError(null);

    try {
      await postImport(
        "/api/oauth/kiro/import",
        { refreshToken: refreshToken.trim(), ...(idcCredentials || {}) },
        "Import failed",
      );

      // Success - notify parent to refresh connections
      onMethodSelect("import");
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  };

  const handleImportCliProxyJson = async () => {
    if (!cliProxyJson.trim()) {
      setError("Please paste CLIProxyAPI auth JSON");
      return;
    }

    setImporting(true);
    setError(null);

    try {
      await postImport(
        "/api/oauth/kiro/import-cli-proxy",
        { json: cliProxyJson.trim() },
        "CLIProxyAPI import failed",
      );

      onMethodSelect("import-cli-proxy");
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  };

  const handleIdcContinue = () => {
    if (!idcStartUrl.trim()) {
      setError("Please enter your IDC start URL");
      return;
    }
    onMethodSelect("idc", { startUrl: idcStartUrl.trim(), region: idcRegion });
  };

  const handleApiKeyImport = async () => {
    if (!apiKey.trim()) {
      setError("Please enter an API key");
      return;
    }

    setImporting(true);
    setError(null);

    try {
      await postImport(
        "/api/oauth/kiro/api-key",
        {
          apiKey: apiKey.trim(),
          region: apiKeyRegion.trim() || "auto",
        },
        "Import failed",
      );

      // Success - notify parent to refresh connections
      onMethodSelect("api-key");
    } catch (err) {
      setError(err.message);
    } finally {
      setImporting(false);
    }
  };

  const handleSocialLogin = (provider) => {
    onMethodSelect("social", { provider });
  };

  const methodOptions = [
    ["builder-id", "shield", "AWS Builder ID", "Free AWS account. Recommended for most users."],
    ["idc", "business", "AWS IAM Identity Center", "Use your organization’s start URL and region."],
    ["api-key", "key", "API Key", "Use a Kiro or CodeWhisperer key."],
    ["import", "file_upload", "Import Token", "Detect a Kiro IDE token or paste one."],
    ["import-cli-proxy", "data_object", "Import CLIProxyAPI JSON", "Use the JSON from a Microsoft sign-in."],
    ["social-google", "account_circle", "Google Account", "Login with your Google account (manual callback).", true],
    ["social-github", "code", "GitHub Account", "Login with your GitHub account (manual callback).", true],
  ];

  return (
    <Modal surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" open title={`Connect ${providerName}`} onClose={onClose} size="lg" pending={importing} closeOnEscape={!importing} closeOnOverlay={!importing}>
      <div className="flex flex-col gap-3">
        {!selectedMethod && (
          <div className="divide-y divide-dd-border-subtle">
            {methodOptions.map(([method, icon, title, description, hidden]) => (
              <AuthMethodButton
                key={method}
                icon={icon}
                title={title}
                description={description}
                hidden={hidden || (deviceOnly && !DEVICE_METHODS.has(method))}
                onClick={() => method === "builder-id" ? onMethodSelect(method) : handleMethodSelect(method)}
              />
            ))}
          </div>
        )}

        {selectedMethod === "idc" && <div className="flex flex-col gap-3">
          <Input size="sm" label="IDC Start URL" required value={idcStartUrl} onChange={(event) => setIdcStartUrl(event.target.value)} placeholder="https://your-org.awsapps.com/start" className="font-mono" hint="Your organization’s AWS IAM Identity Center URL." error={error} />
          <Input size="sm" label="AWS Region" value={idcRegion} onChange={(event) => setIdcRegion(event.target.value)} placeholder="us-east-1" className="font-mono" hint="AWS region for your Identity Center." />
          <div className="flex flex-wrap items-center justify-end gap-2"><Button size="sm" variant="ghost" onClick={handleBack}>Back</Button><Button size="sm" variant="primary" onClick={handleIdcContinue}>Continue</Button></div>
        </div>}

        {selectedMethod === "api-key" && <div className="flex flex-col gap-3">
          <Notice tone="info" icon="info" message="Paste a long-lived Kiro/CodeWhisperer API key. It is validated against AWS and stored directly as a bearer credential." />
          <Input size="sm" label="API Key" required value={apiKey} onChange={(event) => setApiKey(event.target.value)} placeholder="Paste your Kiro API key..." className="font-mono" error={error} />
          <Input size="sm" label="AWS Region" value={apiKeyRegion} onChange={(event) => setApiKeyRegion(event.target.value)} placeholder="auto" className="font-mono" hint="Auto detects us-east-1 or eu-central-1." />
          <div className="flex flex-wrap items-center justify-end gap-2"><Button size="sm" variant="ghost" onClick={handleBack} disabled={importing}>Back</Button><Button size="sm" variant="primary" loading={importing} disabled={!apiKey.trim()} onClick={handleApiKeyImport}>Add API Key</Button></div>
        </div>}

        {(selectedMethod === "social-google" || selectedMethod === "social-github") && <div className="flex flex-col gap-3"><Notice tone="warning" icon="info" message="After login, copy callback URL from browser and paste it back here." /><div className="flex flex-wrap items-center justify-end gap-2"><Button size="sm" variant="ghost" onClick={handleBack}>Back</Button><Button size="sm" variant="primary" onClick={() => handleSocialLogin(selectedMethod === "social-google" ? "google" : "github")}>Continue with {selectedMethod === "social-google" ? "Google" : "GitHub"}</Button></div></div>}

        {selectedMethod === "import" && <div className="flex flex-col gap-3">
          {autoDetecting ? <LoadingState title="Auto-detecting token…" message="Reading from AWS SSO cache" /> : <>
            {autoDetected ? <Notice tone="success" icon="check_circle" message="Token auto-detected from Kiro IDE successfully." /> : !error ? <Notice tone="info" icon="info" message="Kiro IDE not detected. Paste refresh token manually." /> : null}
            <Input size="sm" label="Refresh Token" required value={refreshToken} onChange={(event) => setRefreshToken(event.target.value)} placeholder="Paste the Kiro IDE refresh token" className="font-mono" error={error} />
            <div className="flex flex-wrap items-center justify-end gap-2"><Button size="sm" variant="ghost" onClick={handleBack} disabled={importing}>Back</Button><Button size="sm" variant="primary" loading={importing} disabled={!refreshToken.trim()} onClick={handleImportToken}>Import Token</Button></div>
          </>}
        </div>}

        {selectedMethod === "import-cli-proxy" && <div className="flex flex-col gap-3">
          <Notice tone="info" icon="info" message="Paste Kiro CLIProxyAPI auth JSON containing auth_method=external_idp. Only Microsoft login token endpoints are accepted." />
          <Textarea label="CLIProxyAPI Auth JSON" required value={cliProxyJson} onChange={(event) => setCliProxyJson(event.target.value)} placeholder={'{"auth_method":"external_idp","access_token":"..."}'} className="font-mono" error={error} />
          <div className="flex flex-wrap items-center justify-end gap-2"><Button size="sm" variant="ghost" onClick={handleBack} disabled={importing}>Back</Button><Button size="sm" variant="primary" loading={importing} disabled={!cliProxyJson.trim()} onClick={handleImportCliProxyJson}>Import CLIProxyAPI JSON</Button></div>
        </div>}
      </div>
    </Modal>
  );
}

KiroAuthModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  provider: PropTypes.oneOf(["kiro", "amazon-q"]),
  onMethodSelect: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired,
};
