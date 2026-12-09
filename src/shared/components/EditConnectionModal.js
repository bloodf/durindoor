"use client";

import { useState } from "react";
import PropTypes from "prop-types";
import AzureDeploymentPoolFields, { azureDeploymentDraft, azureDeploymentPayload, validAzureDeployment } from "@/shared/components/AzureDeploymentPoolFields";
import Modal from "@/shared/ui/components/Modal.jsx";
import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";
import Input from "@/shared/ui/components/Input.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import { Badge } from "@/shared/ui/components/Badge.jsx";
import Field from "@/shared/ui/components/Field.jsx";
import { isOpenAICompatibleProvider, isAnthropicCompatibleProvider, AI_PROVIDERS } from "@/shared/constants/providers";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import { V5NativeSelect } from "@/shared/ui/v5/NativeSelect.jsx";
import { requiresProviderAccountId } from "@/lib/providerAccountIds";
import {
  buildGooglePseProviderSpecificData,
  isGooglePseProvider,
  normalizeGooglePseCx } from
"@/shared/utils/googlePseProviderSpecificData";
import { buildAwsConnectionEdit } from "@/shared/utils/awsConnectionEdit";
import { providerValidationOutcome } from "@/shared/utils/providerValidationOutcome";
import api from "@/shared/utils/api";
import { SESSION_DISPATCH_OPT_IN_KEY, isSessionDispatchProvider } from "@/shared/constants/sessionDispatchProviders";
import PeakHourProtectionEditor, {
  EMPTY_PEAK_HOUR_PROTECTION,
  cloneForEdit as clonePeakHourProtectionForEdit,
  normalizeForSave as normalizePeakHourProtectionForSave,
  formatPeakHourSummary } from
"@/shared/components/PeakHourProtectionEditor";

/** Probe bodies must be JSON: an empty (including 204/205) or malformed body rejects. */
const PROBE_JSON = { strictJson: true, parseEmptyJson: true };

/**
 * Credential probes read their outcome from the parsed body on any HTTP status.
 * Network, abort and parse failures carry no body, so they still reject.
 */
const readProbeBody = (request) => request.catch((error) => {
  if (error?.body === undefined) throw error;
  return error.body;
});

export default function EditConnectionModal({ isOpen, connection, proxyPools, onSave, onClose }) {
  const v5 = useUiV5();
  const isDevinAgentic = connection?.provider === "devin-cli-agentic";
  const [formData, setFormData] = useState({
    name: "",
    priority: 1,
    apiKey: "",
    baseUrl: "",
    rpd: "",
    timeoutMs: ""
  });
  const [peakHourProtection, setPeakHourProtection] = useState(EMPTY_PEAK_HOUR_PROTECTION);
  const [azureData, setAzureData] = useState(azureDeploymentDraft());
  const [cloudflareData, setCloudflareData] = useState({ accountId: "" });
  const [jamaiProjectId, setJamaiProjectId] = useState("");
  const [googlePseData, setGooglePseData] = useState({ cx: "" });
  const [codexFingerprintMode, setCodexFingerprintMode] = useState("session");
  const [region, setRegion] = useState("");
  const [awsData, setAwsData] = useState({ profile: "", accessKeyId: "", sessionToken: "" });
  const [testing, setTesting] = useState(false);
  const [testResult, setTestResult] = useState(null);
  const [testError, setTestError] = useState(null);
  const [validating, setValidating] = useState(false);
  const [validationResult, setValidationResult] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState(null);
  const [aiCreditLimit, setAiCreditLimit] = useState("");
  // The stored Management Key is never sent to the browser, so this starts blank
  // and only a touched field writes: blank-but-touched clears the stored key.
  const [managementApiKey, setManagementApiKey] = useState("");
  const [managementKeyTouched, setManagementKeyTouched] = useState(false);

  const [loadedConnection, setLoadedConnection] = useState(null);
  /** Reset a replaced connection before committing fields from the previous account. */
  if (connection !== loadedConnection) {
    setLoadedConnection(connection);
    if (connection) {
      setFormData({
        name: connection.name || "",
        priority: connection.priority || 1,
        apiKey: "",
        baseUrl: connection.providerSpecificData?.baseUrl || "",
        openaiStoreEnabled: connection.providerSpecificData?.openaiStoreEnabled === true,
        strictChatHistory: connection.providerSpecificData?.strictChatHistory === true,
        nativeJsonSchema: connection.providerSpecificData?.nativeJsonSchema === true,
        gatewayUrl: connection.providerSpecificData?.gatewayUrl || "",
        enableSessionDispatch: connection.providerSpecificData?.[SESSION_DISPATCH_OPT_IN_KEY] === true,
        rpd: connection.providerSpecificData?.rateLimitOverrides?.rpd?.toString() ?? "",
        timeoutMs: connection.providerSpecificData?.timeoutMs?.toString() ?? ""
      });
      setAiCreditLimit(connection.providerSpecificData?.aiCreditLimit?.toString() ?? "");
      setJamaiProjectId(connection.provider === "jamaibase" ? connection.providerSpecificData?.projectId || "" : "");
      setPeakHourProtection(clonePeakHourProtectionForEdit(connection.providerSpecificData?.peakHourProtection));
      // Load Azure-specific data if present
      if (connection.provider === "azure") setAzureData(azureDeploymentDraft(connection.providerSpecificData));
      // Always reset when switching connections so a legacy row with missing
      // metadata cannot inherit another tenant's account ID from component state.
      setCloudflareData({
        accountId: requiresProviderAccountId(connection.provider) ?
        connection.providerSpecificData?.accountId || "" :
        ""
      });
      if (connection.provider === "google-pse") {
        setGooglePseData({ cx: connection.providerSpecificData?.cx || "" });
      }
      // Always reset when switching connections so a stale mode cannot
      // leak into a different (or non-OAuth) provider's request headers.
      setCodexFingerprintMode(
        connection.provider === "codex" &&
        ["off", "device", "session", "full"].includes(connection.providerSpecificData?.codexFingerprintMode) ?
        connection.providerSpecificData.codexFingerprintMode :
        "session"
      );
      // Load region for providers that support it (e.g. xiaomi-tokenplan)
      const providerCfg = AI_PROVIDERS?.[connection.provider];
      if (providerCfg?.regions) {
        const savedRegion = connection.providerSpecificData?.region || providerCfg.defaultRegion || providerCfg.regions[0]?.id || "";
        setRegion(savedRegion);
      }
      // Saved AWS fields are loaded so the edit form shows which mode is active. The session
      // token is a secret the API never returns, so it always starts blank.
      setAwsData({
        profile: connection.providerSpecificData?.profile || "",
        accessKeyId: connection.providerSpecificData?.accessKeyId || "",
        sessionToken: ""
      });
      setSaveError(null);
      setTestResult(null);
      setTestError(null);
      setValidationResult(null);
      setManagementApiKey("");
      setManagementKeyTouched(false);
    }
  }

  const isOAuth = connection?.authType === "oauth";
  const isOpenCodeServer = connection?.provider === "opencode-server";
  const missingOpenCodeUrl = isOpenCodeServer && !formData.baseUrl.trim();
  const isAzure = connection?.provider === "azure";
  const requiresAccountId = requiresProviderAccountId(connection?.provider);
  const accountIdProviderLabel = connection?.provider === "snowflake" ? "Snowflake Cortex" : "Cloudflare Workers AI";
  const isGooglePse = isGooglePseProvider(connection?.provider);
  const isTokenRouter = connection?.provider === "tokenrouter";
  const isCodexOAuth = connection?.provider === "codex" && isOAuth;
  const isGithub = connection?.provider === "github";
  const invalidCreditLimit = isGithub && aiCreditLimit !== "" &&
  (!Number.isFinite(Number(aiCreditLimit)) || Number(aiCreditLimit) < 0);
  const isCompatible = connection ?
  isOpenAICompatibleProvider(connection.provider) || isAnthropicCompatibleProvider(connection.provider) :
  false;
  const isSessionDispatchConnection = isSessionDispatchProvider(connection?.provider);
  const isStrictHistoryConnection = connection?.provider?.startsWith("openai-compatible-") && !connection.provider.startsWith("openai-compatible-responses-");
  const isResponsesConnection = connection?.provider === "openai" ||
  connection?.provider?.startsWith("openai-compatible-responses-");

  const providerRegions = connection ? AI_PROVIDERS?.[connection.provider]?.regions || null : null;
  const usesAwsCredentialForm = AI_PROVIDERS?.[connection?.provider]?.credentialForm === "aws";
  // A Check result only vouches for the credentials it was run with, so any edit invalidates it.
  const editAwsData = (patch) => {
    setAwsData({ ...awsData, ...patch });
    setValidationResult(null);
  };
  const buildAwsEdit = () => buildAwsConnectionEdit({
    savedData: connection?.providerSpecificData,
    awsData,
    apiKey: formData.apiKey,
    region
  });
  // Build providerSpecificData for region-aware providers
  const buildRegionSpecificData = () => {
    if (providerRegions && region) return { ...(connection?.providerSpecificData || {}), region };
    return undefined;
  };

  // Generic overrides apply to every connection regardless of provider, so
  // they are merged onto whatever the provider-specific branch below returns
  // (the API route deep-merges providerSpecificData, so a plain object here
  // is enough — no need to re-spread the branch's own keys).
  const buildGenericOverrides = () => ({
    peakHourProtection: normalizePeakHourProtectionForSave(peakHourProtection),
    rateLimitOverrides: formData.rpd.trim() ? { rpd: Number(formData.rpd) } : null,
    timeoutMs: formData.timeoutMs.trim() ? Number(formData.timeoutMs) : null,
    // Opt-in session providers stay off until this is saved as the boolean true.
    ...(isSessionDispatchConnection ? { [SESSION_DISPATCH_OPT_IN_KEY]: formData.enableSessionDispatch === true } : null)
  });

  const buildProviderSpecificData = () => {
    const generic = buildGenericOverrides();
    if (connection?.provider === "jamaibase") return { ...generic, projectId: jamaiProjectId.trim() };
    if (connection?.provider === "minimax-code") return { ...generic, gatewayUrl: formData.gatewayUrl.trim() || null };
    if (isOpenCodeServer) return { ...generic, baseUrl: formData.baseUrl.trim() };
    if (isAzure) {
      return {
        ...connection.providerSpecificData,
        ...azureDeploymentPayload(azureData),
        ...generic
      };
    }
    if (requiresAccountId) {
      return { accountId: cloudflareData.accountId.trim(), ...generic };
    }
    if (isGooglePse) {
      return { ...buildGooglePseProviderSpecificData(googlePseData.cx, connection?.providerSpecificData), ...generic };
    }
    if (isCodexOAuth) {
      return { ...connection.providerSpecificData, codexFingerprintMode, ...generic };
    }
    if (usesAwsCredentialForm) {
      return { ...buildAwsEdit().providerSpecificData, ...generic };
    }
    if (providerRegions) {
      return { ...(buildRegionSpecificData() || {}), ...generic };
    }
    if (isStrictHistoryConnection) {
      return { ...(connection?.providerSpecificData || {}), strictChatHistory: formData.strictChatHistory === true, nativeJsonSchema: formData.nativeJsonSchema === true, ...generic };
    }
    if (isResponsesConnection) {
      return {
        ...(connection?.providerSpecificData || {}),
        openaiStoreEnabled: formData.openaiStoreEnabled === true,
        ...generic
      };
    }
    return generic;
  };
  const hasRequiredGooglePseCx = !isGooglePse || !!normalizeGooglePseCx(googlePseData.cx);

  const handleTest = async () => {
    if (!connection?.provider) return;
    setTesting(true);
    setTestResult(null);
    setTestError(null);
    try {
      // This probe takes no body, so it also sends no Content-Type.
      const data = await readProbeBody(api.post(`/api/providers/${connection.id}/test`, undefined, { ...PROBE_JSON, defaultHeaders: false }));
      setTestResult(data.skipped ? "skipped" : data.unavailable ? "unavailable" : data.valid ? "success" : "failed");
      if (data.unavailable) setTestError(data.error);
    } catch {
      setTestResult("failed");
    } finally {
      setTesting(false);
    }
  };

  const handleValidate = async () => {
    if (!connection?.provider || !formData.apiKey || missingOpenCodeUrl || isAzure && !validAzureDeployment(azureData)) return;
    if (!hasRequiredGooglePseCx) return;
    if (requiresAccountId && !cloudflareData.accountId.trim()) return;
    setValidating(true);
    setValidationResult(null);
    const providerSpecificData = buildProviderSpecificData();
    try {
      const data = await readProbeBody(api.post("/api/providers/validate", {
        provider: connection.provider,
        apiKey: formData.apiKey,
        sessionToken: awsData.sessionToken.trim() || undefined,
        connectionId: connection.id,
        ...(providerSpecificData ? { providerSpecificData } : null)
      }, PROBE_JSON));
      setValidationResult(providerValidationOutcome(data));
    } catch {
      setValidationResult("failed");
    } finally {
      setValidating(false);
    }
  };

  const handleSubmit = async () => {
    if (missingOpenCodeUrl || isAzure && !validAzureDeployment(azureData)) return;
    if (saving || !connection || invalidCreditLimit) return;
    if (!hasRequiredGooglePseCx) return;
    if (requiresAccountId && !cloudflareData.accountId.trim()) return;
    setSaving(true);
    setSaveError(null);
    try {
      const providerSpecificData = buildProviderSpecificData();
      const updates = {
        name: formData.name,
        priority: formData.priority
      };
      if (!isOAuth && !isDevinAgentic && formData.apiKey) {
        updates.apiKey = formData.apiKey;
        let isValid = validationResult === "success";
        let skipped = validationResult === "skipped";
        if (!isValid) {
          try {
            setValidating(true);
            setValidationResult(null);
            const data = await readProbeBody(api.post("/api/providers/validate", {
              provider: connection.provider,
              apiKey: formData.apiKey,
              sessionToken: awsData.sessionToken.trim() || undefined,
              connectionId: connection.id,
              ...(providerSpecificData ? { providerSpecificData } : null)
            }, PROBE_JSON));
            isValid = !!data.valid && !data.skipped;
            skipped = data.skipped === true;
            setValidationResult(providerValidationOutcome(data));
          } catch {
            setValidationResult("failed");
          } finally {
            setValidating(false);
          }
        }
        // An AWS edit that swaps credentials also clears the profile, so saving a key that failed
        // the check would drop a working SSO setup for a bad paste.
        if (!isValid && usesAwsCredentialForm) return;
        if (isValid || skipped) {
          updates.testStatus = isValid ? "active" : "unknown";
          updates.lastError = null;
          updates.lastErrorAt = null;
        }
      }

      // Merge rather than replace: buildProviderSpecificData owns the
      // region/proxy/fingerprint fields and must not be clobbered here.
      if (isGithub) {
        updates.providerSpecificData = {
          ...providerSpecificData,
          aiCreditLimit: aiCreditLimit === "" ? null : Number(aiCreditLimit),
        };
      } else if (providerSpecificData) {
        updates.providerSpecificData = providerSpecificData;
      }

      if (usesAwsCredentialForm) {
        const { sessionToken } = buildAwsEdit();
        if (sessionToken !== undefined) updates.sessionToken = sessionToken;
      }

      // Omitted unless the operator touched the field, so an unrelated edit never
      // rewrites or clears the stored Management Key.
      if (isTokenRouter && managementKeyTouched) updates.managementApiKey = managementApiKey.trim();

      await onSave(updates);
    } catch {
      // Callers reject failed saves; retain the draft and never render raw provider errors.
      setSaveError("Could not save connection. Your changes are still here. Try again.");
    } finally {
      setSaving(false);
    }
  };

  if (!connection) return null;

  return (
    <Modal surfaceClassName={v5 ? "max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none" : ""} open={isOpen} title="Edit Connection" subtitle="Update connection settings and validate new credentials before saving." onClose={onClose} pending={saving} size="md" footer={<><Button variant="ghost" onClick={onClose} disabled={saving}>Cancel</Button><Button variant="primary" onClick={handleSubmit} loading={saving} disabled={isAzure && !validAzureDeployment(azureData) || missingOpenCodeUrl || invalidCreditLimit || !hasRequiredGooglePseCx || requiresAccountId && !cloudflareData.accountId.trim()}>Save</Button></>}>
      <div className="flex flex-col gap-5">
        {saveError ? <p role="alert" className="text-sm text-dd-danger">{saveError}</p> : null}
        <Input label="Name" value={formData.name} onChange={(e) => setFormData({ ...formData, name: e.target.value })} placeholder={isOAuth ? "Account name" : "Production Key"} />
        {isOAuth && connection.email ? <section aria-label="Connected account" className="rounded-dd-lg border border-dd-border-subtle bg-dd-surface-2 p-4"><p className="text-xs text-dd-muted">Email</p><p className="mt-1 text-[13px] font-medium text-dd-text">{connection.email}</p></section> : null}
        <Input label="Priority" type="number" value={formData.priority} onChange={(e) => setFormData({ ...formData, priority: Number.parseInt(e.target.value, 10) || 1 })} />
        {isGithub ? <Input label="AI Credits limit per billing period" type="number" min="0" step="any" value={aiCreditLimit} onChange={(e) => setAiCreditLimit(e.target.value)} placeholder="No local limit" error={invalidCreditLimit ? "Enter a non-negative number." : undefined} hint="Blank disables the limit; 0 blocks all requests. Checks GitHub-reported credit usage through a short-lived cache, and blocks when usage cannot be verified. Cached readings, GitHub reporting delays and in-flight requests can all overshoot this cutoff, so it is not a guaranteed spending ceiling. Applies only to this connection's traffic." /> : null}
        {isOpenCodeServer && <Input
          label="OpenCode Server URL"
          value={formData.baseUrl}
          onChange={(event) => {
            setFormData({ ...formData, baseUrl: event.target.value });
            setValidationResult(null);
          }}
        />}
        {!isOAuth && !isDevinAgentic ? <>
          <div className="flex flex-col gap-3 sm:flex-row sm:items-end"><div className="min-w-0 flex-1"><Input label={isOpenCodeServer ? "HTTP Basic credential (username:password)" : "API Key"} type="password" value={formData.apiKey} onChange={(e) => { setFormData({ ...formData, apiKey: e.target.value }); setValidationResult(null); }} placeholder="Enter new API key" hint="Leave blank to keep current API key." /></div><Button variant="secondary" icon="fact_check" onClick={handleValidate} loading={validating} disabled={missingOpenCodeUrl || !formData.apiKey || !hasRequiredGooglePseCx || requiresAccountId && !cloudflareData.accountId.trim() || saving}>Check</Button></div>
          {validationResult ? <Badge tone={validationResult === "success" ? "success" : validationResult === "skipped" || validationResult === "unavailable" ? "neutral" : "danger"}>{validationResult === "success" ? "Valid" : validationResult === "skipped" ? "Skipped — unverified" : validationResult === "unavailable" ? "Unavailable" : "Invalid"}</Badge> : null}
          {validationResult === "skipped" ? <p role="status" className="text-xs text-dd-muted">You can save this credential without verification.</p> : null}
        </> : null}
        {connection?.provider === "jamaibase" ? <Input label="Project ID (optional)" value={jamaiProjectId} onChange={(e) => { setJamaiProjectId(e.target.value); setValidationResult(null); }} hint="JamAI Base project to use with this personal access token. Leave blank to use the account default." /> : null}
        {isTokenRouter ? <Input label="Management Key (optional)" type="password" autoComplete="off" value={managementApiKey} onChange={(e) => { setManagementApiKey(e.target.value); setManagementKeyTouched(true); }} placeholder="Enter new Management Key" hint="Reads per-key quotas and the USD wallet on the usage page. Stored encrypted, separate from the API key, and never shown again: leave it untouched to keep the current one, or clear it to remove it." /> : null}
        {isGooglePse ? <section className="rounded-dd-lg border border-dd-border-subtle bg-dd-surface-2 p-4"><h3 className="mb-3 text-[13px] font-semibold text-dd-text">Google Programmable Search</h3><Input label="Search Engine ID (cx)" value={googlePseData.cx} onChange={(e) => setGooglePseData({ cx: e.target.value })} placeholder="012345678901234567890:abcdefg" hint="Required for Google Programmable Search requests." /></section> : null}
        {isAzure ? <AzureDeploymentPoolFields value={azureData} onChange={(value) => { setAzureData(value); setValidationResult(null); }} disabled={saving} /> : null}
        {isCodexOAuth ? <Field label="OAuth fingerprint mode">{v5 ? <V5NativeSelect aria-label="OAuth fingerprint mode" value={codexFingerprintMode} onChange={(event) => setCodexFingerprintMode(event.target.value)}><option value="off">Off — preserve client identity</option><option value="device">Device — stable installation</option><option value="session">Session — stable account session (recommended)</option><option value="full">Full — stable account thread</option></V5NativeSelect> : <Select value={codexFingerprintMode} onChange={setCodexFingerprintMode} options={[{ value: "off", label: "Off — preserve client identity" }, { value: "device", label: "Device — stable installation" }, { value: "session", label: "Session — stable account session (recommended)" }, { value: "full", label: "Full — stable account thread" }]} aria-label="OAuth fingerprint mode" />}</Field> : null}
        {providerRegions ? <Field label="Region">{v5 ? <V5NativeSelect aria-label="Region" value={region} onChange={(event) => setRegion(event.target.value)}>{providerRegions.map((item) => <option key={item.id} value={item.id}>{item.label}</option>)}</V5NativeSelect> : <Select value={region} onChange={setRegion} options={providerRegions.map((r) => ({ value: r.id, label: r.label }))} aria-label="Region" />}</Field> : null}
        {usesAwsCredentialForm ? <section className="rounded-dd-lg border border-dd-border-subtle bg-dd-surface-2 p-4"><h3 className="mb-3 text-[13px] font-semibold text-dd-text">AWS Credentials</h3><div className="flex flex-col gap-3"><Input label="AWS Profile (SSO)" value={awsData.profile} onChange={(e) => editAwsData({ profile: e.target.value })} placeholder="my-sso-profile" hint={formData.apiKey && awsData.profile.trim() ? "Saving with a new API key clears this profile." : "Takes precedence over any key. Clear it to use static keys or a Bedrock API key."} /><Input label="Access Key ID (static AWS keys only)" value={awsData.accessKeyId} onChange={(e) => editAwsData({ accessKeyId: e.target.value })} placeholder="AKIA..." hint="Put the secret access key in the API Key field. Clear this to use a Bedrock API key." /><Input label="Session Token (temporary ASIA... keys only)" type="password" autoComplete="off" value={awsData.sessionToken} onChange={(e) => editAwsData({ sessionToken: e.target.value })} placeholder="Enter new session token" hint="Leave blank to keep the current token. Changing the access key id replaces it." /></div></section> : null}
        {connection?.provider === "minimax-code" ? <Input label="MiniMax Code gateway URL" value={formData.gatewayUrl} onChange={(e) => setFormData({ ...formData, gatewayUrl: e.target.value })} hint="Required for China accounts." /> : null}
        {isSessionDispatchConnection ? <Toggle checked={formData.enableSessionDispatch === true} onChange={(enableSessionDispatch) => setFormData({ ...formData, enableSessionDispatch })} label="Allow session dispatch" description="Off by default. When on, requests through this gateway spend this account's plan and rate limits. Check the provider's terms first." /> : null}
        {isStrictHistoryConnection ? <Toggle checked={formData.strictChatHistory === true} onChange={(strictChatHistory) => setFormData({ ...formData, strictChatHistory })} label="Strict chat history" description="Merge consecutive simple text turns for strict OpenAI-compatible chat providers." /> : null}
        {isStrictHistoryConnection ? <Toggle checked={formData.nativeJsonSchema === true} onChange={(nativeJsonSchema) => setFormData({ ...formData, nativeJsonSchema })} label="Native JSON schema support" description="Send json_schema response formats unchanged instead of downgrading them to json_object." /> : null}
        {isResponsesConnection ? <Toggle checked={formData.openaiStoreEnabled === true} onChange={(openaiStoreEnabled) => setFormData({ ...formData, openaiStoreEnabled })} label="OpenAI Responses store" description="Allow this connection to retain Responses API state for continuation." /> : null}
        {requiresAccountId ? <section className="rounded-dd-lg border border-dd-border-subtle bg-dd-surface-2 p-4"><h3 className="mb-3 text-[13px] font-semibold text-dd-text">{accountIdProviderLabel}</h3><Input label="Account ID" value={cloudflareData.accountId} onChange={(e) => setCloudflareData({ accountId: e.target.value })} placeholder={connection?.provider === "snowflake" ? "org-account" : "abc123def456..."} hint={connection?.provider === "snowflake" ? "Snowflake account identifier, for example org-account" : "Find Account ID in right sidebar of dash.cloudflare.com"} /></section> : null}
        <section className="rounded-dd-lg border border-dd-border-subtle bg-dd-surface-2 p-4">
          <h3 className="mb-3 text-[13px] font-semibold text-dd-text">Rate limits &amp; timeout</h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Input label="Requests per day (RPD)" type="number" min="0" value={formData.rpd} onChange={(e) => setFormData({ ...formData, rpd: e.target.value })} placeholder="Inherit" hint="Blank inherits no daily cap." />
            <Input label="Upstream timeout (ms)" type="number" min="0" value={formData.timeoutMs} onChange={(e) => setFormData({ ...formData, timeoutMs: e.target.value })} placeholder="Inherit" hint="Blank inherits the provider/global default." />
          </div>
        </section>
        <PeakHourProtectionEditor value={peakHourProtection} onChange={setPeakHourProtection} />
        {formatPeakHourSummary(peakHourProtection) ? <p className="text-xs text-dd-muted">{formatPeakHourSummary(peakHourProtection)}</p> : null}
        {!isCompatible && !isAzure && !requiresAccountId ? <div className="flex flex-wrap items-center gap-3"><Button variant="secondary" icon="network_check" onClick={handleTest} loading={testing}>Test Connection</Button>{testResult ? <Badge tone={testResult === "success" ? "success" : testResult === "skipped" || testResult === "unavailable" ? "neutral" : "danger"}>{testResult === "success" ? "Valid" : testResult === "skipped" ? "Skipped" : testResult === "unavailable" ? "Unavailable" : "Failed"}</Badge> : null}{testError ? <span role="status" className="text-xs text-dd-muted">{testError}</span> : null}</div> : null}
      </div>
    </Modal>);

}

EditConnectionModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  connection: PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    email: PropTypes.string,
    priority: PropTypes.number,
    authType: PropTypes.string,
    provider: PropTypes.string,
    providerSpecificData: PropTypes.object
  }),
  proxyPools: PropTypes.arrayOf(PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string
  })),
  onSave: PropTypes.func.isRequired,
  onClose: PropTypes.func.isRequired
};
