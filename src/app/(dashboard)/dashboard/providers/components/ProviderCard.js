"use client";

import Link from "next/link";
import PropTypes from "prop-types";
import { Card, Badge, Toggle } from "@/shared/components";
import ProviderIcon from "@/shared/components/ProviderIcon";
import ProviderLogo from "@/shared/ui/components/ProviderLogo.jsx";
import { classifyFreeProvider } from "@/shared/constants/providers";
import getStatusDisplay from "./getStatusDisplay";

/** Keep navigation and the switch side by side. A switch must never follow the card link. */
export default function ProviderCard({
  providerId,
  provider,
  stats,
  noAuthEnabled,
  savingNoAuth,
  saving = false,
  onToggle,
  onToggleNoAuth,
  compatibleFallback,
  apiLabel,
}) {
  const { connected, error, errorCode, errorTime, total, allDisabled } = stats;
  const noAuth = provider.noAuth && Boolean(onToggleNoAuth);
  const enabled = noAuth ? noAuthEnabled : !allDisabled;
  const freeClass = classifyFreeProvider(providerId);
  const action = enabled ? "Disable" : "Enable";

  return (
    <Card padding={false} className="flex min-w-0 items-center gap-1 pe-2 transition-colors hover:border-dd-accent focus-within:border-dd-accent">
      <Link href={`/dashboard/providers/${providerId}`} className="flex min-w-0 flex-1 items-center gap-2.5 self-stretch rounded-dd py-2.5 ps-3 outline-none focus-visible:shadow-dd-focus">
        <div className={`flex size-8 shrink-0 items-center justify-center rounded-dd bg-dd-surface-2${enabled ? "" : " opacity-50"}`}>
          {provider.iconUrl || compatibleFallback ? (
            <ProviderIcon
              src={provider.iconUrl || `/providers/${providerId}.png`}
              fallbackSrc={compatibleFallback}
              alt={provider.name}
              size={30}
              className="max-h-[30px] max-w-[30px] rounded-dd object-contain"
              fallbackText={provider.textIcon || providerId.slice(0, 2).toUpperCase()}
            />
          ) : (
            <ProviderLogo provider={providerId} size={30} />
          )}
        </div>
        <div className="min-w-0 flex-1">
          <h3 className="truncate text-[13px] font-semibold text-dd-text" title={provider.name}>{provider.name}</h3>
          <div className="mt-0.5 flex min-w-0 flex-wrap items-center gap-1.5 text-xs text-dd-muted">
            {!enabled ? <Badge variant="default" size="sm">Disabled</Badge> : noAuth ? (
              <Badge variant="success" size="sm" dot>Enabled</Badge>
            ) : getStatusDisplay(connected, error, errorCode, total)}
            {enabled && errorTime && <span>{errorTime}</span>}
            {apiLabel && <span>{apiLabel}</span>}
            {freeClass === "free" && <span>Free</span>}
            {freeClass === "freeTier" && <span>Free Tier</span>}
          </div>
        </div>
      </Link>
      {noAuth || total > 0 ? (
        <Toggle
          size="sm"
          checked={enabled}
          disabled={noAuth ? savingNoAuth : saving}
          onChange={noAuth ? onToggleNoAuth : onToggle}
          aria-label={`${action} ${provider.name}`}
          title={`${action} provider`}
        />
      ) : (
        <span aria-hidden="true" className="pointer-events-none material-symbols-outlined text-[18px] text-dd-subtle">chevron_right</span>
      )}
    </Card>
  );
}

ProviderCard.propTypes = {
  providerId: PropTypes.string.isRequired,
  provider: PropTypes['shape']({
    id: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    iconUrl: PropTypes.string,
    textIcon: PropTypes.string,
    noAuth: PropTypes.bool,
  }).isRequired,
  stats: PropTypes['shape']({
    connected: PropTypes.number,
    error: PropTypes.number,
    errorCode: PropTypes.string,
    errorTime: PropTypes.string,
    total: PropTypes.number,
    allDisabled: PropTypes.bool,
  }).isRequired,
  noAuthEnabled: PropTypes.bool,
  savingNoAuth: PropTypes.bool,
  saving: PropTypes.bool,
  onToggle: PropTypes.func,
  onToggleNoAuth: PropTypes.func,
  compatibleFallback: PropTypes.string,
  apiLabel: PropTypes.string,
};
