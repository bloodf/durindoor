"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import PropTypes from "prop-types";
import Modal from "@/shared/ui/components/Modal.jsx";
import Button from "@/shared/ui/components/Button.jsx";
import Input from "@/shared/ui/components/Input.jsx";
import Select from "@/shared/ui/components/Select.jsx";
import { useCopyToClipboard } from "@/shared/hooks/useCopyToClipboard";
import {
  createOAuthFlowLifecycle,
  oauthProxySelection,
} from "@/shared/utils/oauthFlowLifecycle";
import { post } from "@/shared/utils/api";

/**
 * A reply the client could not read.
 *
 * Where the old code parsed a reply strictly, the shared client parses it
 * strictly too, so an unreadable body fails with the JSON parse error.
 * `SyntaxError` names that failure in every runtime: the built-in
 * `SyntaxError` of `JSON.parse` and the `SyntaxError` DOMException a browser
 * raises. A transport failure is a `TypeError` and an abort carries its own
 * reason, so neither is mistaken for an unreadable reply.
 */
function isUnreadableReply(error) {
  return error?.name === "SyntaxError";
}

/**
 * Start one social login attempt.
 *
 * The reply carries the flow id, the state and the browser URL, so it is read
 * strictly. An unreadable reply cannot start a flow and is reported with the
 * fixed initialization label, and a reply that parsed to `null` keeps failing
 * on the property read instead of gaining a default, exactly like the old code
 * did. A rejected reply reports the server's own message when it sent one,
 * else the fixed label.
 */
async function authorizeSocialFlow(payload, signal) {
  try {
    return await post("/api/oauth/kiro/social-authorize", payload, {
      signal,
      strictJson: true,
      parseEmptyJson: true,
    });
  } catch (error) {
    // Only an HTTP rejection carries a status; a transport failure and an
    // abort keep their own message.
    if (Object.hasOwn(error, "status")) {
      // A JSON `null` error body still fails on this property read instead of gaining a default.
      throw new Error(error.body.error || "Failed to initialize Kiro authentication");
    }
    // The reply could not be read, so the attempt never started.
    if (isUnreadableReply(error)) {
      throw new Error("Failed to initialize Kiro authentication");
    }
    throw error;
  }
}

/**
 * One social-exchange write.
 *
 * The poll read its reply strictly, so an unreadable body failed with the JSON
 * parse error, while the manual callback read its reply tolerantly, because
 * it only ever used the body of a rejected reply. A rejected reply reports
 * the server's own message, else the fixed label, and a JSON `null` body
 * keeps failing on the property read instead of gaining a default, exactly
 * like the old code did.
 */
async function exchangeSocialCode(payload, signal, { strict = true } = {}) {
  try {
    return await post("/api/oauth/kiro/social-exchange", payload, {
      signal,
      // The old manual callback read `response.json().catch(() => ({}))`, so an
      // empty or non-JSON error body fell back to "Authentication failed". The
      // `{}` fallback restores that; a parsed JSON `null` still stays `null`.
      ...(strict ? { strictJson: true, parseEmptyJson: true } : { jsonParseFallback: {} }),
    });
  } catch (error) {
    // Only an HTTP rejection carries a status; a transport failure and an
    // abort keep their own message.
    if (!Object.hasOwn(error, "status")) throw error;
    // A JSON `null` error body still fails on this property read instead of gaining a default.
    throw new Error(error.body.error || "Authentication failed");
  }
}

/**
 * Kiro Google/GitHub flow with one cancellable browser attempt at a time.
 * The server binds PKCE, provider, and proxy selection to the returned flow id.
 */
export default function KiroSocialOAuthModal({
  isOpen,
  provider,
  onSuccess,
  onClose,
  proxyPools = [],
  proxyPoolsReady = false,
}) {
  const [step, setStep] = useState("loading");
  const [authUrl, setAuthUrl] = useState("");
  const [callbackUrl, setCallbackUrl] = useState("");
  const [userCode, setUserCode] = useState("");
  const [error, setError] = useState(null);
  const [selectedProxyPoolId, setSelectedProxyPoolId] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const { copied, copy } = useCopyToClipboard();
  const lifecycleRef = useRef(null);
  const selectedProxyPoolIdRef = useRef("");
  const cancelChainRef = useRef(Promise.resolve());
  const pollTimerRef = useRef(null);
  const latestRef = useRef(null);
  if (lifecycleRef.current === null) lifecycleRef.current = createOAuthFlowLifecycle();

  useEffect(() => {
    latestRef.current = { isOpen, onClose, onSuccess, provider, proxyPoolsReady };
  }, [isOpen, onClose, onSuccess, provider, proxyPoolsReady]);

  const cancelServerFlow = useCallback((flow) => {
    clearTimeout(pollTimerRef.current);
    pollTimerRef.current = null;
    const cancel = async () => {
      if (!flow?.flowId) return;
      const controller = new AbortController();
      const timeout = setTimeout(() => controller.abort(), 5_000);
      try {
        await post("/api/oauth/kiro/cancel", { flowId: flow.flowId, state: flow.expectedState }, { signal: controller.signal });
      } catch {
        // The flow may already have been consumed by a successful exchange.
      } finally {
        clearTimeout(timeout);
      }
    };
    cancelChainRef.current = cancelChainRef.current.then(cancel, cancel);
    return cancelChainRef.current;
  }, []);

  const finishError = useCallback((flow, message) => {
    if (lifecycleRef.current.settle(flow, () => {
      setError(message);
      setStep("error");
    })) {
      void cancelServerFlow(flow);
    }
  }, [cancelServerFlow]);

  const openTrackedPopup = useCallback((flow, url) => {
    if (!flow || !url) return null;
    const popup = window.open("", "kiro_oauth_popup", "width=600,height=700");
    if (popup) {
      try {
        popup.opener = null;
        popup.location.href = url;
      } catch {
        popup.close();
        return null;
      }
    }
    lifecycleRef.current.bindPopup(flow, popup);
    return popup;
  }, []);

  const startFlow = useCallback(async (flow) => {
    const lifecycle = lifecycleRef.current;
    try {
      const data = await authorizeSocialFlow({
        provider: flow.socialProvider,
        mode: "device",
        ownerId: flow.ownerId,
        ...oauthProxySelection(flow.proxyPoolId),
      }, flow.controller.signal);
      if (!lifecycle.isActive(flow)) return;
      if (!lifecycle.bindFlowId(flow, data.flowId) || !lifecycle.bindState(flow, data.state)) {
        throw new Error("OAuth server returned an incomplete flow");
      }
      setAuthUrl(data.authUrl);
      setUserCode(data.userCode || "");
      setStep("polling");
      openTrackedPopup(flow, data.authUrl);
      let interval = Math.max(1, Number(data.interval) || 5) * 1000;
      const poll = async () => {
        if (!lifecycle.isActive(flow)) return;
        if (Date.now() >= data.expiresAt) return finishError(flow, "Authorization expired. Please try again.");
        try {
          const result = await exchangeSocialCode({ flowId: flow.flowId, state: flow.expectedState }, flow.controller.signal);
          if (!lifecycle.isActive(flow)) return;
          if (result.success) {
            lifecycle.settle(flow, () => { setStep("success"); latestRef.current.onSuccess?.(); });
            return;
          }
          if (!result.pending) throw new Error(result.error || "Authentication failed");
          if (result.error === "slow_down") interval += 5000;
          pollTimerRef.current = setTimeout(poll, interval);
        } catch (error) {
          if (lifecycle.isActive(flow)) finishError(flow, error.message || "Authentication failed");
        }
      };
      pollTimerRef.current = setTimeout(poll, interval);
    } catch (startError) {
      if (lifecycle.isActive(flow)) {
        finishError(flow, startError instanceof Error ? startError.message : "Authentication failed");
      }
    }
  }, [finishError, openTrackedPopup]);

  const restartFlow = useCallback(async (proxyPoolId) => {
    const options = latestRef.current;
    if (!options.isOpen || !options.provider || !options.proxyPoolsReady) return;
    selectedProxyPoolIdRef.current = proxyPoolId;
    setSelectedProxyPoolId(proxyPoolId);
    setAuthUrl("");
    setCallbackUrl("");
    setError(null);
    setStep("loading");
    const { flow, previous } = lifecycleRef.current.begin({
      proxyPoolId,
      socialProvider: options.provider,
    });
    await cancelServerFlow(previous);
    if (lifecycleRef.current.isActive(flow)) await startFlow(flow);
  }, [cancelServerFlow, startFlow]);

  useEffect(() => {
    if (isOpen && provider && proxyPoolsReady) {
      const timer = setTimeout(() => { void restartFlow(""); }, 0);
      return () => {
        clearTimeout(timer);
        const previous = lifecycleRef.current.cancel("flow-context-changed");
        void cancelServerFlow(previous);
      };
    }
    if (!isOpen) {
      selectedProxyPoolIdRef.current = "";
      const previous = lifecycleRef.current.cancel("modal-closed");
      void cancelServerFlow(previous);
    }
    return undefined;
  }, [cancelServerFlow, isOpen, provider, proxyPoolsReady, restartFlow]);

  useEffect(() => () => {
    const previous = lifecycleRef.current.cancel("unmounted");
    void cancelServerFlow(previous);
  }, [cancelServerFlow]);

  const handleManualSubmit = async () => {
    const lifecycle = lifecycleRef.current;
    const flow = lifecycle.current();
    if (!flow) return;
    setSubmitting(true);
    try {
      setError(null);
      const url = new URL(callbackUrl);
      const code = url.searchParams.get("code");
      const state = url.searchParams.get("state");
      const callbackError = url.searchParams.get("error");
      if (callbackError) throw new Error(url.searchParams.get("error_description") || callbackError);
      if (!code) throw new Error("No authorization code found in URL");
      if (state !== flow.expectedState) {
        throw new Error("OAuth callback state did not match this login attempt");
      }
      if (!lifecycle.claimCallback(flow, { code, state })) return;

      await exchangeSocialCode({ code, state, flowId: flow.flowId }, flow.controller.signal, { strict: false });
      if (!lifecycle.isActive(flow)) return;
      if (lifecycle.settle(flow, () => {
        setStep("success");
        latestRef.current.onSuccess?.();
      })) {
        void cancelServerFlow(flow);
      }
    } catch (submitError) {
      if (lifecycle.isActive(flow)) {
        finishError(flow, submitError instanceof Error ? submitError.message : "Authentication failed");
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleClose = useCallback(async () => {
    const previous = lifecycleRef.current.cancel("user-closed");
    await cancelServerFlow(previous);
    latestRef.current.onClose();
  }, [cancelServerFlow]);

  const providerName = provider === "google" ? "Google" : "GitHub";
  const activeProxyPools = proxyPools.filter((pool) => pool.isActive === true);

  return (
    <Modal surfaceClassName="max-[480px]:max-h-[calc(100dvh-2rem)] max-[480px]:w-full max-[480px]:max-w-none border-dd-border bg-dd-surface shadow-dd-elevated [&>header]:bg-dd-surface-2" open={isOpen} title={`Connect Kiro via ${providerName}`} onClose={() => { void handleClose(); }} size="lg" pending={submitting} closeOnEscape={!submitting} closeOnOverlay={!submitting}>
      <span className="sr-only" aria-live="polite">{copied ? "Copied to clipboard" : ""}</span>
      <div className="flex flex-col gap-3">
        {!proxyPoolsReady && <LoadingState title="Loading routing options…" />}

        {proxyPoolsReady && activeProxyPools.length > 0 && (step === "loading" || step === "input" || step === "polling") && (
          <div className="flex flex-col gap-1.5">
            <label htmlFor="kiro-proxy-pool" className="text-xs font-medium text-dd-muted">Routing proxy pool</label>
            <Select size="sm" id="kiro-proxy-pool" value={selectedProxyPoolId} disabled={submitting} onChange={(value) => { void restartFlow(value); }} options={[{ value: "", label: "Direct connection" }, ...activeProxyPools.map((pool) => ({ value: pool.id, label: pool.name }))]} />
          </div>
        )}

        {proxyPoolsReady && step === "loading" && <LoadingState title="Initializing…" message={`Setting up ${providerName} authentication`} />}

        {(step === "polling" || step === "input") && (
          <div className="flex min-w-0 flex-col gap-2 text-[13px] text-dd-text">
            {step === "polling" ? (
              <p>Open the authorization page and complete sign in{userCode ? ` using code ${userCode}` : ""}.</p>
            ) : (
              <p className="font-medium">1. Open this URL in your browser</p>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <div className="min-w-0 flex-1 basis-40">
                <Input size="sm" value={authUrl} readOnly aria-label="Authorization URL" className="font-mono text-xs" />
              </div>
              <Button size="sm" variant="secondary" icon={copied === "auth_url" ? "check" : "content_copy"} disabled={submitting} onClick={() => copy(authUrl, "auth_url")}>
                {step === "polling" ? "Copy URL" : "Copy"}
              </Button>
              <Button size="sm" variant="ghost" icon="open_in_new" disabled={submitting} onClick={() => openTrackedPopup(lifecycleRef.current.current(), authUrl)}>Open</Button>
            </div>
          </div>
        )}

        {step === "polling" && (
          <p className="flex items-center gap-2 text-[13px] text-dd-muted" role="status">
            <span aria-hidden="true" className="material-symbols-outlined animate-spin text-[18px] leading-none">progress_activity</span>
            Waiting for authorization…
          </p>
        )}

        {step === "input" && (
          <>
            <Input size="sm" label="2. Paste callback URL" value={callbackUrl} disabled={submitting} onChange={(event) => setCallbackUrl(event.target.value)} placeholder="kiro://kiro.kiroAgent/authenticate-success?code=...&state=..." className="font-mono text-xs" />
            <div className="flex flex-wrap justify-end gap-2">
              <Button size="sm" variant="ghost" onClick={() => { void handleClose(); }} disabled={submitting}>Cancel</Button>
              <Button size="sm" variant="primary" loading={submitting} disabled={!callbackUrl} onClick={() => { void handleManualSubmit(); }}>Connect</Button>
            </div>
          </>
        )}

        {step === "success" && (
          <ResultState tone="success" icon="check_circle" title="Connected successfully" message={`Kiro account via ${providerName} connected.`} actions={<Button size="sm" variant="primary" onClick={() => { void handleClose(); }}>Done</Button>} />
        )}
        {step === "error" && (
          <ResultState tone="danger" icon="error" title="Connection failed" message={error} actions={<><Button size="sm" variant="ghost" onClick={() => { void handleClose(); }}>Cancel</Button><Button size="sm" variant="secondary" onClick={() => { void restartFlow(selectedProxyPoolIdRef.current); }}>Try again</Button></>} />
        )}
      </div>
    </Modal>
  );
}

function LoadingState({ title, message }) {
  return (
    <div role="status" aria-live="polite" className="py-3 text-center">
      <span aria-hidden="true" className="material-symbols-outlined animate-spin text-[24px] leading-none text-dd-accent">progress_activity</span>
      <h3 className="mt-2 text-sm font-semibold text-dd-text">{title}</h3>
      {message ? <p className="mt-1 text-xs text-dd-muted">{message}</p> : null}
    </div>
  );
}

function ResultState({ tone, icon, title, message, actions }) {
  const color = tone === "success" ? "text-dd-success" : "text-dd-danger";
  return (
    <div className="py-3 text-center">
      <span aria-hidden="true" className={`material-symbols-outlined text-[28px] leading-none ${color}`}>{icon}</span>
      <h3 className="mt-2 text-sm font-semibold text-dd-text">{title}</h3>
      <p role={tone === "danger" ? "alert" : undefined} aria-live={tone === "danger" ? "assertive" : undefined} className={`mt-1 break-words text-[13px] ${color}`}>{message}</p>
      <div className="mt-3 flex flex-wrap justify-center gap-2">{actions}</div>
    </div>
  );
}

KiroSocialOAuthModal.propTypes = {
  isOpen: PropTypes.bool.isRequired,
  provider: PropTypes.oneOf(["google", "github"]).isRequired,
  onSuccess: PropTypes.func,
  onClose: PropTypes.func.isRequired,
  proxyPools: PropTypes.arrayOf(PropTypes['shape']({
    id: PropTypes.string,
    name: PropTypes.string,
    isActive: PropTypes.bool,
  })),
  proxyPoolsReady: PropTypes.bool,
};
