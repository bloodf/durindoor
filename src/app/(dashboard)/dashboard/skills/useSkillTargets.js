"use client";

import { useEffect, useState } from "react";
import { useEndpointTargets } from "../endpoint/useEndpointTargets";
import api from "@/shared/utils/api";
import { isString } from "@/shared/utils/typeChecks";

// Reject the whole list before publishing any options. Only a valid list can be empty.
function keyOptions(rows) {
  if (!Array.isArray(rows)) throw new TypeError("Invalid key list");
  const options = [];
  for (const row of rows) {
    if (row?.isActive === false) continue;
    if (
      !isString(row?.id) || !row.id.trim() || row.id === "__none__" ||
      (row.isActive !== undefined && row.isActive !== true) ||
      (row.name != null && !isString(row.name)) ||
      !isString(row.maskedKey) || !/^(?:sk-•+|\*{3})$/.test(row.maskedKey)
    ) {
      throw new TypeError("Invalid key option");
    }
    options.push({ id: row.id, name: row.name || row.id, maskedKey: row.maskedKey });
  }
  return options;
}

/**
 * Endpoint and API-key choices for the skills copy controls.
 *
 * Secrets are deliberately absent here. `GET /api/keys` returns management
 * views whose `maskedKey` is `sk-••••••••` — the raw credential is only
 * available from `GET /api/keys/:id/reveal`, and only at the moment the user
 * asks to copy. Nothing in this hook holds a secret, so a rendered page (or a
 * React devtools inspection of its state) never carries one.
 */
export function useSkillTargets(localPort = 20128) {
  const { endpoints, loading: endpointsLoading } = useEndpointTargets(localPort);
  const [keys, setKeys] = useState([]);
  const [status, setStatus] = useState("loading");

  useEffect(() => {
    if (status !== "loading") return;
    let cancelled = false;
    (async () => {
      try {
        const body = await api.get("/api/keys", {
          defaultHeaders: false, skipErrorBody: true, strictSuccessJson: true, parseEmptyJson: true,
        });
        if (cancelled) return;
        setKeys(keyOptions(body?.keys));
        setStatus("ready");
      } catch {
        if (cancelled) return;
        setKeys([]);
        setStatus("failed");
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [status]);

  return {
    endpoints,
    keys,
    loading: endpointsLoading || status === "loading",
    keysFailed: status === "failed",
    retryKeys: () => setStatus("loading"),
  };
}

/**
 * Fetch one key's secret for an explicit copy action.
 *
 * Returns null when the reveal fails so the caller can fall back to a
 * placeholder rather than silently copying a broken snippet.
 */
export async function revealKeySecret(keyId) {
  if (!keyId) return null;
  try {
    // A refused reveal is never read, so its body cannot leak into the caller.
    const body = await api.get(`/api/keys/${keyId}/reveal`, { defaultHeaders: false, skipErrorBody: true });
    return isString(body?.key) ? body.key : null;
  } catch {
    return null;
  }
}

/** Build the instruction text an agent receives, given a resolved secret. */
export function buildSkillInstruction({ skillUrl, baseUrl, apiKey }) {
  const lines = [`Read this skill and use it: ${skillUrl}`, `Base URL: ${baseUrl}`];
  if (apiKey) lines.push(`API key: ${apiKey}`);
  return lines.join("\n");
}
