"use client";

import { useUiV5 } from "@/shared/ui/v5/production/uiVersion.js";

import { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal";
import Button from "@/shared/ui/components/Button";
import Input from "@/shared/ui/components/Input";
import Select from "@/shared/ui/components/Select";
import Textarea from "@/shared/ui/components/Textarea";
import IconButton from "@/shared/ui/components/IconButton";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import {
  createOAuthFlowLifecycle,
  oauthProxySelection
} from "@/shared/utils/oauthFlowLifecycle";
import { parseOAuthResponse, oauthResponseError } from "@/shared/utils/oauthResponse";
import api from "@/shared/utils/api";
import { buildOAuthRedirectUri } from "@/lib/oauth/redirectUri";

const DEVICE_CODE_PROVIDERS = new Set([
"github",
"qwen",
"kiro",
"kimi-coding",
"kimi-ai",
"kilocode",
"codebuddy-cn",
"qoder",
"qoder-cn",
"grok-cli",
"ghe-copilot",
"amazon-q",
"muse-code",
"workbuddy",
"freebuff",
"minimax-code"]
);
const FIXED_PORT_PROVIDERS = new Set(["codex", "xai"]);
const STATELESS_CALLBACK_PROVIDERS = new Set(["cline", "clinepass"]);
function isLoopbackHostname(hostname) {
  return ["localhost", "127.0.0.1", "::1", "[::1]"].includes(hostname);
}


function errorMessage(error, fallback = "Authentication failed") {
  return error instanceof Error && error.message ? error.message : fallback;
}

/**
 * Read an OAuth JSON reply.
 *
 * Residual raw transport: this payload contract belongs to the neighboring
 * `oauthResponse.js` module, which also renders the plain-text body a proxy
 * or tunnel can return on an HTTP error. The shared client drops a body it
 * cannot parse, so the OAuth calls that surface that text keep their own
 * transport instead of losing the message.
 */
async function readJson(response) {
  const data = await parseOAuthResponse(response);
  if (!response.ok) throw new Error(oauthResponseError(response, data));
  return data;
}

/**
 * A rejected reply carries the shared client's parsed body; a transport or
 * abort failure carries no body and must keep propagating instead of turning
 * into an empty successful read.
 */
function httpErrorBody(error) {
  if (!error || !Object.hasOwn(error, "body")) throw error;
  return error.body;
}

/**
 * Runs an OAuth attempt as a single cancellable generation.
 *
 * Proxy selection is captured when the generation starts. Later callbacks use
 * only the server-issued flow id, so a stale render or browser event cannot
 * replace routing, PKCE, redirect, or provider metadata during exchange.
 */
export default function OAuthModal({
  isOpen,
  provider,
  providerInfo,
  onPasteToken,
  onSuccess,
  onClose,
  oauthMeta,
  idcConfig,
  proxyPools = [],
  proxyPoolsReady = false,
  connectionId = null
}) {
  const uiV5 = useUiV5();
  const [step, setStep] = useState("waiting");
  const [authData, setAuthData] = useState(null);
  const [callbackUrl, setCallbackUrl] = useState("");
  const [error, setError] = useState(null);
  const [isDeviceCode, setIsDeviceCode] = useState(false);
  const [deviceData, setDeviceData] = useState(null);
  const [polling, setPolling] = useState(false);
  const [selectedProxyPoolId, setSelectedProxyPoolId] = useState("");
  const [codexFingerprintMode, setCodexFingerprintMode] = useState("session");
  // Codex signs in two ways: browser PKCE on the fixed callback port, or the
  // headless device flow. The device flow needs no reachable callback port, so
  // it is the option for a remote dashboard.
  const [codexSignInMethod, setCodexSignInMethod] = useState("browser");
  const [minimaxCodeRegion, setMinimaxCodeRegion] = useState("en");
  const [grokSignInMethod, setGrokSignInMethod] = useState("device");
  const [grokAuthJson, setGrokAuthJson] = useState("");
  const [grokAccounts, setGrokAccounts] = useState([]);
  const [grokSelectedKey, setGrokSelectedKey] = useState("");
  const { copied, copy } = useCopyToClipboard();

  const lifecycleRef = useRef(null);
  const selectedProxyPoolIdRef = useRef("");
  const closingRef = useRef(false);
  const stopChainRef = useRef(Promise.resolve());
  const latestRef = useRef(null);
  if (lifecycleRef.current === null) lifecycleRef.current = createOAuthFlowLifecycle();

  useEffect(() => {
    latestRef.current = {
      idcConfig,
      isOpen,
      oauthMeta,
      onClose,
      onSuccess,
      provider,
      proxyPoolsReady,
      connectionId,
      codexFingerprintMode,
      codexSignInMethod,
      minimaxCodeRegion,
      grokSignInMethod
    };
  }, [codexFingerprintMode, codexSignInMethod, grokSignInMethod, idcConfig, isOpen, minimaxCodeRegion, oauthMeta, onClose, onSuccess, provider, proxyPoolsReady, connectionId]);

  const resetView = useCallback(() => {
    setAuthData(null);
    setCallbackUrl("");
    setDeviceData(null);
    setError(null);
    setIsDeviceCode(false);
    setPolling(false);
    setStep("waiting");
    setGrokAuthJson("");
    setGrokAccounts([]);
    setGrokSelectedKey("");
  }, []);

  const stopFixedProxy = useCallback((flow) => {
    const stop = async () => {
      if (!flow?.flowId) return;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);
      try {
        const action = FIXED_PORT_PROVIDERS.has(flow.provider) ? "stop-proxy" : "cancel";
        // The stop reply is never read: the shared client normalizes the
        // transport and a rejected reply is swallowed below, exactly like the
        // previous inline fetch.
        await api.post(`/api/oauth/${flow.provider}/${action}`, {
          flowId: flow.flowId,
          state: flow.expectedState
        }, { signal: controller.signal });
      } catch {


        // The flow may already be consumed, or the callback server may have
        // stopped itself. Cancellation is bounded so a restart cannot hang.
      } finally {clearTimeout(timeout);}
    };
    stopChainRef.current = stopChainRef.current.then(stop, stop);
    return stopChainRef.current;
  }, []);

  const finishSuccess = useCallback((flow) => {
    if (lifecycleRef.current.settle(flow, () => {
      setPolling(false);
      setStep("success");
      latestRef.current.onSuccess?.();
    })) {
      void stopFixedProxy(flow);
    }
  }, [stopFixedProxy]);

  const finishError = useCallback((flow, message) => {
    if (lifecycleRef.current.settle(flow, () => {
      setPolling(false);
      setError(message);
      setStep("error");
    })) {
      void stopFixedProxy(flow);
    }
  }, [stopFixedProxy]);

  const exchangeClaimedCallback = useCallback(async (flow, code, state, endpoint = "exchange") => {
    const lifecycle = lifecycleRef.current;
    try {
      // Residual raw POST: this payload contract belongs to oauthResponse.js.
      const response = await fetch(`/api/oauth/${flow.provider}/${endpoint}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ code, state, flowId: flow.flowId }),
        signal: flow.controller.signal
      });
      await readJson(response);
      if (lifecycle.isActive(flow)) finishSuccess(flow);
    } catch (exchangeError) {
      if (lifecycle.isActive(flow)) finishError(flow, errorMessage(exchangeError));
    }
  }, [finishError, finishSuccess]);

  const processCallback = useCallback((flow, data, options) => {
    const lifecycle = lifecycleRef.current;
    if (!lifecycle.claimCallback(flow, data, options)) return;
    if (data.error) {
      finishError(flow, data.errorDescription || data.error);
      return;
    }
    const code = data.token || data.code;
    if (!code) {
      finishError(flow, "OAuth callback did not contain an authorization code");
      return;
    }
    void exchangeClaimedCallback(flow, code, data.state);
  }, [exchangeClaimedCallback, finishError]);

  const pollDeviceCode = useCallback(async (flow, initialInterval, expiresInSeconds) => {
    const lifecycle = lifecycleRef.current;
    let interval = Number.isFinite(initialInterval) && initialInterval > 0 ? initialInterval : 5;
    const durationMs = Number.isFinite(expiresInSeconds) && expiresInSeconds > 0 ?
    expiresInSeconds * 1000 :
    120_000;
    const deadline = Date.now() + durationMs;
    setPolling(true);

    while (lifecycle.isActive(flow) && Date.now() < deadline) {
      if (!(await lifecycle.wait(flow, interval * 1000))) return;
      try {
        // Residual raw POST: this payload contract belongs to oauthResponse.js.
        const response = await fetch(`/api/oauth/${flow.provider}/poll`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ flowId: flow.flowId }),
          signal: flow.controller.signal
        });
        const data = await parseOAuthResponse(response);
        if (!lifecycle.isActive(flow)) return;
        if (data.success) {
          finishSuccess(flow);
          return;
        }
        if (data.error === "slow_down") {
          interval = Math.min(interval + 5, 30);
          continue;
        }
        if (data.error === "authorization_pending" || !data.error && response.ok) continue;
        throw new Error(oauthResponseError(response, data));
      } catch (pollError) {
        if (lifecycle.isActive(flow)) finishError(flow, errorMessage(pollError));
        return;
      }
    }
    if (lifecycle.isActive(flow)) finishError(flow, "Authorization timeout");
  }, [finishError, finishSuccess]);

  const pollFixedPortStatus = useCallback(async (flow) => {
    const lifecycle = lifecycleRef.current;
    for (let attempt = 0; attempt < 200 && lifecycle.isActive(flow); attempt += 1) {
      if (!(await lifecycle.wait(flow, 1500))) return;
      try {
        // Residual raw POST: this payload contract belongs to oauthResponse.js.
        const response = await fetch(`/api/oauth/${flow.provider}/poll-status`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            flowId: flow.flowId,
            state: flow.expectedState
          }),
          signal: flow.controller.signal
        });
        const data = await parseOAuthResponse(response);
        if (!lifecycle.isActive(flow)) return;
        if (!response.ok) {
          finishError(flow, oauthResponseError(response, data));
          return;
        }
        if (data.status === "done") {
          finishSuccess(flow);
          return;
        }
        if (data.status === "error") {
          finishError(flow, data.error || "Authentication failed");
          return;
        }
      } catch (pollError) {
        if (pollError?.name === "AbortError") return;
        // A temporary local-server/network error should not end the flow.
      }
    }
    if (lifecycle.isActive(flow)) finishError(flow, "Authentication timeout");
  }, [finishError, finishSuccess]);

  const startOAuthFlow = useCallback(async (flow) => {
    const lifecycle = lifecycleRef.current;
    const options = latestRef.current;
    const selection = oauthProxySelection(flow.proxyPoolId);
    try {
      const grokMethod = flow.provider === "grok-cli" ? options.grokSignInMethod : null;
      if (grokMethod === "import") {
        setIsDeviceCode(false);
        setStep("grok-import");
        return;
      }
      if ((DEVICE_CODE_PROVIDERS.has(flow.provider) && grokMethod !== "browser") ||
        (flow.provider === "codex" && options.codexSignInMethod === "device"))
      {
        setIsDeviceCode(true);
        const request = {
          ...selection,
          ownerId: flow.ownerId,
          ...(flow.provider === "minimax-code" ? { region: options.minimaxCodeRegion } : null),
          ...((flow.provider === "kiro" || flow.provider === "amazon-q") && options.idcConfig?.startUrl ?
          {
            startUrl: options.idcConfig.startUrl,
            region: options.idcConfig.region,
            authMethod: "idc"
          } : null),
          ...(flow.provider === "ghe-copilot" && options.oauthMeta?.gheUrl ?
          { gheUrl: options.oauthMeta.gheUrl } : null),
          ...(flow.provider === "codex" ?
          { codexFingerprintMode: options.codexFingerprintMode } : null)
        };
        // Residual raw POST: this payload contract belongs to oauthResponse.js.
        const response = await fetch(`/api/oauth/${flow.provider}/device-code`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(request),
          signal: flow.controller.signal
        });
        const data = await readJson(response);
        if (!lifecycle.isActive(flow)) return;
        if (!lifecycle.bindFlowId(flow, data.flowId)) {
          throw new Error("OAuth server did not return a flow id");
        }
        setDeviceData(data);
        const verificationUrl = data.verification_uri_complete || data.verification_uri;
        if (verificationUrl) window.open(verificationUrl, "_blank", "noopener,noreferrer");
        void pollDeviceCode(flow, data.interval, data.expires_in);
        return;
      }

      // The hosted flag is an optional read: a rejected or unusable reply
      // keeps the local flow. `defaultHeaders: false` keeps the bare read and
      // `skipErrorBody: true` leaves a rejected body unread, so only the status
      // decides. A transport or abort failure carries no body and keeps
      // propagating instead of becoming a local flow.
      const mode = await api
        .get("/api/deployment-mode", {
          cache: "no-store",
          defaultHeaders: false,
          skipErrorBody: true,
          signal: flow.controller.signal
        })
        .catch(httpErrorBody);
      // Hosted mode is opt-in: anything but an explicit `hosted: true` keeps
      // the local flow. Server routes enforce hosted restrictions themselves.
      const hosted = mode?.hosted === true;
      const appPort = window.location.port || (window.location.protocol === "https:" ? "443" : "80");
      // Claude uses Anthropic's registered manual-code callback, not the
      // dashboard origin. Other hosted providers use the public dashboard URL.
      const redirectUri = buildOAuthRedirectUri(window.location, flow.provider, hosted);
      // Residual raw POST: this payload contract belongs to oauthResponse.js.
      const response = await fetch(`/api/oauth/${flow.provider}/authorize`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          redirectUri,
          ownerId: flow.ownerId,
          ...selection,
          ...((options.oauthMeta || grokMethod === "browser") ? {
            meta: {
              ...(options.oauthMeta || {}),
              ...(grokMethod === "browser" ? { signInMode: "browser" } : null)
            }
          } : null),
          ...(flow.provider === "codex" ? { codexFingerprintMode: options.codexFingerprintMode } : null),
          ...(options.connectionId ? { connectionId: options.connectionId } : null)
        }),
        signal: flow.controller.signal
      });
      const data = await readJson(response);
      if (!lifecycle.isActive(flow)) return;
      if (!lifecycle.bindState(flow, data.state) || !lifecycle.bindFlowId(flow, data.flowId)) {
        throw new Error("OAuth server returned an incomplete flow");
      }
      if (!data.authUrl) {
        if (data.flowType === "device_code") {
          throw new Error(`Provider ${flow.provider} uses device login but is not wired in the OAuth modal`);
        }
        throw new Error("No authorization URL returned from OAuth provider");
      }

      const browserIsLoopback = isLoopbackHostname(window.location.hostname);
      let fixedProxyActive = false;
      let serverSide = false;
      if (!hosted && FIXED_PORT_PROVIDERS.has(flow.provider) && (flow.provider !== "codex" || browserIsLoopback)) {
        // Residual raw POST: this payload contract belongs to oauthResponse.js.
        const proxyResponse = await fetch(`/api/oauth/${flow.provider}/start-proxy`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ flowId: flow.flowId, appPort }),
          signal: flow.controller.signal
        });
        const proxyData = await parseOAuthResponse(proxyResponse);
        if (!lifecycle.isActive(flow)) {
          await stopFixedProxy(flow);
          return;
        }
        if (!proxyResponse.ok) throw new Error(oauthResponseError(proxyResponse, proxyData));
        if (proxyData.success !== true || proxyData.serverSide !== true) {
          const port = flow.provider === "xai" ? "56121" : "1455";
          const reason = proxyData.reason === "port_busy" ?
          `Port ${port} is in use; close the conflicting process and retry` :
          "Could not bind the fixed OAuth callback to this login attempt";
          throw new Error(reason);
        }
        fixedProxyActive = proxyData.success === true;
        serverSide = proxyData.serverSide === true;
        flow.fixedProxySession = fixedProxyActive && serverSide;
      }

      setAuthData({
        authUrl: data.authUrl,
        flowId: flow.flowId,
        state: data.state,
        codexServerSide: flow.provider === "codex" && serverSide,
        xaiServerSide: flow.provider === "xai" && serverSide
      });
      const isLocalhost = browserIsLoopback;
      const manualCallback = new URL(data.authUrl).searchParams.get("redirect_uri") === "http://localhost:51121/oauth-callback" || ["claude", "cline", "devin-desktop", "zed-hosted"].includes(flow.provider);
      const canUsePopup = !manualCallback && (fixedProxyActive ||
      !FIXED_PORT_PROVIDERS.has(flow.provider) && isLocalhost);
      if (canUsePopup) {
        const popup = window.open(data.authUrl, "oauth_popup", "width=600,height=700");
        lifecycle.bindPopup(flow, popup);
        setStep(popup ? "waiting" : "input");
      } else {
        setStep("input");
        window.open(data.authUrl, "_blank", "noopener,noreferrer");
      }
      if (serverSide) void pollFixedPortStatus(flow);
    } catch (startError) {
      if (lifecycle.isActive(flow)) finishError(flow, errorMessage(startError));
    }
  }, [finishError, pollDeviceCode, pollFixedPortStatus, stopFixedProxy]);

  const restartFlow = useCallback(async (proxyPoolId) => {
    const options = latestRef.current;
    if (!options.isOpen || !options.provider || !options.proxyPoolsReady) return;
    selectedProxyPoolIdRef.current = proxyPoolId;
    setSelectedProxyPoolId(proxyPoolId);
    resetView();
    const { flow, previous } = lifecycleRef.current.begin({
      provider: options.provider,
      proxyPoolId
    });
    await stopFixedProxy(previous);
    if (!lifecycleRef.current.isActive(flow)) return;
    await startOAuthFlow(flow);
  }, [resetView, startOAuthFlow, stopFixedProxy]);

  useEffect(() => {
    if (isOpen && provider && proxyPoolsReady) {
      // Deferring one task lets React StrictMode run its probe cleanup before
      // any irreversible device-code/provider request leaves the browser.
      const timer = setTimeout(() => {void restartFlow("");}, 0);
      return () => {
        clearTimeout(timer);
        const previous = lifecycleRef.current.cancel("flow-context-changed");
        void stopFixedProxy(previous);
      };
    }
    if (!isOpen) {
      selectedProxyPoolIdRef.current = "";
      const previous = lifecycleRef.current.cancel("modal-closed");
      void stopFixedProxy(previous);
    }
    return undefined;
  }, [isOpen, provider, proxyPoolsReady, restartFlow, stopFixedProxy]);

  useEffect(() => () => {
    const previous = lifecycleRef.current.cancel("unmounted");
    void stopFixedProxy(previous);
  }, [stopFixedProxy]);

  useEffect(() => {
    if (!isOpen) return undefined;
    const handleMessage = (event) => {
      const lifecycle = lifecycleRef.current;
      const flow = lifecycle.current();
      if (flow?.provider === "cline") return;
      let callbackEvent = event;
      if (
      flow &&
      STATELESS_CALLBACK_PROVIDERS.has(flow.provider) &&
      !event?.data?.data?.state &&
      event?.origin === window.location.origin &&
      event?.source === flow.popup &&
      event?.data?.type === "oauth_callback")
      {
        callbackEvent = {
          ...event,
          data: {
            ...event.data,
            data: { ...event.data.data, state: flow.expectedState }
          }
        };
      }
      if (!lifecycle.acceptsPostMessage(flow, callbackEvent, window.location.origin)) return;
      processCallback(flow, callbackEvent.data.data);
    };
    const handleFreshCallback = (data) => {
      const lifecycle = lifecycleRef.current;
      const flow = lifecycle.current();
      if (flow?.provider === "cline" || !lifecycle.acceptsCallback(flow, data, { requireFresh: true })) return;
      processCallback(flow, data, { requireFresh: true });
    };
    const handleStorage = (event) => {
      if (event.key !== "oauth_callback" || !event.newValue) return;
      try {
        handleFreshCallback(JSON.parse(event.newValue));
      } catch {

        // Ignore malformed cross-tab callback data.
      } finally {localStorage.removeItem("oauth_callback");
      }
    };

    window.addEventListener("message", handleMessage);
    window.addEventListener("storage", handleStorage);
    let channel = null;
    try {
      channel = new BroadcastChannel("oauth_callback");
      channel.onmessage = (event) => handleFreshCallback(event.data);
    } catch {

      // BroadcastChannel is optional; postMessage/localStorage remain available.
    }try {
      const stored = localStorage.getItem("oauth_callback");
      if (stored) handleFreshCallback(JSON.parse(stored));
      localStorage.removeItem("oauth_callback");
    } catch {

      // localStorage may be disabled.
    }
    return () => {
      window.removeEventListener("message", handleMessage);
      window.removeEventListener("storage", handleStorage);
      channel?.close();
    };
  }, [isOpen, processCallback]);

  const handleProxyPoolChange = (proxyPoolId) => {
    void restartFlow(proxyPoolId);
  };

  const handleCodexFingerprintModeChange = (mode) => {
    setCodexFingerprintMode(mode);
    if (latestRef.current) latestRef.current.codexFingerprintMode = mode;
    void restartFlow(selectedProxyPoolIdRef.current);
  };

  const handleCodexSignInMethodChange = (method) => {
    setCodexSignInMethod(method);
    if (latestRef.current) latestRef.current.codexSignInMethod = method;
    void restartFlow(selectedProxyPoolIdRef.current);
  };

  const handleMinimaxRegionChange = (region) => {
    setMinimaxCodeRegion(region);
    if (latestRef.current) latestRef.current.minimaxCodeRegion = region;
    void restartFlow(selectedProxyPoolIdRef.current);
  };

  const handleGrokSignInMethodChange = (method) => {
    setGrokSignInMethod(method);
    if (latestRef.current) latestRef.current.grokSignInMethod = method;
    void restartFlow(selectedProxyPoolIdRef.current);
  };

  const listGrokAccounts = async () => {
    setError(null);
    try {
      // Residual raw POST: this payload contract belongs to oauthResponse.js.
      const response = await fetch("/api/oauth/grok-cli/import-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ authJson: grokAuthJson, preview: true, ...oauthProxySelection(selectedProxyPoolIdRef.current) })
      });
      const data = await readJson(response);
      const accounts = Array.isArray(data.accounts) ? data.accounts : [];
      setGrokAccounts(accounts);
      setGrokSelectedKey(accounts[0] || "");
    } catch (listError) {
      setGrokAccounts([]);
      setError(errorMessage(listError));
    }
  };

  const importGrokAccount = async () => {
    setError(null);
    try {
      // Residual raw POST: this payload contract belongs to oauthResponse.js.
      const response = await fetch("/api/oauth/grok-cli/import-token", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          authJson: grokAuthJson,
          selectedKey: grokSelectedKey,
          ...oauthProxySelection(selectedProxyPoolIdRef.current)
        })
      });
      await readJson(response);
      latestRef.current.onSuccess?.();
      await handleClose();
    } catch (importError) {
      setError(errorMessage(importError));
    }
  };

  const handleManualSubmit = async () => {
    const lifecycle = lifecycleRef.current;
    const flow = lifecycle.current();
    if (!flow?.expectedState) return;
    try {
      setError(null);
      const input = callbackUrl.trim();
      if (input.startsWith("eyJ") && input.includes(".")) {
        const callback = { code: input, state: flow.expectedState };
        if (lifecycle.claimCallback(flow, callback)) {
          await exchangeClaimedCallback(flow, input, flow.expectedState);
        }
        return;
      }
      if (provider === "claude" && input && !input.includes("://") && !input.includes("?") && !input.includes("code=")) {
        const callback = { code: input, state: flow.expectedState };
        if (lifecycle.claimCallback(flow, callback)) {
          await exchangeClaimedCallback(flow, input, flow.expectedState);
        }
        return;
      }
      if (provider === "xai" && input && !input.includes("://") && !input.includes("?") && !input.includes("code=")) {
        const callback = { code: input, state: flow.expectedState };
        if (lifecycle.claimCallback(flow, callback)) {
          await exchangeClaimedCallback(
            flow,
            input,
            flow.expectedState,
            flow.fixedProxySession ? "manual-code" : "exchange"
          );
        }
        return;
      }
      if (provider === "zed-hosted") {
        // Zed redirects to its native-app loopback with `user_id` and an
        // encrypted `access_token`, not an OAuth `code`. The server parses the
        // pasted URL or query string, so send it whole.
        if (!input.includes("access_token=")) {
          throw new Error("Paste the full Zed callback URL, including access_token");
        }
        const callback = { code: input, state: flow.expectedState };
        if (lifecycle.claimCallback(flow, callback)) {
          await exchangeClaimedCallback(flow, input, flow.expectedState);
        }
        return;
      }
      if (provider === "kimchi" && input && !input.includes("://") && !input.includes("?")) {
        const callback = { code: input, state: flow.expectedState };
        if (lifecycle.claimCallback(flow, callback)) {
          await exchangeClaimedCallback(flow, input, flow.expectedState);
        }
        return;
      }

      const url = new URL(input);
      if (provider === "openference") {
        const expected = new URL(buildOAuthRedirectUri(window.location, provider));
        if (url.origin !== expected.origin || url.pathname !== expected.pathname) {
          throw new Error("OAuth callback URL did not match this login attempt");
        }
      }
      const code = url.searchParams.get("code");
      const token = url.searchParams.get("token");
      const state = url.searchParams.get("state") || (
      STATELESS_CALLBACK_PROVIDERS.has(provider) ? flow.expectedState : null);
      const callbackError = url.searchParams.get("error");
      if (callbackError) throw new Error(url.searchParams.get("error_description") || callbackError);
      if (!code && !token) {
        throw new Error(
          provider === "xai" ?
          "Paste the callback URL or copied xAI code" :
          provider === "kimchi" ?
          "No Kimchi token found in URL" :
          "No authorization code found in URL"
        );
      }
      if (state !== flow.expectedState) {
        throw new Error("OAuth callback state did not match this login attempt");
      }
      processCallback(flow, { code: token || code, state });
    } catch (manualError) {
      if (lifecycle.isActive(flow)) finishError(flow, errorMessage(manualError));
    }
  };

  const handleClose = useCallback(async () => {
    if (closingRef.current) return;
    closingRef.current = true;
    const previous = lifecycleRef.current.cancel("user-closed");
    await stopFixedProxy(previous);
    closingRef.current = false;
    latestRef.current.onClose();
  }, [stopFixedProxy]);

  if (!provider || !providerInfo) return null;
  const isXaiProvider = provider === "xai";
  const isKimchiProvider = provider === "kimchi";
  const isZedHostedProvider = provider === "zed-hosted";
  const deviceLoginUrl = deviceData?.verification_uri_complete || deviceData?.verification_uri || "";
  const modalTitle = isXaiProvider ? "Connect Grok Build OAuth" : `Connect ${providerInfo.name}`;
  const manualPlaceholder = isXaiProvider ?
  "http://127.0.0.1:56121/callback?code=... or copied code" :
  isKimchiProvider ?
  "/callback?token=... or copied token" :
  isZedHostedProvider ?
  "http://127.0.0.1:<port>/?user_id=...&access_token=..." :
  "/callback?code=...";
  const activeProxyPools = proxyPools.filter((pool) => pool.isActive === true);

  return (
    <Modal {...(uiV5 ? { surfaceClassName: "max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" } : {})} open={isOpen} title={modalTitle} onClose={() => {void handleClose();}} size="lg">
      {uiV5 ? <span className="sr-only" aria-live="polite">{copied ? "Copied to clipboard" : ""}</span> : null}
      <div className="flex flex-col gap-5">
        {onPasteToken && <Button variant="secondary" onClick={onPasteToken}>Paste an existing token</Button>}
        {!proxyPoolsReady && (
          <div className="flex items-center gap-2 rounded-dd border border-dd-border-subtle bg-dd-surface-2 px-3 py-2.5 text-[13px] text-dd-muted">
            <span className="material-symbols-outlined animate-spin text-[18px] leading-none" aria-hidden="true">progress_activity</span>
            <span>Loading routing options…</span>
          </div>
        )}

        {proxyPoolsReady && activeProxyPools.length > 0 && (step === "waiting" || step === "input") && (
          <div className="flex flex-col gap-1.5 rounded-dd border border-dd-border-subtle bg-dd-surface-2 p-3">
            <label className="text-xs font-medium uppercase tracking-wider text-dd-muted">
              Routing proxy pool
            </label>
            <Select
              value={selectedProxyPoolId || ""}
              onChange={handleProxyPoolChange}
              aria-label="Routing proxy pool"
              options={[
                { value: "", label: "Direct connection" },
                ...activeProxyPools.map((pool) => ({ value: pool.id, label: pool.name }))
              ]}
            />
          </div>
        )}

        {provider === "grok-cli" && proxyPoolsReady && (step === "waiting" || step === "input" || step === "grok-import") && (
          <Select
            value={grokSignInMethod}
            onChange={handleGrokSignInMethodChange}
            aria-label="Grok sign-in method"
            options={[
              { value: "device", label: "Device code" },
              { value: "browser", label: "Browser — loopback 56122" },
              { value: "import", label: "Import auth.json" }
            ]}
          />
        )}

        {provider === "grok-cli" && step === "grok-import" && (
          <div className="flex flex-col gap-3">
            <p className="text-xs text-dd-muted">Paste ~/.grok/auth.json, list the accounts, then import one. Other accounts in the file are not stored.</p>
            <Textarea label="auth.json" value={grokAuthJson} onChange={(event) => setGrokAuthJson(event.target.value)} rows={4} className="resize-none font-mono" />
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" onClick={() => { void listGrokAccounts(); }}>List accounts</Button>
              <Button variant="primary" disabled={!grokSelectedKey} onClick={() => { void importGrokAccount(); }}>Import selected account</Button>
            </div>
            {grokAccounts.length > 0 && (
              <Select
                value={grokSelectedKey}
                onChange={setGrokSelectedKey}
                aria-label="Grok account"
                options={grokAccounts.map((account) => ({ value: account, label: account }))}
              />
            )}
          </div>
        )}

        {provider === "minimax-code" && proxyPoolsReady && (step === "waiting" || step === "input") && (
          <Select
            value={minimaxCodeRegion}
            onChange={handleMinimaxRegionChange}
            aria-label="MiniMax Code account region"
            options={[
              { value: "en", label: "Global account" },
              { value: "cn", label: "China account" }
            ]}
          />
        )}

        {provider === "codex" && proxyPoolsReady && (step === "waiting" || step === "input") && (
          <div className="flex flex-col gap-3">
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-dd-muted">Sign-in method</span>
              <Select
                value={codexSignInMethod}
                onChange={handleCodexSignInMethodChange}
                aria-label="Sign-in method"
                options={[
                  { value: "browser", label: "Browser — sign in at auth.openai.com" },
                  { value: "device", label: "Device code — no callback port needed" }
                ]}
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <span className="text-xs font-medium text-dd-muted">OAuth fingerprint mode</span>
              <Select
                value={codexFingerprintMode}
                onChange={handleCodexFingerprintModeChange}
                aria-label="OAuth fingerprint mode"
                options={[
                  { value: "off", label: "Off — preserve client identity" },
                  { value: "device", label: "Device — stable installation" },
                  { value: "session", label: "Session — stable account session (recommended)" },
                  { value: "full", label: "Full — stable account thread" }
                ]}
              />
            </div>
          </div>
        )}

        {proxyPoolsReady && (step === "waiting" || step === "input") && !isDeviceCode && (
          <>
            <div className="flex flex-col gap-3 rounded-dd border border-dd-border-subtle bg-dd-surface-2 px-3 py-2.5">
              {step === "waiting" && (
                <div className="flex items-center gap-2 text-[13px] text-dd-text">
                  <span className="material-symbols-outlined animate-spin text-[18px] leading-none text-dd-accent" aria-hidden="true">progress_activity</span>
                  <span>{isXaiProvider ? "Waiting for Grok Build OAuth…" : "Waiting for popup authorization…"}</span>
                </div>
              )}
              {authData?.authUrl && (
                <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                  <div className="min-w-0 flex-1">
                    <Input
                      value={authData.authUrl}
                      readOnly
                      className="font-mono text-[12px]"
                      aria-label="Authorization URL"
                    />
                  </div>
                  <Button
                    variant="secondary"
                    icon={copied === "auth_url" ? "check" : "content_copy"}
                    onClick={() => copy(authData.authUrl, "auth_url")}
                  >
                    Copy
                  </Button>
                  <Button
                    variant="ghost"
                    icon="open_in_new"
                    onClick={() => window.open(authData.authUrl, "_blank", "noopener,noreferrer")}
                  >
                    Open
                  </Button>
                </div>
              )}
            </div>

            <div className="flex items-center gap-3">
              <div className="h-px flex-1 bg-dd-border" />
              <span className="text-xs uppercase tracking-wider text-dd-muted">{provider === "claude" ? "Paste authorization code manually" : "Paste callback URL manually"}</span>
              <div className="h-px flex-1 bg-dd-border" />
            </div>

            <div className="flex flex-col gap-1.5">
              <p className="text-[13px] font-medium text-dd-text">
                Paste the {provider === "claude" ? "Claude authorization code" : provider === "xai" ? "callback URL or copied code" : isKimchiProvider ? "callback URL or copied token" : "callback URL"} here
              </p>
              <p className="text-xs text-dd-muted">
                {provider === "claude"
                  ? "After authorization, copy the code shown by Anthropic and paste it here."
                  : provider === "xai"
                  ? "If xAI shows a code instead of redirecting, paste that code here."
                  : isKimchiProvider
                  ? "After authorization, copy the full callback URL or token from your browser."
                  : isZedHostedProvider
                  ? "Zed redirects to a 127.0.0.1 address that may not load on this machine. Copy the full URL from the address bar anyway."
                  : "After authorization, copy the full URL from your browser."}
              </p>
              <Input
                value={callbackUrl}
                onChange={(event) => setCallbackUrl(event.target.value)}
                placeholder={manualPlaceholder}
                className="font-mono text-[12px]"
                aria-label="Callback URL"
              />
            </div>

            <div className="flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <Button onClick={() => {void handleClose();}} variant="ghost">Cancel</Button>
              <Button
                onClick={() => {void handleManualSubmit();}}
                variant="primary"
                disabled={!callbackUrl || !authData}
                icon="link"
              >
                Connect
              </Button>
            </div>
          </>
        )}

        {proxyPoolsReady && step === "waiting" && isDeviceCode && deviceData && (
          <>
            <div className="flex flex-col gap-4 py-2 text-center">
              <p className="text-[13px] text-dd-muted">Visit the login URL below and authorize:</p>
              <div className="rounded-dd border border-dd-border-subtle bg-dd-surface-2 p-4 text-left">
                <p className="mb-1 text-xs font-medium uppercase tracking-wider text-dd-muted">Login URL</p>
                <div className="flex flex-col items-stretch gap-2 sm:flex-row sm:items-center">
                  <code className="min-w-0 flex-1 break-all font-mono text-[12px] text-dd-text">{deviceLoginUrl}</code>
                  <IconButton
                    icon={copied === "login_url" ? "check" : "content_copy"}
                    label="Copy login URL"
                    onClick={() => copy(deviceLoginUrl, "login_url")}
                    disabled={!deviceLoginUrl}
                  />
                  <IconButton
                    icon="open_in_new"
                    label="Open login URL"
                    onClick={() => window.open(deviceLoginUrl, "_blank", "noopener,noreferrer")}
                    disabled={!deviceLoginUrl}
                  />
                </div>
              </div>
              <div className="rounded-dd border border-dd-accent/40 bg-dd-accent-soft p-4 text-left">
                <p className="mb-1 text-xs font-medium uppercase tracking-wider text-dd-muted">Your code</p>
                <div className="flex items-center justify-between gap-2">
                  <p className="flex-1 text-center font-mono text-2xl font-bold tracking-widest text-dd-accent">{deviceData.user_code}</p>
                  <IconButton
                    icon={copied === "user_code" ? "check" : "content_copy"}
                    label="Copy device code"
                    onClick={() => copy(deviceData.user_code, "user_code")}
                  />
                </div>
              </div>
            </div>
            {polling && (
              <div className="flex items-center justify-center gap-2 text-[13px] text-dd-muted">
                <span className="material-symbols-outlined animate-spin text-[18px] leading-none" aria-hidden="true">progress_activity</span>
                <span>Waiting for authorization…</span>
              </div>
            )}
            <Button onClick={() => {void handleClose();}} variant="ghost">Cancel</Button>
          </>
        )}

        {step === "success" && (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-dd-success/10 text-dd-success">
              <span className="material-symbols-outlined text-[32px] leading-none" aria-hidden="true">check_circle</span>
            </span>
            <h3 className="text-base font-semibold text-dd-text">Connected successfully!</h3>
            <p className="text-[13px] text-dd-muted">Your {providerInfo.name} account has been connected.</p>
            <Button onClick={() => {void handleClose();}} variant="primary" className="w-full sm:w-auto">Done</Button>
          </div>
        )}

        {step === "error" && (
          <div className="flex flex-col items-center gap-3 py-6 text-center">
            <span className="flex size-14 items-center justify-center rounded-full bg-dd-danger/10 text-dd-danger">
              <span className="material-symbols-outlined text-[32px] leading-none" aria-hidden="true">error</span>
            </span>
            <h3 className="text-base font-semibold text-dd-text">Connection failed</h3>
            <p className="text-[13px] text-dd-danger" role="alert">{error}</p>
            <div className="flex w-full flex-col-reverse gap-2 sm:flex-row sm:justify-center">
              <Button onClick={() => {void handleClose();}} variant="ghost">Cancel</Button>
              <Button
                onClick={() => {void restartFlow(selectedProxyPoolIdRef.current);}}
                variant="secondary"
                icon="refresh"
              >
                Try again
              </Button>
            </div>
          </div>
        )}
      </div>
    </Modal>);

}

OAuthModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  provider: PropTypes.string,
  providerInfo: PropTypes['shape']({ name: PropTypes.string }),
  onPasteToken: PropTypes.func,
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired,
  /** Extra metadata bound to the server-side flow during authorization. */
  oauthMeta: PropTypes.object,
  /** Optional Kiro IAM Identity Center device-flow configuration. */
  idcConfig: PropTypes['shape']({
    startUrl: PropTypes.string,
    region: PropTypes.string
  }),
  /** Active proxy pools offered as explicit strict-routing choices. */
  proxyPools: PropTypes.arrayOf(PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    isActive: PropTypes.bool
  })),
  /** Prevents a flow from starting before the async pool lookup completes. */
  proxyPoolsReady: PropTypes.bool,
  /** When set, the flow replaces this existing connection in place (Reconnect). */
  connectionId: PropTypes.string
};