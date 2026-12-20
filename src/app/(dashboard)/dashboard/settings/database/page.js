"use client";

import { useState, useEffect, useCallback, useRef } from "react";
import Link from "next/link";
import { isString } from "@/shared/utils/typeChecks.js";
import api from "@/shared/utils/api.js";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import PageHeader from "@/shared/ui/components/PageHeader.jsx";
import ConfirmDialog from "@/shared/ui/components/ConfirmDialog.jsx";
import PromptDialog from "@/shared/ui/components/PromptDialog.jsx";
import { CapabilityMatrix } from "./components/CapabilityMatrix.jsx";
import StartupConfiguration from "./components/StartupConfiguration.jsx";
import PostgresConnectionTarget from "./components/PostgresConnectionTarget.jsx";

const REFRESH_MS = 5000;

export default function DatabaseSettingsPage({ initialPassword = "" } = {}) {
  // The /api/settings/database/* routes require the dashboard password
  // via the `x-9r-password` header (same dual-factor contract as the
  // export/import routes). The password is collected once through a
  // PromptDialog and held in memory for the session of this page; a 401
  // clears it and re-opens the dialog. `window.prompt` is forbidden by
  // the Durin DS contract (AGENTS.md §5A).
  const [password, setPassword] = useState(initialPassword);
  const [passwordError, setPasswordError] = useState("");
  const [showUnlock, setShowUnlock] = useState(true);

  const rejectPassword = useCallback(() => {
    setPassword("");
    setPasswordError("Password rejected — try again.");
    setShowUnlock(true);
  }, []);

  if (!password) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <PageHeader icon="database" title="Database Settings" subtitle="Choose between the local SQLite engine and an opt-in PostgreSQL cluster." />
        {!showUnlock && (
          <div className="flex flex-wrap items-center gap-3">
            <Button icon="lock_open" onClick={() => setShowUnlock(true)}>Unlock database settings</Button>
            <Link href="/dashboard/profile#system" className="text-[13px] font-medium text-dd-accent">Back to Settings</Link>
          </div>
        )}
        <PromptDialog
          open={showUnlock}
          title="Dashboard password required"
          label={passwordError ? `Password — ${passwordError}` : "Password"}
          placeholder="Dashboard password"
          inputType="password"
          submitLabel="Unlock"
          onSubmit={(value) => {
            setPasswordError("");
            setPassword(value);
          }}
          onCancel={() => setShowUnlock(false)}
        />
      </main>
    );
  }

  // A rejected password unmounts the whole session, clearing its snapshot,
  // pending confirmations and credential drafts before another unlock.
  return <DatabaseSession password={password} onUnauthorized={rejectPassword} />;
}

function DatabaseSession({ password, onUnauthorized }) {
  const [actionError, setActionError] = useState("");
  const [status, setStatus] = useState(null);
  const [loading, setLoading] = useState(true);
  const [switchBusy, setSwitchBusy] = useState(false);
  const [showCutoverConfirm, setShowCutoverConfirm] = useState(false);
  const [showRollbackConfirm, setShowRollbackConfirm] = useState(false);
  const [error, setError] = useState(null);
  const [lastRefresh, setLastRefresh] = useState(null);
  const refreshController = useRef(null);
  const [refreshing, setRefreshing] = useState(false);
  const refresh = useCallback(({ force = false } = {}) => {
    if (!password || (refreshController.current && !force)) return;
    if (force) refreshController.current?.abort();
    const controller = new AbortController();
    refreshController.current = controller;
    return api.get("/api/settings/database/engine", {
      headers: { "x-9r-password": password },
      signal: controller.signal,
    }).then((snapshot) => {
      if (controller.signal.aborted) return;
      if (!snapshot || !isString(snapshot.activeEngine)) throw new Error("Database status response is incomplete.");
      setStatus(snapshot);
      setLastRefresh(new Date());
      setError(null);
    }).catch((err) => {
      if (controller.signal.aborted) return;
      if (err?.status === 401) {
        onUnauthorized();
        return;
      }
      // Keep the status-load message independent of the server response body.
      setError(err?.status ? `Failed to load (${err.status})` : err?.message || "Failed to load database status.");
    }).finally(() => {
      if (!controller.signal.aborted) {
        refreshController.current = null;
        setLoading(false);
        setRefreshing(false);
      }
    });
  }, [password, onUnauthorized]);

  useEffect(() => {
    refresh();
    const t = setInterval(refresh, REFRESH_MS);
    return () => {
      clearInterval(t);
      refreshController.current?.abort();
      refreshController.current = null;
    };
  }, [refresh]);

  async function switchEngine(rollback) {
    if (switchBusy) return;
    const label = rollback ? "Rollback" : "Cutover";
    setSwitchBusy(true);
    setActionError("");
    try {
      const body = await api.post(
        rollback ? "/api/settings/database/rollback" : "/api/settings/database/cutover",
        rollback ? { force: true } : {},
        { headers: { "content-type": "application/json", "x-9r-password": password } },
      );
      if (!body?.ok) setActionError(body?.error || `${label} failed.`);
      else await refresh({ force: true });
    } catch (caught) {
      if (caught?.status === 401) {
        onUnauthorized();
        return;
      }
      // Polls update the snapshot independently of a failed migration.
      setActionError(
        caught?.body?.error
        || (caught?.status ? `${label} failed (${caught.status})` : caught?.message)
        || `${label} failed.`,
      );
    } finally {
      setSwitchBusy(false);
      setShowCutoverConfirm(false);
      setShowRollbackConfirm(false);
    }
  }

  if (loading) {
    return (
      <main className="mx-auto flex w-full max-w-6xl flex-col gap-4">
        <PageHeader icon="database" title="Database Settings" subtitle="Loading..." />
        <p role="status" className="text-[13px] text-dd-muted">Loading database status…</p>
      </main>
    );
  }

  // A failed switch can leave the active engine uncertain. Refreshing the
  // snapshot is always read-only and never repeats the cutover or rollback.
  const retryStatus = (
    <Button
      size="sm"
      icon="refresh"
      variant="secondary"
      loading={refreshing}
      onClick={() => {
        setRefreshing(true);
        refresh({ force: true });
      }}
    >
      Retry status
    </Button>
  );

  return (
    <main className="mx-auto flex w-full max-w-6xl flex-col gap-4" aria-label="Database settings">
      <PageHeader
        icon="database"
        title="Database Settings"
        subtitle="Choose between the local SQLite engine and an opt-in PostgreSQL cluster."
        actions={
          <span className="text-xs text-dd-muted">
            Last successful refresh: {lastRefresh ? lastRefresh.toLocaleTimeString() : "Not loaded"}
          </span>
        }
      />

      {error ? (
        <Card padding={false}>
          <CardContent className="flex flex-wrap items-center justify-between gap-2">
            <p role="alert" className="text-[13px] text-dd-danger">{error}{status ? " Showing the last successful snapshot." : " Database status is unknown."}</p>
            {retryStatus}
          </CardContent>
        </Card>
      ) : null}

      {status && <>
      {/* Keep the operator cap distinct from the running engine. Localized
          cutover times can wrap in full without widening the page. */}
      <Card padding="sm">
        <dl aria-label="Engine status" className="grid gap-x-4 gap-y-1.5 text-[13px] text-dd-muted sm:grid-cols-[1fr_1fr_2fr]">
          <div className="flex min-w-0 justify-between gap-x-3 sm:block">
            <dt>Active engine</dt>
            <dd className="font-semibold text-dd-text">{status.activeEngine || "Unknown"}</dd>
          </div>
          <div className="flex min-w-0 justify-between gap-x-3 sm:block">
            <dt>Cluster version (operator cap)</dt>
            <dd className="font-semibold text-dd-text">{String(status.databasePgVersion ?? "Unknown")}</dd>
          </div>
          <div className="flex min-w-0 justify-between gap-x-3 sm:block">
            <dt className="shrink-0">Last cutover</dt>
            <dd className="min-w-0 text-right font-semibold text-dd-text [overflow-wrap:anywhere] sm:text-left">
              {status.databaseCutoverAt ? new Date(status.databaseCutoverAt).toLocaleString() : "never"}
              {status.databaseCutoverSchemaVersion ? (
                <span className="font-normal text-dd-muted"> · schema v{status.databaseCutoverSchemaVersion}</span>
              ) : null}
            </dd>
          </div>
        </dl>
      </Card>

      {status?.servingFallback ? (
        <Card padding={false}>
          <CardHeader icon="warning" title="Serving SQLite" subtitle="databaseEngine is postgres but this process fell back to the local file" />
          <CardContent>
            <p className="text-[13px] text-dd-text">
              Settings still say PostgreSQL. This process could not open the cluster and is reading the pre-cutover SQLite file. New writes here will not land on PG.
            </p>
          </CardContent>
        </Card>
      ) : null}

      {status?.databaseEngineError ? (
        <Card padding={false}>
          <CardHeader icon="error" title="Engine error" subtitle="The runtime is on SQLite because the PG boot failed" />
          <CardContent>
            <p className="break-words font-mono text-[13px] text-dd-text">{status.databaseEngineError}</p>
          </CardContent>
        </Card>
      ) : null}

      {/* Trim horizontal padding on narrow startup actions, keeping touch height and wrapping. */}
      <div className="min-w-0 max-sm:[&_.flex-wrap>button]:px-1 max-sm:[&_.flex-wrap>button]:gap-1">
        <StartupConfiguration
          startupEnv={status?.startupEnv}
          password={password}
          onUnauthorized={onUnauthorized}
          onSaved={(startupEnv) => setStatus((previous) => ({ ...previous, startupEnv }))}
        />
      </div>
      <PostgresConnectionTarget
        effective={{
          host: status?.postgresHost || status?.startupEnv?.effective?.host || "",
          port: status?.postgresPort || status?.startupEnv?.effective?.port || "5432",
          database: status?.postgresDatabase || status?.startupEnv?.effective?.database || "",
          user: status?.postgresUser || status?.startupEnv?.effective?.user || "",
          sslmode: status?.postgresSslmode || status?.startupEnv?.effective?.sslmode || "require",
        }}
        password={password}
        onUnauthorized={onUnauthorized}
        onPersisted={() => refresh({ force: true })}
      />

      <CapabilityMatrix features={status?.databasePgFeatures || {}} effective={status?.effectiveCapabilities || {}} />

      <Card padding={false}>
        <CardHeader icon="swap_horiz" title="Switch engine" subtitle="Rollback restores the cutover snapshot. Later PostgreSQL writes will stay in PostgreSQL." />
        <CardContent className="flex flex-wrap items-center gap-2">
          {actionError && (
            <div className="flex w-full flex-wrap items-center justify-between gap-2">
              <p role="alert" className="text-[13px] text-dd-danger">{actionError}</p>
              {!error && retryStatus}
            </div>
          )}
          <Button
            size="sm"
            variant="primary"
            icon="play_arrow"
            onClick={() => setShowCutoverConfirm(true)}
            disabled={switchBusy || status?.activeEngine === "postgres"}
          >
            Cut over to Postgres
          </Button>
          <Button
            size="sm"
            variant="ghost"
            icon="undo"
            onClick={() => setShowRollbackConfirm(true)}
            disabled={switchBusy || status?.activeEngine !== "postgres" || !status?.snapshots?.length}
          >
            Switch back to SQLite
          </Button>
        </CardContent>
      </Card>

      </>}
      {showCutoverConfirm ? (
        <ConfirmDialog
          open
          title="Cut over to Postgres"
          message="This will mirror every SQLite table to the target cluster, flip the runtime to PG, and persist the change. The process takes a few seconds to a few minutes depending on DB size."
          confirmLabel="Cut over"
          tone="danger"
          pending={switchBusy}
          pendingLabel="Cutting over…"
          onConfirm={() => switchEngine(false)}
          onCancel={() => setShowCutoverConfirm(false)}
        />
      ) : null}

      {showRollbackConfirm ? (
        <ConfirmDialog
          open
          title="Switch back to SQLite"
          message="This restores SQLite as of the cutover snapshot. Writes made while PostgreSQL was live (keys, usage, settings) are not copied back. The PG cluster is left untouched."
          confirmLabel="Rollback"
          tone="danger"
          pending={switchBusy}
          pendingLabel="Rolling back…"
          onConfirm={() => switchEngine(true)}
          onCancel={() => setShowRollbackConfirm(false)}
        />
      ) : null}
    </main>
  );
}
