"use client";

import { useState, useEffect } from "react";
import Link from "next/link";
import { getConnectionErrorDisplay, getStatusVariant as getConnectionStatusVariant } from "@/shared/utils/connectionStatus";
import { getCodexPlanLabel } from "@/shared/utils/codexPlanLabel";
import PropTypes from "prop-types";
import { Badge, Button, Toggle, Tooltip } from "@/shared/components";
import Select from "@/shared/ui/components/Select.jsx";
import IconButton from "@/shared/ui/components/IconButton.jsx";
import CooldownTimer from "./CooldownTimer";
import { getEarliestActiveModelLock, hasModelLock } from "@/shared/utils/modelLockCountdown.js";
import { buildTimelineHref } from "../../timeline/href.js";
import { classifyProviderDiagnostic } from "./providerDiagnostics.js";

export default function ConnectionRow({ connection, providerId = null, plan = null, proxyPools, isOAuth, isFirst, isLast, showPriority = true, onMoveUp, onMoveDown, onToggleActive, onUpdateQuotaLockout, onUpdateProxy, onEdit, onDelete, onReconnect = null, onClearCooldown = null, clearingCooldown = false, oneByOneStatus = null, autoPing = null }) {
  const [quotaInput, setQuotaInput] = useState("");
  const [quotaError, setQuotaError] = useState("");
  const [quotaSaving, setQuotaSaving] = useState(false);
  const quota = connection.quotaLockout;
  const [quotaClock, setQuotaClock] = useState(() => Date.now());
  const reactivation = Date.parse(quota?.reactivateAt);
  const quotaActive = quota?.status && (!Number.isFinite(reactivation) || reactivation > quotaClock);
  useEffect(() => {
    if (!quotaActive || !Number.isFinite(reactivation)) return;
    const delay = Math.max(0, Math.min(reactivation - Date.now(), 2147483647));
    const timer = setTimeout(() => setQuotaClock(Date.now()), delay);
    return () => clearTimeout(timer);
  }, [quotaActive, quotaClock, reactivation]);
  const saveQuota = async (value) => {
    setQuotaSaving(true);
    setQuotaError("");
    try { await onUpdateQuotaLockout(value); } catch { setQuotaError("Could not update quota schedule."); } finally { setQuotaSaving(false); }
  };
  const [proxyError, setProxyError] = useState("");
  const [updatingProxy, setUpdatingProxy] = useState(false);

  const proxyPoolMap = new Map((proxyPools || []).map((pool) => [pool.id, pool]));
  const boundProxyPoolId = connection.providerSpecificData?.proxyPoolId || null;
  const boundProxyPool = boundProxyPoolId ? proxyPoolMap.get(boundProxyPoolId) : null;
  const hasLegacyProxy = connection.providerSpecificData?.connectionProxyEnabled === true && !!connection.providerSpecificData?.connectionProxyUrl;
  const hasAnyProxy = !!boundProxyPoolId || hasLegacyProxy;
  const proxyDisplayText = boundProxyPool
    ? `Pool: ${boundProxyPool.name}`
    : boundProxyPoolId
      ? `Pool: ${boundProxyPoolId} (inactive/missing)`
      : hasLegacyProxy
        ? "Legacy proxy"
        : "";
  const autoPingTooltip = autoPing?.provider === "codex"
    ? "Auto-starts the next 5h Codex window after reset by sending a tiny request to an available model. Consumes a small amount of quota."
    : "When your 5h quota runs out, auto-sends a request the moment it resets so a new window starts right away.";

  // The legacy URL may contain a username, password or query token. Never
  // show the original value, even in a tooltip or when the URL is malformed.
  let maskedProxyUrl = "";
  if (boundProxyPool?.proxyUrl || connection.providerSpecificData?.connectionProxyUrl) {
    const rawProxyUrl = boundProxyPool?.proxyUrl || connection.providerSpecificData?.connectionProxyUrl;
    try {
      const parsed = new URL(rawProxyUrl);
      if (parsed.hostname) maskedProxyUrl = `${parsed.protocol}//${parsed.hostname}${parsed.port ? `:${parsed.port}` : ""}`;
    } catch {
      maskedProxyUrl = "";
    }
  }

  const noProxyText = boundProxyPool?.noProxy || connection.providerSpecificData?.connectionNoProxy || "";

  let proxyBadgeVariant = "default";
  if (boundProxyPool?.isActive === true) {
    proxyBadgeVariant = "success";
  } else if (boundProxyPoolId || hasLegacyProxy) {
    proxyBadgeVariant = "error";
  }

  const handleSelectProxy = async (poolId) => {
    setUpdatingProxy(true);
    setProxyError("");
    try {
      await onUpdateProxy(poolId === "__none__" ? null : poolId);
    } catch {
      setProxyError("Could not update the proxy. Try again.");
    } finally {
      setUpdatingProxy(false);
    }
  };

  const rowAuthType = connection.authType || (isOAuth ? "oauth" : "apikey");
  const isOAuthConnection = rowAuthType === "oauth";
  const isCookieConnection = rowAuthType === "cookie";
  const isAuthTokenConnection = rowAuthType === "auth_token";
  const authIcon = isCookieConnection ? "cookie" : isOAuthConnection ? "lock" : isAuthTokenConnection ? "token" : "key";
  const authLabel = isOAuthConnection ? "OAuth" : isCookieConnection ? "Cookie" : isAuthTokenConnection ? "Auth Token" : "API Key";
  const displayName = connection.name?.trim()
    || connection.email?.trim()
    || connection.displayName?.trim()
    || (isOAuthConnection ? "OAuth Account" : isCookieConnection ? "Cookie Account" : isAuthTokenConnection ? "Auth Token" : "API Key");
  // Codex plan label (e.g. "Plus", "Team", "Pro") — shown alongside the
  // connection badges. The live quota plan wins; the connection's stored OAuth
  // metadata is only written at authorization time, so it goes stale after an
  // upgrade and is used solely as a fallback. Hidden for non-Codex, empty, or
  // "unknown" (decolua/9router#3210).
  const isCodexConnection = connection.provider === "codex";
  const codexPlan = isCodexConnection
    ? (getCodexPlanLabel(true, plan) || getCodexPlanLabel(true, connection.providerSpecificData?.chatgptPlanType))
    : "";
  const secondaryDisplayName = connection.name?.trim() && connection.email?.trim() && connection.name.trim() !== connection.email.trim()
    ? connection.email.trim()
    : connection.name?.trim() && connection.displayName?.trim() && connection.name.trim() !== connection.displayName.trim()
      ? connection.displayName.trim()
      : null;

  // Read the initial deadline once, then track expiry without polling unlocked accounts.
  const [modelLockUntil, setModelLockUntil] = useState(() => getEarliestActiveModelLock(connection));
  const isCooldown = modelLockUntil !== null;

  useEffect(() => {
    const checkCooldown = () => setModelLockUntil(getEarliestActiveModelLock(connection));

    checkCooldown();
    const interval = hasModelLock(connection) ? setInterval(checkCooldown, 1000) : null;
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [connection]);

  // Account-level 429 bench (distinct from the per-model lock above): a
  // persisted lesson from an upstream rate limit, not upstream truth. Once
  // the quota has actually refreshed the bench can outlive it, so it gets its
  // own manual clear (decolua/9router-style CooldownTimer just displays it).
  const rateLimitedUntil = connection.rateLimitedUntil || null;
  const [isRateLimited, setIsRateLimited] = useState(false);
  useEffect(() => {
    const checkRateLimit = () => {
      setIsRateLimited(!!rateLimitedUntil && new Date(rateLimitedUntil).getTime() > Date.now());
    };
    checkRateLimit();
    const interval = rateLimitedUntil ? setInterval(checkRateLimit, 1000) : null;
    return () => {
      if (interval) clearInterval(interval);
    };
  }, [rateLimitedUntil]);

  // A provider can report unavailable without a lock. Only a lapsed lock clears this state.
  const effectiveStatus = (connection.testStatus === "unavailable" && hasModelLock(connection) && !isCooldown)
    ? "active"
    : connection.testStatus;

  const getStatusVariant = () => getConnectionStatusVariant(connection.isActive, effectiveStatus);
  const errorDisplay = getConnectionErrorDisplay(connection);
  const savedDiagnostic = errorDisplay ? classifyProviderDiagnostic(errorDisplay.reason, { unavailable: connection.testStatus === "unavailable" }) : null;
  // Only OAuth rows can be reconnected, and only when the durable reauth_required
  // state is pinned. The action re-runs the same OAuth flow, replacing this row.
  const isReauthRequired = isOAuthConnection && effectiveStatus === "reauth_required";

  const getOneByOneVariant = () => {
    if (!oneByOneStatus) return "default";
    if (oneByOneStatus.state === "success") return "success";
    if (oneByOneStatus.state === "failed") return "error";
    if (oneByOneStatus.state === "testing") return "primary";
    return "default";
  };

  const getOneByOneLabel = () => {
    if (!oneByOneStatus) return null;
    if (oneByOneStatus.state === "queued") return "queued";
    if (oneByOneStatus.state === "testing") return "testing";
    if (oneByOneStatus.state === "success") return "success";
    if (oneByOneStatus.state === "skipped") return "skipped";
    if (oneByOneStatus.state === "failed") return "failed";
    return null;
  };

  return (
    <div className={`flex min-w-0 flex-wrap items-center gap-2 rounded-dd px-1 py-2 hover:bg-dd-surface-2 ${connection.isActive === false ? "opacity-60" : ""}`}>
      <div className="flex min-w-0 flex-1 basis-72 items-center gap-2">
        {showPriority && (
          <div className="flex shrink-0 flex-col">
            <IconButton label={`Move ${displayName} up`} size="sm" icon="keyboard_arrow_up" onClick={onMoveUp} disabled={isFirst} />
            <IconButton label={`Move ${displayName} down`} size="sm" icon="keyboard_arrow_down" onClick={onMoveDown} disabled={isLast} />
          </div>
        )}
        <span className="material-symbols-outlined shrink-0 text-base text-dd-muted">
          {authIcon}
        </span>
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium truncate">{displayName}</p>
          {secondaryDisplayName && (
            <p className="text-xs text-dd-muted truncate">{secondaryDisplayName}</p>
          )}
          <span className="sr-only">Operational status is not authentication verification.</span>
          <div className="mt-1 flex min-w-0 flex-wrap items-center gap-1.5 sm:gap-2">
            <Badge variant={getStatusVariant()} size="sm" dot title="Operational status is not authentication verification.">
              {`Operational: ${connection.isActive === false ? "disabled" : (effectiveStatus || "unknown")}`}
            </Badge>
            <Badge variant="default" size="sm">
              {authLabel}
            </Badge>
            {codexPlan && (
              <Badge variant="primary" size="sm" className="capitalize">
                {codexPlan}
              </Badge>
            )}
            {hasAnyProxy && (
              <Badge variant={proxyBadgeVariant} size="sm">
                Proxy
              </Badge>
            )}
            {quotaActive && <Badge variant="error" size="sm" title={quota.message || "Quota exhausted"}>{quota.source === "manual" ? "Manual quota lock" : "Quota locked"} {quota.reactivateAt ? `until ${new Date(quota.reactivateAt).toLocaleString()}` : "indefinitely"}</Badge>}
            {isCooldown && connection.isActive !== false && <CooldownTimer until={modelLockUntil} />}
            {isRateLimited && connection.isActive !== false && (
              <span className="inline-flex items-center gap-1">
                <CooldownTimer until={rateLimitedUntil} />
                {onClearCooldown && (
                  <Button
                    variant="outline"
                    size="sm"
                    loading={clearingCooldown}
                    disabled={clearingCooldown}
                    onClick={() => onClearCooldown(connection.id)}
                    title="Clear the cooldown now — use when the quota has already refreshed upstream"
                    className="!min-h-0 !min-w-0 px-1.5 py-0.5 text-[10px]"
                  >
                    {clearingCooldown ? "Clearing…" : "Clear cooldown"}
                  </Button>
                )}
              </span>
            )}
            {quotaActive && onUpdateQuotaLockout && <span className="flex flex-wrap items-center gap-2">
              <label className="text-xs">Reactivate at <input type="datetime-local" value={quotaInput} onChange={(event) => setQuotaInput(event.target.value)} className="rounded border border-border bg-transparent p-1" /></label>
              <Button variant="outline" size="sm" disabled={quotaSaving || !quotaInput} onClick={() => saveQuota({ reactivateAt: new Date(quotaInput).toISOString() })}>Schedule</Button>
              <Button variant="outline" size="sm" disabled={quotaSaving} onClick={() => saveQuota({ reactivateAt: null })}>Suspend indefinitely</Button>
              <Button variant="outline" size="sm" disabled={quotaSaving} onClick={() => saveQuota(null)}>Reactivate now</Button>
              {quotaError && <span role="alert" className="text-xs text-dd-danger">{quotaError}</span>}
            </span>}
            {savedDiagnostic && <span className="max-w-full text-xs text-dd-danger" role="status">{savedDiagnostic.title}: {savedDiagnostic.guidance}{errorDisplay.time ? ` · ${errorDisplay.time}` : ""}</span>}
            {connection.priority != null && <span className="text-xs text-dd-muted">#{connection.priority}</span>}
            {connection.globalPriority && (
              <span className="text-xs text-dd-muted">Auto: {connection.globalPriority}</span>
            )}
            {getOneByOneLabel() && (
              <Badge variant={getOneByOneVariant()} size="sm">
                {getOneByOneLabel()}
              </Badge>
            )}
            {oneByOneStatus && ["failed", "unavailable", "skipped"].includes(oneByOneStatus.state) && (() => {
              const diagnostic = classifyProviderDiagnostic(oneByOneStatus.error, { unavailable: oneByOneStatus.state === "unavailable", skipped: oneByOneStatus.state === "skipped" });
              return <span className="w-full text-xs text-dd-muted" role="status">{oneByOneStatus.state === "failed" && diagnostic.safeLabel ? <><strong>failed: {diagnostic.safeLabel}.</strong> <strong>{diagnostic.title}.</strong> </> : <><strong>{diagnostic.title}.</strong> </>}{diagnostic.guidance}</span>;
            })()}
          </div>
          {proxyError && <p role="alert" className="mt-1 text-xs text-dd-danger">{proxyError}</p>}
          {hasAnyProxy && (
            <div className="mt-1 flex items-center gap-2 flex-wrap">
              <span className="max-w-full truncate text-[11px] text-dd-muted sm:max-w-[420px]" title={proxyDisplayText}>
                {proxyDisplayText}
              </span>
              {maskedProxyUrl && (
                <code className="max-w-full truncate rounded bg-dd-text/5 px-1 py-0.5 font-mono text-[10px] text-dd-muted dark:bg-dd-surface/5 sm:max-w-[260px]">
                  {maskedProxyUrl}
                </code>
              )}
              {noProxyText && (
                <span className="max-w-full truncate text-[11px] text-dd-muted sm:max-w-[320px]" title={noProxyText}>
                  no_proxy: {noProxyText}
                </span>
              )}
            </div>
          )}
        </div>
      </div>
      <div className="ms-auto flex min-w-0 max-w-full flex-wrap items-center justify-end gap-1">
        {proxyPools?.length > 0 && onUpdateProxy && (
          <Select
            aria-label={`Proxy for ${displayName}`}
            title={proxyDisplayText || "Assign proxy"}
            size="sm"
            className="w-32 max-w-full"
            fullWidth={false}
            placeholder={hasLegacyProxy ? "Legacy proxy" : "Missing pool"}
            value={boundProxyPoolId || (hasLegacyProxy ? "__legacy__" : "__none__")}
            options={[
              { value: "__none__", label: "No proxy" },
              ...proxyPools.map((pool) => ({ value: pool.id, label: pool.name, disabled: pool.isActive === false })),
            ]}
            disabled={updatingProxy}
            onChange={handleSelectProxy}
          />
        )}
        {providerId && connection.id && (
          <Link
            href={buildTimelineHref({ provider: providerId, connectionId: connection.id })}
            className="inline-flex size-dd-control-sm items-center justify-center rounded-dd text-dd-muted hover:bg-dd-surface-3 hover:text-dd-accent"
            title={`Timeline for ${displayName}`}
          >
            <span className="material-symbols-outlined text-[16px]">timeline</span>
          </Link>
        )}
        {autoPing?.onOpenSchedule && (
          <Tooltip text={autoPing.scheduleOn
            ? `Scheduled ping active${autoPing.scheduleSummary ? `: ${autoPing.scheduleSummary}` : ""}. Click to edit.`
            : "Ping at fixed local times (e.g. 09:30 / 14:30 / 19:30) so the 5h windows match your working hours."}>
            <IconButton size="sm" icon="schedule" label={`Auto-ping schedule for ${displayName}`} onClick={autoPing.onOpenSchedule}
              aria-pressed={Boolean(autoPing.scheduleOn)} className={autoPing.scheduleOn ? "text-dd-accent" : ""} />
          </Tooltip>
        )}
        {autoPing && (
          <Tooltip text={autoPingTooltip}>
            <button type="button" aria-pressed={Boolean(autoPing.on)} onClick={() => autoPing.onToggle(!autoPing.on)}
              className={`inline-flex items-center gap-1 rounded-dd px-1.5 py-1 text-xs hover:bg-dd-surface-3 ${autoPing.on ? "text-dd-accent" : "text-dd-muted"}`}>
              <span className="material-symbols-outlined text-[16px]" aria-hidden="true">bolt</span>
              <span>Auto-ping</span>
            </button>
          </Tooltip>
        )}
        {isReauthRequired && onReconnect && (
          <Button size="sm" variant="secondary" icon="autorenew" onClick={onReconnect}>Reconnect</Button>
        )}
        <button type="button" onClick={onEdit} title={`Edit ${displayName}`}
          className="inline-flex items-center gap-1 rounded-dd px-1.5 py-1 text-xs text-dd-muted hover:bg-dd-surface-3 hover:text-dd-accent">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">edit</span>
          <span>Edit</span>
        </button>
        <button type="button" onClick={onDelete} title={`Delete ${displayName}`}
          className="inline-flex size-dd-control-sm items-center justify-center rounded-dd text-dd-muted hover:bg-dd-danger/10 hover:text-dd-danger">
          <span className="material-symbols-outlined text-[16px]" aria-hidden="true">delete</span>
          <span className="sr-only">Delete</span>
        </button>
        <Toggle
          size="sm"
          checked={connection.isActive ?? true}
          onChange={onToggleActive}
          ariaLabel={`${connection.isActive ?? true ? "Disable" : "Enable"} ${displayName}`}
          title={(connection.isActive ?? true) ? "Disable connection" : "Enable connection"}
        />
      </div>
    </div>
  );
}

ConnectionRow.propTypes = {
  connection: PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    email: PropTypes.string,
    displayName: PropTypes.string,
    provider: PropTypes.string,
    providerSpecificData: PropTypes['shape']({
      chatgptPlanType: PropTypes.string,
    }),
    modelLockUntil: PropTypes.string,
    rateLimitedUntil: PropTypes.string,
    testStatus: PropTypes.string,
    isActive: PropTypes.bool,
    lastError: PropTypes.string,
    autoDisabledReason: PropTypes.string,
    autoDisabledAt: PropTypes.string,
    priority: PropTypes.number,
    globalPriority: PropTypes.number,
  }).isRequired,
  providerId: PropTypes.string,
  /** Live Codex plan from the usage API; falls back to stored OAuth metadata. */
  plan: PropTypes.string,
  proxyPools: PropTypes.arrayOf(PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    proxyUrl: PropTypes.string,
    noProxy: PropTypes.string,
    isActive: PropTypes.bool,
  })),
  isOAuth: PropTypes.bool.isRequired,
  showPriority: PropTypes.bool,
  isFirst: PropTypes.bool.isRequired,
  isLast: PropTypes.bool.isRequired,
  onMoveUp: PropTypes.func.isRequired,
  onMoveDown: PropTypes.func.isRequired,
  onToggleActive: PropTypes.func.isRequired,
  onUpdateQuotaLockout: PropTypes.func,
  onUpdateProxy: PropTypes.func,
  onEdit: PropTypes.func.isRequired,
  onDelete: PropTypes.func.isRequired,
  onReconnect: PropTypes.func,
  onClearCooldown: PropTypes.func,
  clearingCooldown: PropTypes.bool,
  oneByOneStatus: PropTypes['shape']({
    state: PropTypes.string,
    error: PropTypes.string,
  }),
  autoPing: PropTypes['shape']({
    on: PropTypes.bool,
    onToggle: PropTypes.func,
    provider: PropTypes.string,
    scheduleOn: PropTypes.bool,
    scheduleSummary: PropTypes.string,
    onOpenSchedule: PropTypes.func,
  }),
};
