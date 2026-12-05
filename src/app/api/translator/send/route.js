import { getProviderConnections, updateProviderConnection } from "@/lib/localDb.js";
import { resolveConnectionProxyConfig } from "@/lib/network/connectionProxy.js";
import { getExecutor } from "open-sse/index.js";
import { isChatProvider } from "open-sse/providers/chatCapability.js";
import { sanitizeErrorMessage } from "open-sse/utils/error.js";
import { withRequestCorrelation } from "@/sse/utils/requestCorrelation.js";
import { runWithAppTlsRuntime } from "@/sse/services/tlsRuntime.js";
import { providerRefreshContext } from "@/shared/utils/providerCredentialContext.js";
import { refreshAntigravityConnection } from "@/shared/services/providerCredentials.js";
import { runtimeOptions } from "@/sse/services/tokenRefresh.js";

async function persistRefreshedCredentials(connection, newCredentials) {
  const updateData = {};

  if (newCredentials.accessToken) updateData.accessToken = newCredentials.accessToken;
  if (newCredentials.refreshToken) updateData.refreshToken = newCredentials.refreshToken;
  if (newCredentials.idToken) updateData.idToken = newCredentials.idToken;
  if (newCredentials.lastRefreshAt) updateData.lastRefreshAt = newCredentials.lastRefreshAt;
  if (newCredentials.expiresIn) {
    updateData.expiresIn = newCredentials.expiresIn;
    updateData.expiresAt = new Date(Date.now() + newCredentials.expiresIn * 1000).toISOString();
  } else if (newCredentials.expiresAt) {
    updateData.expiresAt = newCredentials.expiresAt;
  }

  const providerSpecificUpdates = {
    ...(newCredentials.providerSpecificData || {}),
    ...(newCredentials.copilotToken ? { copilotToken: newCredentials.copilotToken } : null),
    ...(newCredentials.copilotTokenExpiresAt ? { copilotTokenExpiresAt: newCredentials.copilotTokenExpiresAt } : null)
  };
  if (Object.keys(providerSpecificUpdates).length > 0) {
    updateData.providerSpecificData = {
      ...(connection.providerSpecificData || {}),
      ...providerSpecificUpdates
    };
  }

  if (Object.keys(updateData).length > 0) {
    if (connection.provider === "codex") {
      const result = await updateProviderConnection(connection.id, updateData, {
        expectedRefreshContext: providerRefreshContext(connection),
        returnCommitResult: true
      });
      return result?.applied === true;
    }
    await updateProviderConnection(connection.id, updateData);
  }
  return true;
}

async function POSTHandler(request) {
  try {
    const { provider, model, body } = await request.json();

    if (!provider || !model || !body) {
      return Response.json({ success: false, error: "provider, model, and body required" }, { status: 400 });
    }
    // A provider without a chat transport would fall back to the OpenAI executor
    // and receive this body plus the connection's key.
    if (!isChatProvider(provider)) {
      return Response.json({ success: false, error: `Provider ${provider} does not serve chat requests` }, { status: 400 });
    }

    const connections = await getProviderConnections({ provider });
    const connection = connections.find((c) => c.isActive !== false);
    if (!connection) {
      return Response.json({ success: false, error: `No active connection for provider: ${provider}` }, { status: 400 });
    }
    const resolvedProxy = await resolveConnectionProxyConfig(connection.providerSpecificData || {});
    const proxyOptions = {
      connectionProxyEnabled: resolvedProxy.connectionProxyEnabled === true,
      connectionProxyUrl: resolvedProxy.connectionProxyUrl || "",
      connectionNoProxy: resolvedProxy.connectionNoProxy || "",
      vercelRelayUrl: resolvedProxy.vercelRelayUrl || "",
      strictProxy: resolvedProxy.strictProxy === true,
      disableEnvProxy: resolvedProxy.disableEnvProxy === true
    };

    const credentials = {
      id: provider === "codex" ? connection.id : undefined,
      apiKey: connection.apiKey,
      accessToken: connection.accessToken,
      refreshToken: connection.refreshToken,
      idToken: connection.idToken,
      lastRefreshAt: connection.lastRefreshAt,
      connectionId: connection.id,
      copilotToken: connection.providerSpecificData?.copilotToken,
      copilotTokenExpiresAt: connection.providerSpecificData?.copilotTokenExpiresAt,
      projectId: connection.projectId,
      providerSpecificData: {
        ...(connection.providerSpecificData || {}),
        ...proxyOptions
      }
    };

    const executor = getExecutor(provider);
    const stream = body.stream !== false;

    // Browser-TLS executors (chatgpt-web, lmarena) build their native client in
    // download mode from a `getDataDir` callback carried by the TLS scope. Their
    // own `runWithTlsProxyOptions` scope passes no callback and inherits the
    // enclosing one, so this app boundary opens the scope for the whole
    // lifecycle: first dispatch, credential refresh, and the single retry.
    // Proxy options are never inherited by a nested scope, so the connection's
    // selected policy resolved above still reaches every executor unchanged, and
    // no callback is added to the credentials, body or wire.
    return await runWithAppTlsRuntime(proxyOptions, async () => {
      let { response } = await executor.execute({ model, body, stream, credentials, proxyOptions });

      // Auto-refresh token on 401/403 and retry (same as chatCore.js)
      if (response.status === 401 || response.status === 403) {
        let newCredentials;
        let committed = false;
        if (provider === "antigravity" || provider === "agy") {
          // Stored Antigravity credentials must be dispatched and committed under the shared lease.
          // A refresh failure leaves the original upstream 401/403 response in place.
          newCredentials = await refreshAntigravityConnection(connection, proxyOptions).catch(() => null);
          committed = Boolean(newCredentials);
        } else {
          // The app's frozen refresh runtime options let Codex claim its persisted
          // grant and xAI/grok-cli run the app exchange; without them both fail closed.
          newCredentials = await executor.refreshCredentials(credentials, console, proxyOptions, runtimeOptions);
          committed = (newCredentials?.accessToken || newCredentials?.copilotToken) &&
            await persistRefreshedCredentials(connection, newCredentials);
        }
        if (committed && (newCredentials?.accessToken || newCredentials?.copilotToken)) {
          if (provider === "antigravity" || provider === "agy") {
            Object.assign(credentials, {
              accessToken: newCredentials.accessToken,
              refreshToken: newCredentials.refreshToken,
              idToken: newCredentials.idToken,
              lastRefreshAt: newCredentials.lastRefreshAt,
              projectId: newCredentials.projectId,
              providerSpecificData: { ...(newCredentials.providerSpecificData || {}), ...proxyOptions }
            });
          } else {
            Object.assign(credentials, newCredentials);
          }
          ({ response } = await executor.execute({ model, body, stream, credentials, proxyOptions }));
        }
      }

      if (!response.ok) {
        await response.body?.cancel().catch(() => {});
        const details = `Upstream provider returned HTTP ${response.status}`;
        console.error(`[Translator] Provider error ${response.status}: ${details}`);
        return Response.json({ success: false, error: `Provider error: ${response.status}`, details }, { status: response.status });
      }

      return new Response(response.body, {
        headers: {
          "Content-Type": "text/event-stream",
          "Cache-Control": "no-cache",
          "Connection": "keep-alive"
        }
      });
    });
  } catch (error) {
    const message = sanitizeErrorMessage(error?.message || "Translator request failed");
    console.error(`[Translator] Send error: ${message}`);
    return Response.json({ success: false, error: message }, { status: 500 });
  }
}

export const POST = withRequestCorrelation(POSTHandler);
