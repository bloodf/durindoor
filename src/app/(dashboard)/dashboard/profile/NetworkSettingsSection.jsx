"use client";

import { requestSettings } from "@/store/settingsStore";

import { useState } from "react";
import Button from "@/shared/ui/components/Button.jsx";
import { Card, CardContent, CardHeader } from "@/shared/ui/components/Card.jsx";
import Disclosure from "@/shared/ui/components/Disclosure.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Toggle from "@/shared/ui/components/Toggle.jsx";
import api from "@/shared/utils/api";
import { statusClass } from "./profileHelpers.js";

/**
 * Network tab: outbound proxy, proxy test URL, and Firecrawl endpoint. Mounts
 * only after saved settings load, so the drafts start from that snapshot.
 */
export default function NetworkSettingsSection({ activeTab, settings, setSettings, loading, confirmPassword }) {
  const [proxyForm, setProxyForm] = useState(() => ({
    outboundProxyUrl: settings?.outboundProxyUrl || "",
    outboundNoProxy: settings?.outboundNoProxy || "",
    proxyTestUrl: settings?.proxyTestUrl || ""
  }));
  const [firecrawlUrl, setFirecrawlUrl] = useState(() => settings?.firecrawlBaseUrl || "");
  const [firecrawlUrlStatus, setFirecrawlUrlStatus] = useState({ type: "", message: "" });
  const [firecrawlUrlLoading, setFirecrawlUrlLoading] = useState(false);
  const [proxyStatus, setProxyStatus] = useState({ type: "", message: "" });
  const [proxyLoading, setProxyLoading] = useState(false);
  const [proxyTestLoading, setProxyTestLoading] = useState(false);

  const updateFirecrawlUrl = async (e) => {
    e.preventDefault();
    const value = firecrawlUrl.trim();
    if (value) {
      try {
        new URL(value);
      } catch {
        setFirecrawlUrlStatus({ type: "error", message: "Invalid URL" });
        return;
      }
    }
    setFirecrawlUrlLoading(true);
    setFirecrawlUrlStatus({ type: "", message: "" });
    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ firecrawlBaseUrl: value || "" })
      });
      const data = await res.json();
      if (res.ok) {
        setSettings((prev) => ({ ...prev, firecrawlBaseUrl: data?.firecrawlBaseUrl || "" }));
        setFirecrawlUrl(data?.firecrawlBaseUrl || "");
        setFirecrawlUrlStatus({ type: "success", message: "Firecrawl URL saved" });
      } else {
        setFirecrawlUrlStatus({ type: "error", message: data.error || "Failed to save Firecrawl URL" });
      }
    } catch (err) {
      setFirecrawlUrlStatus({ type: "error", message: "An error occurred" });
    } finally {
      setFirecrawlUrlLoading(false);
    }
  };

  const updateOutboundProxy = async (e) => {
    e.preventDefault();
    if (settings.outboundProxyEnabled !== true || proxyLoading || proxyTestLoading) return;
    setProxyLoading(true);
    setProxyStatus({ type: "", message: "" });

    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          outboundProxyUrl: proxyForm.outboundProxyUrl,
          outboundNoProxy: proxyForm.outboundNoProxy,
          proxyTestUrl: proxyForm.proxyTestUrl.trim()
        }),
        confirmPassword
      });

      const data = await res.json();
      if (res.ok) {
        setSettings((prev) => ({ ...prev, ...data }));
        setProxyStatus({ type: "success", message: "Proxy settings applied" });
      } else {
        setProxyStatus({ type: "error", message: data.error || "Failed to update proxy settings" });
      }
    } catch (err) {
      setProxyStatus({ type: "error", message: "An error occurred" });
    } finally {
      setProxyLoading(false);
    }
  };

  const saveProxyTestUrl = async (event) => {
    event.preventDefault();
    setProxyLoading(true);
    setProxyStatus({ type: "", message: "" });
    try {
      const response = await requestSettings( {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ proxyTestUrl: proxyForm.proxyTestUrl.trim() })
      });
      const data = await response.json();
      if (response.ok) {
        const proxyTestUrl = data?.proxyTestUrl ?? proxyForm.proxyTestUrl.trim();
        setSettings((prev) => ({ ...prev, proxyTestUrl }));
        setProxyForm((prev) => ({ ...prev, proxyTestUrl }));
      }
      setProxyStatus(response.ok
        ? { type: "success", message: "Test URL saved" }
        : { type: "error", message: data.error || "Failed to save test URL" });
    } catch {
      setProxyStatus({ type: "error", message: "Failed to save test URL" });
    } finally {
      setProxyLoading(false);
    }
  };

  const testOutboundProxy = async () => {
    if (settings.outboundProxyEnabled !== true || proxyLoading || proxyTestLoading) return;

    const proxyUrl = (proxyForm.outboundProxyUrl || "").trim();
    if (!proxyUrl) {
      setProxyStatus({ type: "error", message: "Please enter a Proxy URL to test" });
      return;
    }

    setProxyTestLoading(true);
    setProxyStatus({ type: "", message: "" });

    try {
      const data = await api.post("/api/settings/proxy-test", { proxyUrl, testUrl: proxyForm.proxyTestUrl });
      if (data?.ok) {
        setProxyStatus({
          type: "success",
          message: `Proxy test OK (${data.status}) in ${data.elapsedMs}ms`
        });
      } else {
        setProxyStatus({
          type: "error",
          message: data?.error || "Proxy test failed"
        });
      }
    } catch (err) {
      setProxyStatus({
        type: "error",
        message: err?.status !== undefined ? (err.body?.error || "Proxy test failed") : "An error occurred"
      });
    } finally {
      setProxyTestLoading(false);
    }
  };

  const updateOutboundProxyEnabled = async (outboundProxyEnabled) => {
    setProxyLoading(true);
    setProxyStatus({ type: "", message: "" });

    try {
      const res = await requestSettings({
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ outboundProxyEnabled }),
        confirmPassword
      });

      const data = await res.json();
      if (res.ok) {
        setSettings((prev) => ({ ...prev, ...data }));
        setProxyStatus({
          type: "success",
          message: outboundProxyEnabled ? "Proxy enabled" : "Proxy disabled"
        });
      } else {
        setProxyStatus({ type: "error", message: data.error || "Failed to update proxy settings" });
      }
    } catch (err) {
      setProxyStatus({ type: "error", message: "An error occurred" });
    } finally {
      setProxyLoading(false);
    }
  };

  const proxyEnabled = settings.outboundProxyEnabled === true;
  const busy = loading || proxyLoading || proxyTestLoading;
  const editProxy = (key, value) => {
    setProxyForm((prev) => ({ ...prev, [key]: value }));
    setProxyStatus({ type: "", message: "" });
  };
  const testDestination = (
    <Disclosure title="Proxy test destination" summary={settings.proxyTestUrl ? "Custom" : "Default"}>
      <div className="flex flex-wrap items-start gap-2">
        <div className="min-w-0 flex-1 basis-56">
          <Input label="Test URL" hint="Use an HTTPS destination or leave blank for the default." placeholder="https://google.com/"
            value={proxyForm.proxyTestUrl} onChange={(event) => editProxy("proxyTestUrl", event.target.value)} disabled={busy} />
        </div>
        {!proxyEnabled ? <Button type="submit" size="sm" className="sm:mt-5" loading={proxyLoading} disabled={busy}>Save test URL</Button> : null}
      </div>
    </Disclosure>
  );

  return (
    <section role="tabpanel" aria-label="Network settings" hidden={activeTab !== "network"} className="flex flex-col gap-4">
      <Card padding={false}>
        <CardHeader icon="lan" title="Outbound connections" />
        <CardContent className="space-y-3">
          <Toggle label="Outbound Proxy" description="Use a proxy for OAuth and provider requests."
            checked={proxyEnabled} onChange={updateOutboundProxyEnabled} disabled={busy} />
          {/* One save owns the entire proxy draft when enabled. The test URL can also be set independently. */}
          <form onSubmit={proxyEnabled ? updateOutboundProxy : saveProxyTestUrl} className="space-y-3 border-t border-dd-border-subtle pt-2">
            {proxyEnabled ? (
              <div className="grid gap-3 pt-1 md:grid-cols-2">
                <Input label="Proxy URL" hint="Leave blank to inherit the environment proxy." placeholder="http://127.0.0.1:7897"
                  value={proxyForm.outboundProxyUrl} onChange={(event) => editProxy("outboundProxyUrl", event.target.value)} disabled={busy} />
                <Input label="No Proxy" hint="Separate hostnames or domains with commas." placeholder="localhost,127.0.0.1"
                  value={proxyForm.outboundNoProxy} onChange={(event) => editProxy("outboundNoProxy", event.target.value)} disabled={busy} />
              </div>
            ) : null}
            {testDestination}
            {proxyEnabled ? (
              <div className="flex flex-wrap items-center justify-end gap-2">
                <Button size="sm" variant="secondary" loading={proxyTestLoading} disabled={busy} onClick={testOutboundProxy}>Test proxy URL</Button>
                <Button size="sm" type="submit" variant="primary" loading={proxyLoading} disabled={busy}>Apply</Button>
              </div>
            ) : null}
          </form>
          {proxyStatus.message ? <p role="status" className={`text-xs ${statusClass(proxyStatus)}`}>{proxyStatus.message}</p> : null}
          <div className="border-t border-dd-border-subtle pt-2">
            <Disclosure title="Firecrawl endpoint" summary={settings.firecrawlBaseUrl ? "Custom" : "Default"}>
              <form onSubmit={updateFirecrawlUrl} className="flex flex-wrap items-start gap-2">
                <div className="min-w-0 flex-1 basis-56">
                  <Input label="Firecrawl URL" hint="Leave blank to use FIRECRAWL_BASE_URL." placeholder="https://api.firecrawl.dev"
                    value={firecrawlUrl} onChange={(event) => { setFirecrawlUrl(event.target.value); setFirecrawlUrlStatus({ type: "", message: "" }); }}
                    disabled={loading || firecrawlUrlLoading} />
                </div>
                <Button type="submit" size="sm" className="sm:mt-5" loading={firecrawlUrlLoading}>Save</Button>
              </form>
            </Disclosure>
            {firecrawlUrlStatus.message ? <p role="status" className={`text-xs ${statusClass(firecrawlUrlStatus)}`}>{firecrawlUrlStatus.message}</p> : null}
          </div>
        </CardContent>
      </Card>
    </section>
  );
}
