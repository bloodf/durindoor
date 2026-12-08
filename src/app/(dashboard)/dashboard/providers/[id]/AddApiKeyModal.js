"use client";

import { useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import AzureDeploymentPoolFields, { azureDeploymentDraft, azureDeploymentPayload, validAzureDeployment } from "@/shared/components/AzureDeploymentPoolFields";
import api from "@/shared/utils/api";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Modal from "@/shared/ui/components/Modal.jsx";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import Select from "@/shared/ui/components/Select.jsx";
import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import WebLoginModal from "@/shared/components/WebLoginModal";

import Textarea from "@/shared/ui/components/Textarea.jsx";
import { AI_PROVIDERS } from "@/shared/constants/providers";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import { providerValidationOutcome } from "@/shared/utils/providerValidationOutcome";
import { parseBulkApiKeyLine, requiresProviderAccountId } from "@/lib/providerAccountIds";
import { LAYA_DEFAULT_HOST } from "open-sse/config/laya.js";
import {
  allocateBulkConnectionName,
  bulkUsedNameSet,
  buildAddApiKeyModalReset,
  createAddApiKeyModalInitialState } from
"./apiKeyConnectionName";

const BULK_PLACEHOLDER = `name1|sk-key1\nname2|sk-key2\nsk-key-only-auto-named`;

// chatgpt.com session cookies are HttpOnly, so no page script (document.cookie,
// cookieStore) can read them. This console snippet only assembles the chunk
// values the user copies from DevTools > Application > Cookies into one paste.
const CHATGPT_WEB_COOKIE_SNIPPET = `(()=>{const p=[];for(let i=0;;i++){const v=prompt(\`Value of __Secure-next-auth.session-token.\${i} (Cancel when done)\`);if(!v)break;p.push(\`__Secure-next-auth.session-token.\${i}=\${v.trim()}\`)}copy(p.join("; "))})()`;

function ChatgptWebCookieSteps() {
  const [copied, setCopied] = useState(false);
  const copySnippet = async () => {
    try {
      await navigator.clipboard.writeText(CHATGPT_WEB_COOKIE_SNIPPET);
      setCopied(true);
    } catch {
      setCopied(false);
    }
  };
  return (
    <div className="flex flex-col gap-2 text-xs text-dd-muted" data-testid="chatgpt-web-cookie-steps">
      <ol className="list-decimal pl-4 flex flex-col gap-1">
        <li>Sign in at chatgpt.com, open DevTools, go to Network and reload the page.</li>
        <li>Select any request to chatgpt.com, find Request Headers, and copy the whole <code>Cookie</code> value. Paste it here.</li>
        <li>Or open Application, Cookies, https://chatgpt.com, run this snippet in the Console, and paste each <code>__Secure-next-auth.session-token.N</code> value when asked. The result lands on your clipboard.</li>
      </ol>
      <pre className="whitespace-pre-wrap break-all rounded bg-dd-surface p-2 font-mono">{CHATGPT_WEB_COOKIE_SNIPPET}</pre>
      <div>
        <Button size="sm" variant="secondary" onClick={copySnippet}>{copied ? "Copied" : "Copy snippet"}</Button>
      </div>
    </div>
  );
}

export default function AddApiKeyModal({ isOpen, provider, providerName, isCompatible, isAnthropic, credentialOptional = false, authType, authHint, authSnippet, website, webLogin, proxyPools, existingConnectionNames, error, onSave, onBulkDone, onClose }) {
  const v5 = useUiV5();
  const NONE_PROXY_POOL_VALUE = "__none__";
  const isOllamaLocal = provider === "ollama-local";
  const isLocalWhisper = provider === "local-whisper";
  const isOpenCodeServer = provider === "opencode-server";
  const isLaya = provider === "laya";
  const isCerebrium = provider === "cerebrium";
  // Self-hosted providers store their origin per connection rather than taking
  // it from the registry, so they need the host field.
  const hasConfigurableHost = isOllamaLocal || isLocalWhisper || isLaya || isCerebrium || isOpenCodeServer;
  const hostFieldLabel = isCerebrium ? "Deployment URL (ending in /run)" : isOpenCodeServer ? "OpenCode Server URL" : isLocalWhisper ? "Whisper Server URL" : isLaya ? "Laya Server URL" : "Ollama Host URL";
  const hostFieldPlaceholder = isCerebrium ? "https://api.cortex.cerebrium.ai/v4/project/app/run" : isOpenCodeServer ? "http://127.0.0.1:4096" : isLocalWhisper ? "http://127.0.0.1:11500" : isLaya ? LAYA_DEFAULT_HOST : "http://localhost:11434";
  const isDevinAgentic = provider === "devin-cli-agentic";
  const isCookie = authType === "cookie";
  const isAuthToken = authType === "auth_token";
  const { copied, copy } = useCopyToClipboard();
  const isXaiApiKey = provider === "xai" && !isCookie;
  const isTokenRouter = provider === "tokenrouter";
  // Compatible nodes are often keyless LAN endpoints, so their key is optional.
  const keyOptional = credentialOptional || isCompatible;
  // Adobe Firefly Services API: the S2S credential's client ID travels with either
  // its client secret or an access token the operator already holds.
  const requiresClientId = provider === "adobe-firefly-api";
  const [adobeMode, setAdobeMode] = useState("client_secret");
  const [adobeExpiresAt, setAdobeExpiresAt] = useState("");
  const adobeTokenMode = requiresClientId && adobeMode === "access_token";
  const credentialLabel = requiresClientId ? adobeTokenMode ? "Access token" : "Client secret" : isOpenCodeServer ? "HTTP Basic credential (username:password)" : isCookie ? "Cookie Value" : isAuthToken ? "Auth Token" : keyOptional ? "API key (optional)" : "API Key";
  const credentialPlaceholder = isCookie ?
  provider === "grok-web" ? "sso=xxxxx... or just the raw value" : "eyJhbGciOi..." :
  isAuthToken ? "eyJhbGciOi..." :
  isXaiApiKey ? "xai-..." : "";

  const isAzure = provider === "azure";
  const isCloudflareAi = provider === "cloudflare-ai";
  const requiresAccountId = requiresProviderAccountId(provider);
  const accountIdProviderLabel = provider === "snowflake" ? "Snowflake Cortex" : "Cloudflare Workers AI";
  const providerRegions = AI_PROVIDERS?.[provider]?.regions || null;
  const defaultRegion = AI_PROVIDERS?.[provider]?.defaultRegion || providerRegions?.[0]?.id || "";
  // Capability, not identity: driven by the registry so a second AWS provider gets the same
  // credential form without another `provider === "bedrock"` special case.
  const usesAwsCredentialForm = AI_PROVIDERS?.[provider]?.credentialForm === "aws";
  // Registry-declared: names the providerSpecificData field that stands in for an API key, so a
  // provider whose credential lives outside the key field can be saved without one.
  const apiKeyOptionalWith = AI_PROVIDERS?.[provider]?.apiKeyOptionalWith || null;

  const initialState = createAddApiKeyModalInitialState(existingConnectionNames, defaultRegion);
  const [formData, setFormData] = useState(initialState.formData);
  const [azureData, setAzureData] = useState(azureDeploymentDraft(initialState.azureData));
  const [accountIdData, setAccountIdData] = useState(initialState.accountIdData);
  const [clientId, setClientId] = useState("");
const [jamaiProjectId, setJamaiProjectId] = useState("");
  // Optional TokenRouter Management Key: a quota-read credential, stored encrypted
  // as its own top-level field and never inside providerSpecificData.
  const [managementApiKey, setManagementApiKey] = useState("");
  const [awsData, setAwsData] = useState(initialState.awsData);
  const [region, setRegion] = useState(initialState.region);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [showWebLogin, setShowWebLogin] = useState(false);
  useEffect(() => {
    if (!isOpen) setShowWebLogin(false);
  }, [isOpen]);
  const bulkPlaceholder = requiresAccountId ?
  `name1|sk-key1|acc123456\nname2|sk-key2|def789012` :
  BULK_PLACEHOLDER;

  const [mode, setMode] = useState("single"); // "single" | "bulk"
  const [bulkText, setBulkText] = useState("");
  const [bulkResult, setBulkResult] = useState(null); // { success, failed }

  // #6499 — on closed→open, pre-fill a unique default name and reset all
  // credential/provider-specific fields so stale secrets cannot create a
  // duplicate connection. Background refetches while the modal is open do not
  // trigger this reset, so typed inputs are preserved. The API still enforces
  // create-only (409); this is UX.
  const wasOpenRef = useRef(false);
  useEffect(() => {
    const wasOpen = wasOpenRef.current;
    wasOpenRef.current = isOpen;
    const reset = buildAddApiKeyModalReset(wasOpen, isOpen, existingConnectionNames, defaultRegion);
    if (!reset) return;
    setSaveError(null);
    setFormData(reset.formData);
    setAzureData(azureDeploymentDraft(reset.azureData));
    setAccountIdData(reset.accountIdData);
    setClientId("");
    setJamaiProjectId("");
    setManagementApiKey("");
    setAdobeMode("client_secret");
    setAdobeExpiresAt("");
    setAwsData(reset.awsData);
    setRegion(reset.region);
  }, [isOpen, existingConnectionNames, defaultRegion]);

  const buildProviderSpecificData = () => {
    if (provider === "jamaibase") return { projectId: jamaiProjectId.trim() };
    // Laya's host stands in for its optional key, so a blank field saves the default host.
    if (isLaya) return { baseUrl: formData.ollamaHostUrl.trim() || LAYA_DEFAULT_HOST };
    if (hasConfigurableHost && formData.ollamaHostUrl.trim()) {
      return { baseUrl: formData.ollamaHostUrl.trim() };
    }
    if (isAzure) {
      return {
        ...azureDeploymentPayload(azureData)
      };
    }
    if (requiresAccountId) {
      return { accountId: accountIdData.accountId.trim() };
    }
    if (requiresClientId) {
      return { clientId: clientId.trim() };
    }
    if (usesAwsCredentialForm) {
      // Only send what the user filled in: an empty `profile` would still select profile mode
      // and shadow static keys, because a profile takes precedence over everything else.
      const data = region ? { region } : {};
      if (awsData.profile.trim()) data.profile = awsData.profile.trim();
      if (awsData.accessKeyId.trim()) data.accessKeyId = awsData.accessKeyId.trim();
      return Object.keys(data).length ? data : undefined;
    }
    if (providerRegions && region) {
      return { region };
    }
    return undefined;
  };

  // One place decides whether the credential requirement is met. The Save button's disabled
  // state and handleSubmit's early return both read it; encoding the rule twice is what would
  // let Save look clickable while silently doing nothing for a profile-only connection.
  // The STS session token is a secret: it travels as its own top-level field, which the server
  // stores encrypted, never inside the plaintext providerSpecificData.
  const sessionToken = usesAwsCredentialForm && awsData.sessionToken.trim() ? awsData.sessionToken.trim() : undefined;

  // Exactly one Adobe credential mode is sent: the other mode's field is never
  // included, so the server stores only what was supplied for the chosen mode.
  const credentialPayload = () => {
    if (!requiresClientId) return { apiKey: formData.apiKey };
    if (!adobeTokenMode) return { credentialMode: "client_secret", apiKey: formData.apiKey };
    return {
      credentialMode: "access_token",
      accessToken: formData.apiKey,
      ...(adobeExpiresAt.trim() ? { expiresAt: adobeExpiresAt.trim() } : null)
    };
  };

  const apiKeySatisfied = () =>
  isDevinAgentic || keyOptional ||
  !!formData.apiKey ||
  !!(apiKeyOptionalWith && buildProviderSpecificData()?.[apiKeyOptionalWith]);

  const handleValidate = async () => {
    if (isAzure && !validAzureDeployment(azureData)) return;
    if (requiresAccountId && !accountIdData.accountId.trim()) return;
    if (requiresClientId && !clientId.trim()) return;
    setValidating(true);
    try {
      const data = await api.post("/api/providers/validate", { provider, ...credentialPayload(), sessionToken, providerSpecificData: buildProviderSpecificData() });
      setValidationResult(providerValidationOutcome(data));
    } catch {
      setValidationResult("failed");
    } finally {
      setValidating(false);
    }
  };

  const [cliImportError, setCliImportError] = useState("");
  const importCommandCode = async () => {
    setSaving(true);
    setCliImportError("");
    try {
      await api.post("/api/oauth/commandcode/auto-import", {
          name: formData.name,
          proxyPoolId: formData.proxyPoolId === NONE_PROXY_POOL_VALUE ? null : formData.proxyPoolId
      });
      onBulkDone?.();
      onClose();
    } catch (failure) {
      setCliImportError(failure.status ? (failure.body?.error || "Could not import the CLI connection") : failure.message);
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async () => {
    if (!provider || saving) return;
    if (isAzure && (!azureData.azureEndpoint.trim() || !validAzureDeployment(azureData) || !azureData.organization.trim())) return;
    setSaveError(null);
    if (isCerebrium && (!formData.ollamaHostUrl.trim() || !formData.apiKey.trim())) return;
    if (isOpenCodeServer && (!formData.ollamaHostUrl.trim() || !apiKeySatisfied())) return;
    // Self-hosted providers are keyless and auto-named, so neither an API key
    // nor a typed name can be required — the submit would be unreachable.
    if (!hasConfigurableHost && !apiKeySatisfied()) return;
    if (!hasConfigurableHost && !formData.name) return;
    if (isCompatible && !formData.defaultModel.trim()) return;
    if (requiresAccountId && !accountIdData.accountId.trim()) return;
    if (requiresClientId && !clientId.trim()) return;

    setSaving(true);
    try {
      if (isDevinAgentic) {
        await onSave({ name: formData.name, priority: formData.priority });
        return;
      }
      let isValid = false;
      try {
        setValidating(true);
        setValidationResult(null);
        const data = await api.post("/api/providers/validate", { provider, ...credentialPayload(), sessionToken, providerSpecificData: buildProviderSpecificData() });
        isValid = !!data.valid && !data.skipped;
        setValidationResult(providerValidationOutcome(data));
      } catch {
        setValidationResult("failed");
      } finally {
        setValidating(false);
      }

      await onSave({
        name: formData.name || (isOllamaLocal ? "Ollama Local" : isLocalWhisper ? "Local Whisper" : isLaya ? "Laya" : ""),
        ...credentialPayload(),
        ...(isAuthToken ? { authType: "auth_token" } : null),
        ...(isTokenRouter && managementApiKey.trim() ? { managementApiKey: managementApiKey.trim() } : null),
        sessionToken,
        defaultModel: isCompatible ? formData.defaultModel.trim() : undefined,
        priority: formData.priority,
        proxyPoolId: formData.proxyPoolId === NONE_PROXY_POOL_VALUE ? null : formData.proxyPoolId,
        testStatus: isValid ? "active" : "unknown",
        providerSpecificData: buildProviderSpecificData()
      });
    } catch {
      setSaveError("Could not save connection. Your changes are still here. Try again.");
    } finally {
      setSaving(false);
    }
  };

  const handleBulkSubmit = async () => {
    const lines = bulkText.split("\n").map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return;
    if (isCompatible && !formData.defaultModel.trim()) return;
    setSaving(true);
    setBulkResult(null);

    // Preflight: fetch this provider's current apikey connection names so the
    // planner can gap-fill collision-free "<base> <n>" names. The backend
    // upserts apikey connections by name within a provider, so planning from a
    // stale/empty list could overwrite an existing key. Abort the whole batch
    // if the preflight GET fails rather than risk an overwrite.
    let usedNames;
    try {
      const data = await api.get("/api/providers", { defaultHeaders: false });
      // Malformed payload (non-array connections) must abort, not plan from an
      // empty list — planning blind could overwrite an existing key.
      if (!data || !Array.isArray(data.connections)) throw new Error("preflight malformed");
      const targetAuthType = isAuthToken ? "auth_token" : "apikey";
      const existingNames = data.connections.
      filter((c) => c && c.provider === provider && c.authType === targetAuthType).
      map((c) => c.name);
      usedNames = bulkUsedNameSet(existingNames);
    } catch {
      setSaving(false);
      setBulkResult({ success: 0, failed: lines.length, preflightError: true });
      return;
    }

    // Plan the ENTIRE batch before the first POST: parse + validate every
    // nonblank line and allocate its collision-free name (against existing
    // names and names allocated to earlier entries in this same batch). If any
    // line is invalid, write zero entries and report the failure — no partial
    // batch caused by a malformed trailing line.
    const plan = [];
    for (let i = 0; i < lines.length; i++) {
      let parsed;
      try {
        parsed = parseBulkApiKeyLine(lines[i], i, provider);
      } catch {
        setSaving(false);
        setBulkResult({ success: 0, failed: lines.length, planError: true });
        return;
      }
      const base = parsed.name.replace(/ \d+$/, "");
      plan.push({
        name: allocateBulkConnectionName(base, usedNames),
        apiKey: parsed.apiKey,
        providerSpecificData: parsed.providerSpecificData
      });
    }

    let success = 0;
    let failed = 0;
    for (const entry of plan) {
      try {
        await api.post("/api/providers", {
            provider,
            apiKey: entry.apiKey,
            ...(isAuthToken ? { authType: "auth_token" } : null),
            name: entry.name,
            priority: 1,
            testStatus: "unknown",
            createOnly: true,
            defaultModel: isCompatible ? formData.defaultModel.trim() : undefined,
            ...(entry.providerSpecificData ? { providerSpecificData: entry.providerSpecificData } : null)
        });
        success++;
      } catch {
        failed++;
      }
    }
    setSaving(false);
    setBulkResult({ success, failed });
    if (success > 0 && onBulkDone) onBulkDone();
  };

  if (!provider) return null;

  return (
    <>
    <Modal surfaceClassName={v5 ? "max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none" : ""} open={isOpen && !showWebLogin} title={`Add ${providerName || provider} ${isDevinAgentic ? "Connection" : credentialLabel}`} onClose={onClose} pending={saving}>
      <div className="flex flex-col gap-4">
        {saveError ? <p role="alert">{saveError}</p> : null}
        {webLogin ? (
          <section className="flex flex-col gap-2 rounded-dd-lg border border-dd-border p-3">
            <Button variant="secondary" className="min-h-11" onClick={() => setShowWebLogin(true)}>Sign in in-page</Button>
            <p className="text-xs text-dd-muted">Or paste your cookie manually below.</p>
          </section>
        ) : null}
        {!isOpenCodeServer && !isDevinAgentic && <div className="flex gap-2">
          <Button size="sm" variant={mode === "single" ? "primary" : "ghost"} onClick={() => {setMode("single");setBulkResult(null);}}>Single</Button>
          <Button size="sm" variant={mode === "bulk" ? "primary" : "ghost"} onClick={() => {setMode("bulk");setBulkResult(null);}}>Bulk Add</Button>
        </div>}

        {mode === "bulk" && !isOpenCodeServer && !isDevinAgentic &&
        <div className="flex flex-col gap-3">
            <p className="text-xs text-dd-muted">
              {requiresAccountId ?
              <>One key per line. Required format: <code>name|apiKey|accountId</code>.</> :
              <>One key per line. Format: <code>name|apiKey</code> or just <code>apiKey</code> (auto-named by index).</>
              }
            </p>
            {isCompatible && (
              <Input
                label="Default Model"
                value={formData.defaultModel}
                onChange={(e) => setFormData({ ...formData, defaultModel: e.target.value })}
                placeholder={isAnthropic ? "claude-sonnet-4-5" : "gpt-4o-mini"}
                hint="Used for every key added in this bulk import."
              />
            )}
            <Textarea
              label="Credentials"
              className="min-h-[140px] font-mono"
              placeholder={bulkPlaceholder}
              value={bulkText}
              onChange={(e) => setBulkText(e.target.value)}
            />
          
            {bulkResult &&
          <div className={`text-sm font-medium ${bulkResult.failed > 0 ? "text-dd-warning" : "text-dd-success"}`}>
                ✓ {bulkResult.success} added{bulkResult.failed > 0 ? `, ✗ ${bulkResult.failed} failed` : ""}
              </div>
          }
            <div className="flex gap-2">
              <Button variant="primary" onClick={handleBulkSubmit} className="w-full" disabled={saving || !bulkText.trim() || (isCompatible && !formData.defaultModel.trim())}>
                {saving ? "Adding..." : "Add All Keys"}
              </Button>
              <Button onClick={onClose} variant="ghost" className="w-full" disabled={saving}>Cancel</Button>
            </div>
          </div>
        }

        {(mode === "single" || isOpenCodeServer || isDevinAgentic) && <>
        <Input
            label="Name"
            value={formData.name}
            onChange={(e) => setFormData({ ...formData, name: e.target.value })}
            placeholder={isDevinAgentic ? "Local Devin" : isOllamaLocal ? "Ollama Local" : "Production Key"} />
          
        {hasConfigurableHost &&
          <div className="flex gap-2">
            <Input
              label={hostFieldLabel}
              value={formData.ollamaHostUrl}
              onChange={(e) => setFormData({ ...formData, ollamaHostUrl: e.target.value })}
              placeholder={hostFieldPlaceholder}
              className="flex-1" />
            
            <div className="pt-6">
              <Button onClick={handleValidate} disabled={validating || saving} variant="secondary">
                {validating ? "Checking..." : "Check"}
              </Button>
            </div>
          </div>
          }
        {!isOllamaLocal && !isDevinAgentic &&
          <div className="flex gap-2">
            <Input
              label={credentialLabel}
              type={isCookie && !v5 ? "text" : "password"}
              value={formData.apiKey}
              onChange={(e) => setFormData({ ...formData, apiKey: e.target.value })}
              placeholder={credentialPlaceholder}
              className="flex-1" />
            
            <div className="pt-6">
              <Button onClick={handleValidate} disabled={!apiKeySatisfied() || requiresAccountId && !accountIdData.accountId.trim() || requiresClientId && !clientId.trim() || validating || saving} variant="secondary">
                {validating ? "Checking..." : "Check"}
              </Button>
            </div>
          </div>
          }
        {provider === "bailian-coding-plan" &&
          <Input
            label="Qwen/Alibaba Console Cookie"
            type="password"
            value={formData.qwenCloudCookie}
            onChange={(e) => setFormData({ ...formData, qwenCloudCookie: e.target.value })}
            placeholder="login_qwencloud_ticket=... or login_aliyunid_ticket=..."
            autoComplete="off"
            data-testid="bailian-qwen-cookie" />

          }
        {provider === "jamaibase" ? <Input label="Project ID (optional)" value={jamaiProjectId} onChange={(e) => { setJamaiProjectId(e.target.value); setValidationResult(null); }} hint="JamAI Base project to use with this personal access token. Leave blank to use the account default." /> : null}
        {isXaiApiKey ? <p className="text-xs text-dd-muted">Use a direct xAI API key from console.x.ai. This is separate from Grok Build OAuth.</p> : null}
        {isTokenRouter ?
          <Input
            label="Management Key (optional)"
            type="password"
            autoComplete="off"
            value={managementApiKey}
            onChange={(e) => setManagementApiKey(e.target.value)}
            placeholder="TokenRouter Management Key"
            hint="Optional. Reads per-key quotas and the USD wallet on the usage page. Stored encrypted and separate from the API key; leave blank to add it later." /> :
        null}
        {isCookie && authHint ? (
          <p className="text-xs text-dd-muted">
            {authHint}
            {website ? <> {" "}<a href={website} target="_blank" rel="noopener noreferrer" className="text-dd-accent underline">Open {website.replace(/^https?:\/\//, "")}</a></> : null}
          </p>
        ) : null}
        {provider === "chatgpt-web" ? <ChatgptWebCookieSteps /> : null}
        {isCookie && authSnippet ? (
          <div className="flex items-start gap-2">
            <code className="flex-1 text-xs break-all rounded bg-dd-surface-2 p-2" data-testid="auth-snippet">{authSnippet}</code>
            <Button variant="secondary" size="sm" onClick={() => copy(authSnippet, "auth-snippet")}>
              {copied === "auth-snippet" ? "Copied!" : "Copy"}
            </Button>
          </div>
        ) : null}
        {providerRegions ? (
          <Field label="Region">
            {v5 ? <V5NativeSelect aria-label="Region" value={region} onChange={(event) => setRegion(event.target.value)}>{providerRegions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</V5NativeSelect> : <Select
              aria-label="Region"
              value={region}
              onChange={(value) => setRegion(value)}
              options={providerRegions.map((r) => ({ value: r.id, label: r.label }))} />}
          </Field>
        ) : null}
        {isCompatible &&
          <Input
            label="Default Model"
            value={formData.defaultModel}
            onChange={(e) => setFormData({ ...formData, defaultModel: e.target.value })}
            placeholder={isAnthropic ? "claude-3-5-sonnet-latest" : "gpt-4o-mini"} />

          }
        {isOllamaLocal &&
          <p className="text-xs text-dd-muted">
            Leave blank to use <code>http://localhost:11434</code>. For remote Ollama, enter the full host URL (e.g. <code>http://192.168.1.10:11434</code>).
          </p>
          }
        {validationResult &&
          <Badge tone={validationResult === "success" ? "success" : validationResult === "skipped" || validationResult === "unavailable" ? "neutral" : "danger"}>
            {validationResult === "success" ? "Valid" : validationResult === "skipped" ? "Skipped — unverified" : validationResult === "unavailable" ? "Unavailable" : "Invalid"}
          </Badge>
          }
        {validationResult === "skipped" ? <p role="status" className="text-xs text-dd-muted">You can save this credential without verification.</p> : null}
        {error &&
          <p className="text-xs text-dd-danger break-words" role="alert">{error}</p>
          }
        {isCompatible &&
          <p className="text-xs text-dd-muted">
            Enter the model ID exactly as your compatible endpoint expects it. This model will be saved as the connection default.
          </p>
          }
        {requiresAccountId &&
          <div className="bg-dd-surface-2/50 p-4 rounded-lg border border-dd-accent/20">
            <h3 className="font-semibold mb-3 text-sm">{accountIdProviderLabel}</h3>
            <Input
              label="Account ID"
              value={accountIdData.accountId}
              onChange={(e) => setAccountIdData({ ...accountIdData, accountId: e.target.value })}
              placeholder={isCloudflareAi ? "abc123def456..." : "snowflake-account-id"} />
            
            <p className="text-xs text-dd-muted mt-2">
              {isCloudflareAi ?
              <>Find your Account ID in the right sidebar of <a href="https://dash.cloudflare.com" target="_blank" rel="noopener noreferrer" className="text-dd-accent underline">dash.cloudflare.com</a>.</> :
              <>Use the organization-account identifier shown in <a href="https://app.snowflake.com" target="_blank" rel="noopener noreferrer" className="text-dd-accent underline">Snowsight</a>.</>
              }
            </p>
          </div>
          }
        {requiresClientId &&
          <div className="bg-dd-surface-2/50 p-4 rounded-lg border border-dd-accent/20">
            <h3 className="font-semibold mb-3 text-sm">Adobe Developer Console</h3>
            <div className="flex gap-2 mb-3" role="radiogroup" aria-label="Adobe credential mode">
              {[["client_secret", "Client secret"], ["access_token", "Access token"]].map(([value, label]) =>
              <Button
                key={value}
                size="sm"
                role="radio"
                aria-checked={adobeMode === value}
                variant={adobeMode === value ? "primary" : "secondary"}
                onClick={() => {
                  if (adobeMode === value) return;
                  // Switching modes drops what was typed for the other one.
                  setAdobeMode(value);
                  setFormData({ ...formData, apiKey: "" });
                  setAdobeExpiresAt("");
                  setValidationResult(null);
                }}>
                {label}
              </Button>
              )}
            </div>
            <Input
              label="Client ID"
              value={clientId}
              onChange={(e) => setClientId(e.target.value)}
              placeholder="OAuth Server-to-Server client ID" />
            {adobeTokenMode &&
            <Input
              label="Token expires at (optional)"
              value={adobeExpiresAt}
              onChange={(e) => {setAdobeExpiresAt(e.target.value);setValidationResult(null);}}
              placeholder="2026-12-01T12:00:00Z" />
            }
            <p className="text-xs text-dd-muted mt-2">
              {adobeTokenMode ?
              "Paste an access token issued to this client ID. It is used as given and never refreshed; add a new one when it expires (Adobe documents 24 hours)." :
              "Put the credential\u2019s client secret in the Client secret field. Access tokens are minted from it and kept in memory only."}
              {" "}It needs a Firefly Services API entitlement; a Firefly or Creative Cloud subscription alone does not work.
            </p>
          </div>
          }
        {usesAwsCredentialForm &&
          <div className="bg-dd-surface-2/50 p-4 rounded-lg border border-dd-accent/20">
            <h3 className="font-semibold mb-3 text-sm">AWS Credentials</h3>
            <Input
              label="AWS Profile (SSO, recommended)"
              value={awsData.profile}
              onChange={(e) => setAwsData({ ...awsData, profile: e.target.value })}
              placeholder="my-sso-profile" />
            
            <p className="text-xs text-dd-muted mt-2">
              Name a profile from <code>~/.aws/config</code>, leave the API Key field empty, then run
              {" "}<code>aws sso login --profile {awsData.profile || "my-sso-profile"}</code>.
              Credentials are resolved and refreshed for you.
            </p>
            <div className="flex flex-col gap-3 mt-4">
              <Input
                label="Access Key ID (static AWS keys only)"
                value={awsData.accessKeyId}
                onChange={(e) => setAwsData({ ...awsData, accessKeyId: e.target.value })}
                placeholder="AKIA..." />
              
              <Input
                label="Session Token (temporary ASIA... keys only)"
                type="password"
                value={awsData.sessionToken}
                onChange={(e) => setAwsData({ ...awsData, sessionToken: e.target.value })}
                placeholder="FwoGZXIvYXdz..."
                autoComplete="off" />
              
            </div>
            <p className="text-xs text-dd-muted mt-2">
              For static AWS keys, put the AWS <strong>secret</strong> access key in the API Key
              field above and the key id here. A plain Bedrock API key goes in the API Key field
              on its own. A profile, if set, takes precedence over both.
            </p>
          </div>
          }
        {isAzure && <AzureDeploymentPoolFields value={azureData} onChange={(value) => { setAzureData(value); setValidationResult(null); }} disabled={saving} />}

        <Input
            label="Priority"
            type="number"
            value={formData.priority}
            onChange={(e) => setFormData({ ...formData, priority: Number.parseInt(e.target.value) || 1 })} />
          

        {!isOpenCodeServer && !isDevinAgentic && <>
        <Field label="Proxy Pool">
          {v5 ? <V5NativeSelect aria-label="Proxy Pool" value={formData.proxyPoolId} onChange={(event) => setFormData({ ...formData, proxyPoolId: event.target.value })}><option value={NONE_PROXY_POOL_VALUE}>None</option>{(proxyPools || []).map((pool) => <option key={pool.id} value={pool.id}>{pool.name}</option>)}</V5NativeSelect> : <Select
            aria-label="Proxy Pool"
            value={formData.proxyPoolId}
            onChange={(value) => setFormData({ ...formData, proxyPoolId: value })}
            options={[{ value: NONE_PROXY_POOL_VALUE, label: "None" }, ...(proxyPools || []).map((pool) => ({ value: pool.id, label: pool.name }))]}
            placeholder="None" />}
        </Field>
          

        {(proxyPools || []).length === 0 &&
          <p className="text-xs text-dd-muted">
            No active proxy pools available. Create one in Proxy Pools page first.
          </p>
          }

        <p className="text-xs text-dd-muted">
          Legacy manual proxy fields are still accepted by API for backward compatibility.
        </p>

        </>}

        {provider === "commandcode" ? (
          <div>
            <Button variant="secondary" onClick={importCommandCode} disabled={saving}>Import local Command Code CLI connection</Button>
            {cliImportError ? <p role="alert" className="text-xs text-dd-danger">{cliImportError}</p> : null}
          </div>
        ) : null}
        <div className="flex gap-2">
          <Button variant="primary" onClick={handleSubmit} className="w-full" loading={saving} disabled={saving || isCerebrium && (!formData.ollamaHostUrl.trim() || !formData.apiKey.trim()) || isOpenCodeServer && (!formData.ollamaHostUrl.trim() || !apiKeySatisfied()) || !hasConfigurableHost && (!formData.name || !apiKeySatisfied()) || isCompatible && !formData.defaultModel.trim() || isAzure && (!azureData.azureEndpoint.trim() || !validAzureDeployment(azureData) || !azureData.organization.trim()) || requiresAccountId && !accountIdData.accountId || requiresClientId && !clientId.trim()}>
            {saving ? "Saving..." : "Save"}
          </Button>
          <Button onClick={onClose} variant="ghost" className="w-full" disabled={saving}>
            Cancel
          </Button>
        </div>
        </>}
      </div>
    </Modal>
    <WebLoginModal
      isOpen={isOpen && showWebLogin}
      provider={provider}
      providerName={providerName}
      initialName={formData.name}
      onSuccess={() => {
        onBulkDone?.();
        onClose();
      }}
      onClose={() => setShowWebLogin(false)}
    />
    </>);

}

AddApiKeyModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  provider: PropTypes.string,
  providerName: PropTypes.string,
  isCompatible: PropTypes.bool,
  isAnthropic: PropTypes.bool,
  credentialOptional: PropTypes.bool,
  authType: PropTypes.string,
  authHint: PropTypes.string,
  authSnippet: PropTypes.string,
  website: PropTypes.string,
  webLogin: PropTypes.object,
  proxyPools: PropTypes.arrayOf(PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string
  })),
  error: PropTypes.string,
  existingConnectionNames: PropTypes.arrayOf(PropTypes.string),
  onSave: PropTypes.func.isRequired,
  onBulkDone: PropTypes.func,
  onClose: PropTypes.func.isRequired
};
