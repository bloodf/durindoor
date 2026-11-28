import { isOperatorRequest } from "@/dashboardGuard";
import { pingModelByKind } from "../ping";
import { isRecord, isString } from "../../../../../shared/utils/typeChecks.js";

const CONCURRENCY_LIMIT = 10;

export async function POST(request) {
  // Validate the complete roster before the warmup can make an outbound call.
  const body = await request.json().catch(() => null);
  if (!isRecord(body)) return Response.json({ error: "object body required" }, { status: 400 });
  const { models, connectionId } = body;

  if (!Array.isArray(models) || models.length === 0) {
    return Response.json({ error: "models array required" }, { status: 400 });
  }
  if (models.length > 200) {
    return Response.json({ error: "max 200 models per batch" }, { status: 400 });
  }
  const seen = new Set();
  for (const item of models) {
    if (!isRecord(item) || !isString(item.model) || !item.model.trim() || item.model.length > 512 || item.model !== item.model.trim()) {
      return Response.json({ error: "each model must have a non-empty string 'model' field" }, { status: 400 });
    }
    if (item.kind !== undefined && !["llm", "embedding", "image", "tts", "stt", "rerank", "systemone"].includes(item.kind)) {
      return Response.json({ error: "unsupported model kind" }, { status: 400 });
    }
    if (seen.has(item.model)) return Response.json({ error: "duplicate model" }, { status: 400 });
    seen.add(item.model);
  }
  if (connectionId !== undefined) {
    if (!isString(connectionId) || !connectionId.trim()) {
      return Response.json({ error: "connectionId must be a non-empty string" }, { status: 400 });
    }
    // Same rule as POST /api/models/test: the probe uses the unscoped CLI token,
    // so only operators may pin an account.
    if (!(await isOperatorRequest(request))) {
      return Response.json({ error: "connectionId requires an operator session" }, { status: 403 });
    }
  }
  const pin = connectionId?.trim() || null;

  const encoder = new TextEncoder();

  const abort = new AbortController();
  const signal = AbortSignal.any([request.signal, abort.signal]);
  let cancelled = false;
  const stream = new ReadableStream({
    cancel() { cancelled = true; abort.abort(); },
    async start(controller) {
      if (signal.aborted) {
        controller.close();
        return;
      }
      try {
        const first = models[0];
        let warmupResult;
        try {
          warmupResult = await pingModelByKind(first.model, first.kind, undefined, pin, signal);
        } catch (err) {
          warmupResult = { ok: false, error: err.message, latencyMs: 0 };
        }

        if (signal.aborted) return;
        controller.enqueue(encoder.encode(`data: ${JSON.stringify({
          model: first.model,
          kind: first.kind,
          ...warmupResult
        })}\n\n`));

        const isProviderLevelError = !warmupResult.skipped && warmupResult.error && (
        warmupResult.error.includes('401') ||
        warmupResult.error.includes('403') ||
        warmupResult.error.includes('timeout') ||
        warmupResult.error.includes('ECONNREFUSED') ||
        warmupResult.error.includes('ENOTFOUND'));


        if (isProviderLevelError) {
          for (const item of models.slice(1)) {
            if (signal.aborted) break;
            controller.enqueue(encoder.encode(`data: ${JSON.stringify({
              model: item.model,
              kind: item.kind,
              ok: false,
              skipped: true,
              error: "Skipped: provider unavailable",
              latencyMs: 0
            })}\n\n`));
          }
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
          controller.close();
          return;
        }

        const remaining = models.slice(1);
        for (let i = 0; i < remaining.length; i += CONCURRENCY_LIMIT) {
          if (signal.aborted) break;
          const batch = remaining.slice(i, i + CONCURRENCY_LIMIT);
          const batchPromises = batch.map(async (item) => {
            try {
              const result = await pingModelByKind(item.model, item.kind, undefined, pin, signal);
              if (signal.aborted) return;
              const itemResult = { model: item.model, kind: item.kind, ...result };
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(itemResult)}\n\n`));
              return itemResult;
            } catch (err) {
              if (signal.aborted) return;
              const itemResult = { model: item.model, kind: item.kind, ok: false, error: err.message, latencyMs: 0 };
              controller.enqueue(encoder.encode(`data: ${JSON.stringify(itemResult)}\n\n`));
              return itemResult;
            }
          });

          await Promise.all(batchPromises);
        }

        if (!signal.aborted) controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
      } catch (err) {
        if (signal.aborted) return;
        try {
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ error: err.message })}\n\n`));
          controller.enqueue(encoder.encode(`data: ${JSON.stringify({ done: true })}\n\n`));
        } catch {}
        try {
          controller.close();
        } catch {}
      } finally {
        if (!cancelled) { try { controller.close(); } catch {} }
      }
    }
  });

  return new Response(stream, {
    headers: {
      "Content-Type": "text/event-stream",
      "Cache-Control": "no-cache",
      "Connection": "keep-alive"
    }
  });
}