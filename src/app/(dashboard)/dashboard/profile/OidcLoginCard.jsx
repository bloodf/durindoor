"use client";

import { requestSettings } from "@/store/settingsStore";

import { useState } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import Field from "@/shared/ui/components/Field.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import SegmentedControl from "@/shared/ui/components/SegmentedControl.jsx";
import Textarea from "@/shared/ui/components/Textarea.jsx";
import { isBrowser } from "../../../../shared/utils/typeChecks.js";
import api from "@/shared/utils/api";
import { AUTH_OPTIONS as authOptions, oidcAllowlistDraft, splitOidcAllowlist, statusClass } from "./profileHelpers.js";

/** Draft OIDC form seeded from the saved settings snapshot. */
function oidcFormFromSettings(data) {
  return {
    authMode: data?.authMode === "sso" ? "oidc" : data?.authMode || "password",
    oidcIssuerUrl: data?.oidcIssuerUrl || "",
    oidcClientId: data?.oidcClientId || "",
    oidcScopes: data?.oidcScopes || "openid profile email",
    oidcLoginLabel: data?.oidcLoginLabel || "Sign in with OIDC",
    ...oidcAllowlistDraft(data)
  };
}

/**
 * OIDC dashboard login card. Mounts only after saved settings load, so the
 * draft and the expanded state start from that snapshot.
 */
export default function OidcLoginCard({ settings, setSettings, loading, confirmPassword, authAvailability }) {
  const { copy, copied } = useCopyToClipboard();
  const [oidcForm, setOidcForm] = useState(() => oidcFormFromSettings(settings));
  const [oidcClientSecret, setOidcClientSecret] = useState("");
  const [oidcStatus, setOidcStatus] = useState({ type: "", message: "" });
  const [oidcLoading, setOidcLoading] = useState(false);
  const [oidcTestLoading, setOidcTestLoading] = useState(false);
  const [oidcTestStatus, setOidcTestStatus] = useState({ type: "", message: "" });
  const oidcRedirectUri = `${isBrowser() ? window.location.origin : ""}${process.env.NEXT_PUBLIC_BASE_PATH || ""}/api/auth/oidc/callback`;
  const [oidcExpanded, setOidcExpanded] = useState(() => ["sso", "oidc", "both"].includes(settings?.authMode));

  const busy = loading || oidcLoading || oidcTestLoading;
  const clearFeedback = () => {
    setOidcStatus({ type: "", message: "" });
    setOidcTestStatus({ type: "", message: "" });
  };
  const updateOidcForm = (field, value) => {
    clearFeedback();
    setOidcForm((prev) => ({ ...prev, [field]: value }));
  };

  const saveOidcSettings = async (authMode = oidcForm.authMode || "password") => {
    const issuerUrl = oidcForm.oidcIssuerUrl.trim();
    const clientId = oidcForm.oidcClientId.trim();
    const scopes = oidcForm.oidcScopes.trim();
    const loginLabel = oidcForm.oidcLoginLabel.trim();
    const secret = oidcClientSecret.trim();

    if (authMode !== "password" && (!issuerUrl || !clientId || !secret) && !settings.oidcConfigured) {
      setOidcStatus({ type: "error", message: "Issuer URL, client ID, and client secret are required to enable OIDC." });
      return;
    }

    setOidcLoading(true);
    setOidcStatus({ type: "", message: "" });
    setOidcTestStatus({ type: "", message: "" });

    try {
      const payload = {
        authMode,
        oidcIssuerUrl: issuerUrl,
        oidcClientId: clientId,
        oidcScopes: scopes || "openid profile email",
        oidcLoginLabel: loginLabel || "Sign in with OIDC",
        oidcAllowedSubjects: splitOidcAllowlist(oidcForm.oidcAllowedSubjects),
        oidcAllowedEmails: splitOidcAllowlist(oidcForm.oidcAllowedEmails),
        oidcAllowedDomains: splitOidcAllowlist(oidcForm.oidcAllowedDomains)
      };
      if (secret) {
        payload.oidcClientSecret = secret;
      }

      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(payload),
        confirmPassword
      });

      const data = await res.json();
      if (res.ok) {
        setSettings((prev) => ({ ...prev, ...data }));
        setOidcForm({
          authMode: data?.authMode || authMode,
          oidcIssuerUrl: data?.oidcIssuerUrl || issuerUrl,
          oidcClientId: data?.oidcClientId || clientId,
          oidcScopes: data?.oidcScopes || scopes || "openid profile email",
          oidcLoginLabel: data?.oidcLoginLabel || loginLabel || "Sign in with OIDC",
          ...oidcAllowlistDraft(data)
        });
        setOidcClientSecret("");
        setOidcStatus({
          type: "success",
          message:
          authMode === "oidc" ?
          "OIDC login enabled" :
          authMode === "both" ?
          "Password and OIDC login enabled" :
          "OIDC settings saved"
        });
      } else {
        setOidcStatus({ type: "error", message: data.error || "Failed to save OIDC settings" });
      }
    } catch (err) {
      setOidcStatus({ type: "error", message: "An error occurred" });
    } finally {
      setOidcLoading(false);
    }
  };

  const testOidcConnection = async () => {
    const issuerUrl = oidcForm.oidcIssuerUrl.trim();
    const clientId = oidcForm.oidcClientId.trim();
    const scopes = oidcForm.oidcScopes.trim();
    const secret = oidcClientSecret.trim();

    if (!issuerUrl || !clientId) {
      setOidcTestStatus({ type: "error", message: "Issuer URL and client ID are required to test the connection." });
      return;
    }

    setOidcTestLoading(true);
    setOidcStatus({ type: "", message: "" });
    setOidcTestStatus({ type: "", message: "" });

    try {
      // Test only the draft. Saving the issuer first would change the identity
      // against which the server checks whether a stored secret may be used.
      const draft = {
        issuerUrl,
        clientId,
        scopes: scopes || "openid profile email",
      };
      if (secret) draft.clientSecret = secret;
      const data = await api.post("/api/auth/oidc/test", draft);

      if (data?.ok) {
        const statusMessage = data.clientSecretTested && data.clientSecretValid === true
          ? `Connection OK. Discovery loaded from ${data.issuerUrl}. Client secret validated too.`
          : `Connection OK. Discovery loaded from ${data.issuerUrl}. Client secret was not checked.`;
        setOidcTestStatus({
          type: "success",
          message: statusMessage
        });
      } else {
        setOidcTestStatus({ type: "error", message: data?.error || "OIDC connection test failed" });
      }
    } catch (err) {
      setOidcTestStatus({
        type: "error",
        message: err?.status !== undefined ? (err.body?.error || "OIDC connection test failed") : "An error occurred"
      });
    } finally {
      setOidcTestLoading(false);
    }
  };

  const allowlistEmpty = !splitOidcAllowlist(oidcForm.oidcAllowedSubjects).length
    && !splitOidcAllowlist(oidcForm.oidcAllowedEmails).length
    && !splitOidcAllowlist(oidcForm.oidcAllowedDomains).length;

  return (
    <Card padding={false}>
      <CardHeader icon="badge" title="OIDC Dashboard Login"
        subtitle={authAvailability.oidcAvailable
          ? authAvailability.passwordAvailable ? "Password + OIDC active" : "OIDC active"
          : "Optional SSO via Authentik, Keycloak, or Google"}
        actions={<Button variant="ghost" size="sm" icon={oidcExpanded ? "expand_less" : "expand_more"}
          aria-label="Toggle OIDC settings" aria-expanded={oidcExpanded} disabled={busy}
          onClick={() => setOidcExpanded((v) => !v)} />} />
      {oidcExpanded ? (
        <CardContent className="space-y-4">
          <Field group label="Auth mode" className="min-w-0 items-start [&_[role=radiogroup]]:max-w-full [&_[role=radiogroup]]:flex-wrap">
            <SegmentedControl aria-label="Auth mode" size="sm" options={authOptions} value={oidcForm.authMode}
              onChange={(value) => updateOidcForm("authMode", value)} disabled={busy} />
          </Field>
          <div className="grid gap-3 md:grid-cols-2">
            <Input label="Issuer URL" placeholder="https://auth.example.com/application/o/durindoor/" value={oidcForm.oidcIssuerUrl}
              onChange={(event) => updateOidcForm("oidcIssuerUrl", event.target.value)} disabled={busy} />
            <Input label="Client ID" placeholder="durindoor-dashboard" value={oidcForm.oidcClientId}
              onChange={(event) => updateOidcForm("oidcClientId", event.target.value)} disabled={busy} />
            <Input label="Client Secret" hint="This value is write-only after saving." type="password" autoComplete="new-password"
              placeholder="Leave blank to keep existing secret" value={oidcClientSecret} disabled={busy}
              onChange={(event) => { clearFeedback(); setOidcClientSecret(event.target.value); }} />
            <Input label="Scopes" placeholder="openid profile email" value={oidcForm.oidcScopes}
              onChange={(event) => updateOidcForm("oidcScopes", event.target.value)} disabled={busy} />
            <Input label="Login Button Label" placeholder="Sign in with OIDC" value={oidcForm.oidcLoginLabel}
              onChange={(event) => updateOidcForm("oidcLoginLabel", event.target.value)} disabled={busy} />
            <div className="min-w-0">
              <p className="text-xs font-medium text-dd-muted">Redirect URI</p>
              <div className="mt-1 flex items-center gap-2">
                <code className="min-w-0 break-all font-mono text-xs text-dd-text">{oidcRedirectUri}</code>
                <Button size="sm" variant="ghost" icon="content_copy" onClick={() => copy(oidcRedirectUri, "redirect")}>
                  {copied === "redirect" ? "Copied" : "Copy"}
                </Button>
              </div>
            </div>
          </div>
          <div className="space-y-3 border-t border-dd-border-subtle pt-3">
            <p className="text-xs text-dd-muted">Only identities on these allowlists can sign in through OIDC. Separate entries with commas or new lines. Email and domain entries match only when the IdP reports email_verified.</p>
            <div className="grid gap-3 md:grid-cols-3">
              <Textarea label="Allowed subjects" placeholder="sub claim values" rows={3} value={oidcForm.oidcAllowedSubjects}
                onChange={(event) => updateOidcForm("oidcAllowedSubjects", event.target.value)} disabled={busy} />
              <Textarea label="Allowed emails" placeholder="ops@example.com" rows={3} value={oidcForm.oidcAllowedEmails}
                onChange={(event) => updateOidcForm("oidcAllowedEmails", event.target.value)} disabled={busy} />
              <Textarea label="Allowed domains" placeholder="example.com" rows={3} value={oidcForm.oidcAllowedDomains}
                onChange={(event) => updateOidcForm("oidcAllowedDomains", event.target.value)} disabled={busy} />
            </div>
            {allowlistEmpty ? <p role="alert" className="text-xs text-dd-warning">The OIDC allowlist is empty. Every OIDC login will be refused until you add a subject, email or domain.</p> : null}
          </div>
          {authAvailability.oidcAvailable ? <p className="text-xs text-dd-warning">{authAvailability.passwordAvailable
            ? "Password and OIDC login are both active."
            : "OIDC login is active. Password login is disabled until you switch back."}</p> : null}
          <div className="flex flex-wrap items-center justify-end gap-2">
            <p className="me-auto text-xs text-dd-muted">Testing checks the draft without saving it.</p>
            <Button size="sm" variant="secondary" disabled={busy} loading={oidcTestLoading} onClick={testOidcConnection}>Test connection</Button>
            <Button size="sm" variant="primary" disabled={busy} loading={oidcLoading} onClick={() => saveOidcSettings()}>Save auth mode</Button>
          </div>
          {oidcTestStatus.message ? <p role="status" className={`text-xs ${statusClass(oidcTestStatus)}`}>{oidcTestStatus.message}</p> : null}
          {oidcStatus.message ? <p role="status" className={`text-xs ${statusClass(oidcStatus)}`}>{oidcStatus.message}</p> : null}
        </CardContent>
      ) : null}
    </Card>
  );
}
