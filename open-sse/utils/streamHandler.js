// Stream handler with disconnect detection - shared for all providers
import { STREAM_FIRST_CHUNK_TIMEOUT_MS, STREAM_STALL_TIMEOUT_MS } from "../config/runtimeConfig.js";
import { dbg, isDebugEnabled } from "./debugLog.js";
import { SSE_COMMENT_KEEPALIVE } from "./sseConstants.js";
import { sanitizeErrorMessage } from "./error.js";
import { createSseFrameDispatcher } from "./sseFrames.js";
import { colorStreamStatus } from "./streamStatusColor.js";

// Get HH:MM:SS timestamp
import { isString } from "../../src/shared/utils/typeChecks.js";
function getTimeString() {
  return new Date().toLocaleTimeString("en-US", { hour12: false, hour: "2-digit", minute: "2-digit", second: "2-digit" });
}

/**
 * Create stream controller with abort and disconnect detection
 * @param {object} options
 * @param {AbortSignal} options.externalSignal - Client signal forwarded into stream lifecycle cleanup
 * @param {function} options.onDisconnect - Callback when client disconnects
 * @param {object} options.log - Logger instance
 * @param {string} options.provider - Provider name
 * @param {string} options.model - Model name
 */
export function createStreamController({ externalSignal, onDisconnect, onError, onComplete, onActivity, log, provider, model, reqTag = "" } = {}) {
  const abortController = new AbortController();
  const startTime = Date.now();
  let disconnected = false;
  let externalAbort = null;
  let interruptionFinalizer = null;


  const clearExternalAbort = () => {
    if (!externalAbort) return;
    externalSignal?.removeEventListener("abort", externalAbort);
    externalAbort = null;
  };

  // Only abnormal terminations are logged; normal completion is covered by "📊 done".
  // isError uses errorLine (always shown, ignores LOG_LEVEL) so failures survive quiet levels.
  const logStream = (symbol, status, isError = false) => {
    const duration = Date.now() - startTime;
    const emit = isError ? log?.errorLine : log?.line;
    if (emit) emit(reqTag, symbol, `${status} · ${provider}/${model} · ${duration}ms`);else
    console.log(`[${getTimeString()}] ${symbol} ${provider}/${model} · ${status} · ${duration}ms`);
  };

  const streamController = {
    signal: abortController.signal,
    startTime,

    isConnected: () => !disconnected,

    /**
     * Register partial-stream accounting before lifecycle callbacks run. This
     * keeps transform snapshots available on disconnect/error without moving
     * chat detail ownership into stream plumbing.
     */
    setInterruptionFinalizer: (finalizer) => {
      interruptionFinalizer = finalizer;
    },

    // Raw upstream activity keeps persistent reservation leases alive.
    // The callback owns throttling so this remains cheap for token-heavy streams.
    handleActivity: () => onActivity?.(),

    // Call when client disconnects
    handleDisconnect: (reason = "client_closed") => {
      if (disconnected) return;
      disconnected = true;
      clearExternalAbort();
      try { interruptionFinalizer?.(reason); } catch (error) {
        console.error("[Stream] Failed to finalize interrupted stream:", error?.message || error);
      }
      logStream("⚡", `${colorStreamStatus("DISCONNECT", "yellow")}: ${reason}`);
      dbg("CTRL", `${provider}/${model} | disconnect=${reason} | dur=${Date.now() - startTime}ms`);

      // Stop upstream work before releasing persistent quota capacity. A delayed
      // abort can re-offer the final slot while the old request still consumes it.
      abortController.abort(reason);
      onDisconnect?.({ reason, duration: Date.now() - startTime });
    },

    // Call when stream completes normally (no line here — "📊 done" is authoritative)
    handleComplete: () => {
      if (disconnected) return;
      disconnected = true;
      clearExternalAbort();

      onComplete?.();
    },

    // Call on error
    handleError: (error) => {
      if (disconnected) return;
      disconnected = true;
      clearExternalAbort();
      try { interruptionFinalizer?.(error); } catch (finalizeError) {
        console.error("[Stream] Failed to finalize interrupted stream:", finalizeError?.message || finalizeError);
      }
      onError?.(error);

      if (error.name === "AbortError") {
        logStream("⚡", colorStreamStatus("ABORTED", "yellow"));
        return;
      }

      logStream("✗", `${colorStreamStatus("ERROR", "red")}: ${sanitizeErrorMessage(error?.message || "stream failed")}`, true);
    },

    abort: (reason) => abortController.abort(reason)
  };

  if (externalSignal) {
    externalAbort = () => {
      const reason = isString(externalSignal.reason) ?
      externalSignal.reason :
      externalSignal.reason?.message || "client_closed";
      streamController.handleDisconnect(reason);
    };
    if (externalSignal.aborted) externalAbort();else
    externalSignal.addEventListener("abort", externalAbort, { once: true });
  }

  return streamController;
}

const COMMENT_KEEPALIVE_BYTES = new TextEncoder().encode(SSE_COMMENT_KEEPALIVE);

function isCommentKeepalive(value) {
  return value?.byteLength === COMMENT_KEEPALIVE_BYTES.byteLength &&
    COMMENT_KEEPALIVE_BYTES.every((byte, index) => value[index] === byte);
}

/**
 * Create transform stream with disconnect detection
 * Wraps existing transform stream and adds abort capability.
 *
 * Stall detection lives in pipeWithDisconnect (tied to upstream byte
 * activity), not here — output of the transform stream may be silent
 * for long periods while raw bytes still flow (e.g. Kiro EventStream
 * binary frames buffering, Claude reasoning streams).
 *
 * onClientBytes/onClientEnd/onClientAbort are an optional timeline tap on the
 * exact bytes reaching the client (regular passthrough plus any synthesized
 * terminal/recovery bytes). They are best-effort: a throwing tap must never
 * drop client bytes or otherwise perturb the stream.
 *
 * keepaliveFrame/keepaliveMs optionally emit a client-format keepalive while
 * the post-translation stream is silent. Pings stop before the first real
 * client byte and on every terminal path; `keepaliveMs=0` disables them.
 *
 * @param {Uint8Array|null} keepaliveFrame - Client-format SSE keepalive bytes.
 * @param {number} keepaliveMs - Keepalive interval; zero disables pings.
 */
export function createDisconnectAwareStream(transformStream, streamController, onAbortTerminal = null, terminalTracker = null, onClientBytes = null, onClientEnd = null, onClientAbort = null, keepaliveFrame = null, keepaliveMs = 0, lineTimeline = false) {
  const reader = transformStream.readable.getReader();
  let terminalEmitted = false;
  const frames = terminalTracker || onClientBytes ? createSseFrameDispatcher([
    (frame) => terminalTracker?.observeParsedClientFrame?.(frame),
  ], { parseFrames: !lineTimeline || !!terminalTracker, lineDelimited: lineTimeline }) : null;
  let keepaliveTimer = null;
  let clientBytesStarted = false;

  // Forward raw client bytes to the timeline tap (if any), fail-open, then
  // enqueue unconditionally — a broken tap must never drop client bytes.
  const combineBatches = (first, second) => first ? {
    text: first.text + (second?.text ?? ""),
    frames: [...first.frames, ...(second?.frames ?? [])],
  } : second;
  const forward = (controller, bytes, trailingBatch) => {
    let batch;
    try { batch = frames?.push(bytes); } catch { /* observers must not drop client bytes */ }
    if (terminalTracker && !terminalTracker.observeParsedClientFrame && batch?.text) {
      terminalTracker.observeClientFrame(batch.text);
    }
    try { onClientBytes?.(bytes, combineBatches(trailingBatch, batch)); } catch { /* fail-open */ }
    controller.enqueue(bytes);
  };
  const flushFrames = () => {
    let batch;
    try { batch = frames?.flush(); } catch { /* fail-open */ }
    if (terminalTracker && !terminalTracker.observeParsedClientFrame && batch?.text) {
      terminalTracker.observeClientFrame(batch.text);
    }
    return batch;
  };
  const end = (batch) => { try { onClientEnd?.(batch); } catch { /* fail-open */ } };
  const abort = (trailingBatch) => {
    const batch = combineBatches(trailingBatch, flushFrames());
    try { onClientAbort?.(batch); } catch { /* fail-open */ }
  };
  const stopKeepalive = () => {
    if (!keepaliveTimer) return;
    clearInterval(keepaliveTimer);
    keepaliveTimer = null;
  };
  const armKeepalive = (controller) => {
    if (clientBytesStarted || keepaliveTimer || !keepaliveFrame || keepaliveMs <= 0) return;
    keepaliveTimer = setInterval(() => {
      if (!streamController.isConnected()) {
        stopKeepalive();
        return;
      }
      try {
        forward(controller, keepaliveFrame);
      } catch {
        stopKeepalive();
      }
    }, keepaliveMs);
    keepaliveTimer.unref?.();
  };

  // Emit a synthesized terminal payload (e.g. Responses response.failed + [DONE]) once
  const emitTerminal = (controller, trailingBatch) => {
    if (terminalEmitted || !onAbortTerminal) return false;
    terminalEmitted = true;
    try {
      const bytes = onAbortTerminal();
      if (bytes) {
        forward(controller, bytes, trailingBatch);
        return true;
      }
    } catch { /* best-effort terminal */ }
    return false;
  };
  const emitClientRecovery = (controller, drop = false, trailingBatch) => {
    if (terminalEmitted || !terminalTracker) return false;
    const bytes = terminalTracker.buildRecoveryBytes(drop ? { drop: true } : undefined);
    if (!bytes) return false;
    terminalEmitted = true;
    forward(controller, bytes, trailingBatch);
    return true;
  };

  return new ReadableStream({
    async pull(controller) {
      streamController.handleClientPull?.();
      armKeepalive(controller);
      if (!streamController.isConnected()) {
        stopKeepalive();
        emitTerminal(controller);
        abort();
        controller.close();
        return;
      }

      try {
        const { done, value } = await reader.read();

        if (done) {
          stopKeepalive();
          const trailingFrames = flushFrames();
          if (emitClientRecovery(controller, false, trailingFrames)) {
            streamController.handleError(new Error("upstream stream ended before client terminal"));
            abort();
          } else {
            streamController.handleComplete();
            end(trailingFrames);
          }
          controller.close();
          return;
        }
        // A relayed heartbeat is not a first byte: the client-format ping stays armed.
        if (!isCommentKeepalive(value)) {
          clientBytesStarted = true;
          stopKeepalive();
        }
        forward(controller, value);
      } catch (error) {
        stopKeepalive();
        const wasConnected = streamController.isConnected();
        // Controller already closed = downstream ended; not an upstream error, skip noisy log.
        const msg0 = error?.message || "";
        const isControllerClosed = msg0.includes("already closed") || msg0.includes("Invalid state");
        if (!isControllerClosed) streamController.handleError(error);
        reader.cancel().catch(() => {});

        const msg = error?.message || "";
        const code = error?.code || error?.cause?.code || "";
        // Treat caller abort and network resets as graceful close.
        // A relay/connect TimeoutError is NOT caller abort and NOT a network
        // close: it must surface as a hard stream error so the client sees
        // truncated SSE as terminal failure, not clean EOF (Codex P2 on
        // OmniRoute#7093 port). Precedence: named TimeoutError blocks rescue.
        const isRelayTimeout = error?.name === "TimeoutError";
        const isNetworkClose = !isRelayTimeout && (
        error.name === "AbortError" ||
        msg.includes("aborted") ||
        msg.includes("socket hang up") ||
        msg.includes("ECONNRESET") ||
        msg.includes("ETIMEDOUT") ||
        msg.includes("EPIPE") ||
        code === "ECONNRESET" ||
        code === "ETIMEDOUT" ||
        code === "EPIPE" ||
        code === "UND_ERR_SOCKET");


        // Graceful close on network/abort, or when a structured terminal is available.
        // Responses passthrough uses its existing abort terminal; all other known
        // client formats synthesize their EOF recovery through terminalTracker.
        try {
          // A stream the transform refused as invalid or cut short ends in-band
          // when the client format has a recovery frame (upstream #3860).
          const refusedStream = code === "invalid_sse_payload" || code === "incomplete_upstream_stream";
          if (!wasConnected || isNetworkClose || onAbortTerminal || (refusedStream && terminalTracker)) {
            // A final marker without its delimiter still counts on disconnect.
            const trailingFrames = flushFrames();
            let recovered = false;
            if (terminalTracker) recovered = emitClientRecovery(controller, true, trailingFrames);
            else recovered = emitTerminal(controller, trailingFrames);
            abort(recovered ? undefined : trailingFrames);
            controller.close();
          } else {
            abort();
            controller.error(error);
          }
        } catch (e) {/* already closed or cancelled */}
      }
    },

    cancel(reason) {
      stopKeepalive();
      streamController.handleDisconnect(reason || "cancelled");
      abort();
      reader.cancel();
    }
  });
}

/**
 * Pre-commit view of the TTFT watchdog for callers that still hold the client
 * response (the single-model account loop). It settles exactly once:
 * - "byte": the first non-empty raw upstream chunk arrived (TTFT is disarmed)
 * - "ttft": the first-byte deadline elapsed with no raw bytes; the watchdog has
 *   already aborted the upstream request when this settles
 * - "ended": the pipe ended, errored or was cancelled before either
 * Local keepalives, preludes and translated output never settle it.
 */
export function createUpstreamStartGate() {
  let resolve;
  let outcome = null;
  const settled = new Promise((r) => {resolve = r;});
  return {
    get outcome() {return outcome;},
    settled,
    observe(event) {
      if (outcome) return;
      outcome = event;
      resolve(event);
    }
  };
}

/**
 * Pipe provider response through transform with disconnect detection.
 *
 * Stall watchdog tracks raw upstream byte activity, not transform output.
 * Reasoning models (Claude thinking via Kiro, etc.) can produce zero SSE
 * output for long stretches while partial EventStream frames keep arriving.
 * Measuring stall on the transform output caused false stalls and the
 * "failed to pipe response" error in Next.
 *
 * The first-byte watchdog uses STREAM_FIRST_CHUNK_TIMEOUT_MS only until raw
 * upstream activity begins. After that, the existing stall watchdog remains
 * authoritative and is reset by every upstream chunk.
 *
 * @param {Response} providerResponse - Response from provider
 * @param {TransformStream} transformStream - Transform stream for SSE
 * @param {object} streamController - Stream controller from createStreamController
 * @param {function|null} onAbortTerminal - Optional synthesized abort terminal
 * @param {number} stallTimeoutMs - Maximum silence between raw upstream chunks
 * @param {object|null} terminalTracker - Fork terminal/recovery tracker
 * @param {function|null} onClientBytes - Optional client-byte observer
 * @param {function|null} onClientEnd - Optional clean-client-end observer
 * @param {function|null} onClientAbort - Optional aborted-client observer
 * @param {Uint8Array|null} keepaliveFrame - Post-translation keepalive bytes.
 * @param {number} keepaliveMs - Keepalive interval; zero disables pings.
 * @param {number} ttftTimeoutMs - Maximum wait for the first raw upstream byte
 * @param {TransformStream|null} emptyTerminalGuard - Optional client terminal guard
 * @param {boolean} lineTimeline - Record client line timing
 * @param {function|null} onUpstreamStart - Optional createUpstreamStartGate().observe
 */
export function pipeWithDisconnect(providerResponse, transformStream, streamController, onAbortTerminal = null, stallTimeoutMs = STREAM_STALL_TIMEOUT_MS, terminalTracker = null, onClientBytes = null, onClientEnd = null, onClientAbort = null, keepaliveFrame = null, keepaliveMs = 0, ttftTimeoutMs = STREAM_FIRST_CHUNK_TIMEOUT_MS, emptyTerminalGuard = null, lineTimeline = false, onUpstreamStart = null) {
  let stallTimer = null;
  let firstChunkTimer = null;
  let chunkCount = 0;
  let totalBytes = 0;
  let lastChunkAt = Date.now();
  let abortMessage = "upstream connection lost";
  const t0 = Date.now();
  const tag = "STREAM";
  const clearStall = () => {
    if (stallTimer) {clearTimeout(stallTimer);stallTimer = null;}
  };
  const clearFirstChunk = () => {
    if (firstChunkTimer) {clearTimeout(firstChunkTimer);firstChunkTimer = null;}
  };
  // Upstream EOF ends both upstream watchdogs, but the request stays open until
  // the client reads the buffered tail. A body nobody pulls would keep its
  // concurrency slot for good (OmniRoute #19764); each client pull restarts this.
  let drainTimer = null;
  const clearDrain = () => {
    if (drainTimer) {clearTimeout(drainTimer);drainTimer = null;}
  };
  const armDrain = () => {
    clearDrain();
    drainTimer = setTimeout(() => {
      drainTimer = null;
      abortMessage = "client stopped reading the stream";
      streamController.handleError?.(new Error(abortMessage));
      streamController.abort?.();
    }, stallTimeoutMs);
    drainTimer.unref?.();
  };
  // Separate TTFT deadline prevents a header-only upstream from consuming the
  // longer inter-chunk stall window; first raw byte permanently disarms it.
  const armFirstChunk = () => {
    clearFirstChunk();
    firstChunkTimer = setTimeout(() => {
      firstChunkTimer = null;
      clearStall();
      abortMessage = "stream ttft timeout";
      dbg(tag, `TTFT TIMEOUT ${ttftTimeoutMs}ms | no bytes received`);
      onUpstreamStart?.("ttft");
      streamController.handleError?.(new Error(`stream ttft timeout (${ttftTimeoutMs}ms)`));
      streamController.abort?.();
    }, ttftTimeoutMs);
  };
  const armStall = () => {
    clearStall();
    stallTimer = setTimeout(() => {
      stallTimer = null;
      clearFirstChunk();
      // The stall budget can be shorter than TTFT; classify by bytes, not
      // callbacks, because empty chunks do not mean the response started.
      abortMessage = totalBytes === 0 ? "stream ttft timeout" : "stream stall timeout";
      if (totalBytes === 0) onUpstreamStart?.("ttft");
      dbg(tag, `STALL TIMEOUT ${stallTimeoutMs}ms | chunks=${chunkCount} | bytes=${totalBytes} | sinceLast=${Date.now() - lastChunkAt}ms`);
      streamController.handleError?.(new Error(abortMessage));
      streamController.abort?.();
    }, stallTimeoutMs);
  };

  // Wrap controller so every termination path clears both watchdogs.
  // Without this, abort/cancel/downstream-error paths leave timers armed
  // and a stale abort could fire after the request has already ended.
  const wrappedController = {
    signal: streamController.signal,
    startTime: streamController.startTime,
    isConnected: () => streamController.isConnected(),
    handleComplete: () => {onUpstreamStart?.("ended");dbg(tag, `complete | chunks=${chunkCount} | bytes=${totalBytes} | dur=${Date.now() - t0}ms`);clearFirstChunk();clearStall();clearDrain();streamController.handleComplete();},
    handleError: (e) => {onUpstreamStart?.("ended");dbg(tag, `error: ${e?.message} | chunks=${chunkCount} | bytes=${totalBytes} | dur=${Date.now() - t0}ms`);clearFirstChunk();clearStall();clearDrain();streamController.handleError(e);},
    handleDisconnect: (r) => {onUpstreamStart?.("ended");dbg(tag, `disconnect: ${r} | chunks=${chunkCount} | bytes=${totalBytes} | dur=${Date.now() - t0}ms`);clearFirstChunk();clearStall();clearDrain();streamController.handleDisconnect(r);},
    abort: () => {onUpstreamStart?.("ended");clearFirstChunk();clearStall();clearDrain();streamController.abort();},
    handleClientPull: () => {if (drainTimer) armDrain();},
    setInterruptionFinalizer: (finalizer) => streamController.setInterruptionFinalizer?.(finalizer),
    handleActivity: () => streamController.handleActivity?.()
  };

  armFirstChunk();
  armStall();
  dbg(tag, `pipe start | ttftTimeout=${ttftTimeoutMs}ms | stallTimeout=${stallTimeoutMs}ms`);

  const upstreamTap = new TransformStream({
    transform(chunk, controller) {
      chunkCount++;
      const sz = chunk?.byteLength || chunk?.length || 0;
      totalBytes += sz;
      const now = Date.now();
      const gap = now - lastChunkAt;
      lastChunkAt = now;
      wrappedController.handleActivity();
      if (isDebugEnabled && (chunkCount <= 5 || chunkCount % 20 === 0 || gap > 5000)) {
        dbg(tag, `chunk #${chunkCount} | size=${sz}B | gap=${gap}ms | total=${totalBytes}B`);
      }
      if (sz > 0) {clearFirstChunk();onUpstreamStart?.("byte");}
      armStall();
      controller.enqueue(chunk);
    },
    flush() {onUpstreamStart?.("ended");dbg(tag, `upstream EOF | chunks=${chunkCount} | bytes=${totalBytes} | dur=${Date.now() - t0}ms`);clearFirstChunk();clearStall();armDrain();}
  });

  let transformedBody = providerResponse.body.
  pipeThrough(upstreamTap).
  pipeThrough(transformStream);
  if (emptyTerminalGuard) transformedBody = transformedBody.pipeThrough(emptyTerminalGuard);

  return createDisconnectAwareStream(
    { readable: transformedBody },
    wrappedController,
    onAbortTerminal ? () => onAbortTerminal(abortMessage) : null,
    terminalTracker,
    onClientBytes,
    onClientEnd,
    onClientAbort,
    keepaliveFrame,
    keepaliveMs,
    lineTimeline,
  );
}
