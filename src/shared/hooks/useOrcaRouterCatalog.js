"use client";

import { useCallback, useEffect, useState } from "react";
import api from "@/shared/utils/api";
import { mergeOrcaCatalogResults } from "@/shared/utils/orcaCatalogPicker";

const EMPTY_ORCA_CATALOG = { models: [], source: null, degraded: false, loaded: false };

// A bare same-origin read: no default headers, a non-OK body is never read, and
// an OK body must be JSON (an empty 204/205 body fails like any malformed one).
const CATALOG_READ_OPTIONS = {
  cache: "no-store",
  defaultHeaders: false,
  skipErrorBody: true,
  strictSuccessJson: true,
  parseEmptyJson: true
};

/**
 * Read one connection's catalog slice. An HTTP error status only drops that
 * connection (null); network, abort and parse failures reject the whole load.
 * Only the shared client's HTTP errors carry a numeric `status`.
 * @param {string} url - Same-origin catalog URL
 * @returns {Promise<object|null>}
 */
function readCatalog(url) {
  return api.get(url, CATALOG_READ_OPTIONS).catch((error) => {
    if (Number.isInteger(error?.status)) return null;
    throw error;
  });
}

/**
 * OrcaRouter's catalog is capability-scoped and can degrade, so it gets its own
 * hook: the server already returns the verified seed when live discovery fails,
 * and `source` tells the panel whether to label the list as a fallback.
 *
 * Every consumer (the shared model modal, the anchored picker) reads the same
 * endpoint, so the key stays on the server and the filtering rules stay in one
 * place.
 *
 * @param {boolean} isOpen - Whether the consuming surface is visible
 * @param {Array<string>} connectionIds - Active OrcaRouter connection ids
 * @param {string} capability - Catalog slice to request
 * @param {string|null} modality - Optional fail-closed input-modality narrowing
 */
export function useOrcaRouterCatalog(isOpen, connectionIds, capability, modality) {
  const [state, setState] = useState(EMPTY_ORCA_CATALOG);
  const [nonce, setNonce] = useState(0);
  const idsKey = (connectionIds ?? []).join("|");

  useEffect(() => {
    const ids = idsKey ? idsKey.split("|") : [];
    let cancelled = false;

    if (!isOpen || ids.length === 0) {
      // Deferred on purpose: resetting synchronously inside an effect body would
      // schedule a cascading render, and the cancelled guard keeps a stale reset
      // from clobbering a newer run.
      queueMicrotask(() => {if (!cancelled) setState(EMPTY_ORCA_CATALOG);});
      return () => {cancelled = true;};
    }

    Promise.all(ids.map(async (connectionId) => {
      const params = new URLSearchParams({ capability });
      // Multimodal entry points ask the same catalog for a stricter subset.
      if (modality) params.set("modality", modality);
      return readCatalog(`/api/providers/${connectionId}/models?${params}`);
    })).
    then((results) => {
      if (cancelled) return;
      setState({
        ...mergeOrcaCatalogResults(results),
        loaded: true
      });
    }).
    catch((error) => {
      console.warn("Unable to load OrcaRouter catalog for selector:", error);
      // `degraded` without `loaded` means the request itself failed: the panel
      // must not claim the catalog legitimately matched nothing.
      if (!cancelled) setState({ models: [], source: null, degraded: true, loaded: false });
    });

    return () => {cancelled = true;};
  }, [isOpen, idsKey, capability, modality, nonce]);

  const refresh = useCallback(() => setNonce((value) => value + 1), []);

  return { ...state, live: state.source === "live" && !state.degraded, refresh };
}

export default useOrcaRouterCatalog;
