import { isString } from "../../src/shared/utils/typeChecks.js";
import { ROUTE_ATTRIBUTION } from "../config/routeAttribution.js";

// Only responses annotated in this module may contribute nested attribution.
const trustedAttribution = new WeakMap();

const EXPOSED_HEADERS = Object.values(ROUTE_ATTRIBUTION.headers);

export function safeToken(value) {
  return (isString(value) && Object(value) !== value ? value : "")
    .trim()
    .replace(/[^A-Za-z0-9._:/-]+/g, "-")
    .slice(0, ROUTE_ATTRIBUTION.maxTokenLength);
}

export function splitModel(value) {
  const leaf = safeToken(value);
  const slash = leaf.indexOf("/");
  return slash > 0
    ? { leaf, provider: leaf.slice(0, slash), model: leaf.slice(slash + 1) }
    : { leaf, provider: "", model: leaf };
}

export function list(value) {
  return (isString(value) && Object(value) !== value ? value : "")
    .split(",")
    .map(safeToken)
    .filter(Boolean);
}

export function unique(values) {
  return [...new Set(values.filter(Boolean))].slice(0, ROUTE_ATTRIBUTION.maxAttempts);
}

export function withHeaders(response, values) {
  if (!(response instanceof Response)) return response;
  const headers = new Headers(response.headers);
  for (const name of EXPOSED_HEADERS) headers.delete(name);
  for (const [name, value] of Object.entries(values)) {
    if (value != null && value !== "") {
      headers.set(name, String(value));
    }
  }
  const exposed = (headers.get("Access-Control-Expose-Headers") || "")
    .split(",").map(value => value.trim()).filter(Boolean);
  const seen = new Set(exposed.map(value => value.toLowerCase()));
  for (const name of EXPOSED_HEADERS) {
    if (!seen.has(name.toLowerCase())) exposed.push(name);
    seen.add(name.toLowerCase());
  }
  headers.set("Access-Control-Expose-Headers", exposed.join(", "));
  const wrapped = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  return wrapped;
}

export function annotateDirectResponse({ requestedModel, resolvedModel }, response) {
  const requested = safeToken(requestedModel);
  const resolved = splitModel(resolvedModel || requested);
  const actualModel = resolved.leaf || requested;
  return annotateTrusted(response, {
    [ROUTE_ATTRIBUTION.headers.requestedModel]: requested || resolved.leaf,
    [ROUTE_ATTRIBUTION.headers.routePath]: resolved.leaf,
    [ROUTE_ATTRIBUTION.headers.resolvedProvider]: resolved.provider || "unknown",
    [ROUTE_ATTRIBUTION.headers.resolvedModel]: resolved.model,
    [ROUTE_ATTRIBUTION.headers.fallbackCount]: 0,
    [ROUTE_ATTRIBUTION.headers.attemptedModels]: resolved.leaf,
    [ROUTE_ATTRIBUTION.headers.model]: actualModel,
    [ROUTE_ATTRIBUTION.headers.routerModel]: actualModel,
  });
}

export function annotateComboResponse({ comboName, selectedModel, attemptedModels = [] }, response) {
  if (!(response instanceof Response)) return response;
  const headers = ROUTE_ATTRIBUTION.headers;
  const combo = safeToken(comboName);
  const selected = splitModel(selectedModel);
  const prior = trustedAttribution.get(response) || new Headers();
  const priorPath = list(prior.get(headers.routePath));
  const resolvedProvider = safeToken(prior.get(headers.resolvedProvider)) || selected.provider || "unknown";
  const resolvedModel = safeToken(prior.get(headers.resolvedModel)) || selected.model;
  const currentAttempts = unique((Array.isArray(attemptedModels) ? attemptedModels : []).map(safeToken));
  const priorAttempts = list(prior.get(headers.attemptedModels));
  const priorFallbacks = Number.parseInt(prior.get(headers.fallbackCount) || "0", 10);
  const actualModel = prior.get(headers.model)
    || (resolvedProvider && resolvedProvider !== "unknown" ? `${resolvedProvider}/${resolvedModel}` : (selected.leaf || resolvedModel));

  return annotateTrusted(response, {
    [headers.requestedModel]: combo,
    [headers.routePath]: unique([combo, ...(priorPath.length ? priorPath : [selected.leaf])]).join(","),
    [headers.resolvedProvider]: resolvedProvider,
    [headers.resolvedModel]: resolvedModel,
    [headers.fallbackCount]: Math.max(0, Number.isFinite(priorFallbacks) ? priorFallbacks : 0) + Math.max(0, currentAttempts.length - 1),
    [headers.attemptedModels]: unique([...currentAttempts, ...priorAttempts]).join(","),
    [headers.model]: actualModel,
    [headers.routerModel]: actualModel,
    [headers.combo]: "true",
  });
}

// Callers must pass public model/combo names, never IDs, credentials or upstream metadata.
// Internal metadata survives only on the exact returned Response, not copies/clones.
function annotateTrusted(response, values) {
  if (!(response instanceof Response)) return response;
  const wrapped = withHeaders(response, values);
  // Direct annotations reset stale combo state without touching unrelated headers.
  if (!values[ROUTE_ATTRIBUTION.headers.combo]) wrapped.headers.delete(ROUTE_ATTRIBUTION.headers.combo);
  trustedAttribution.set(wrapped, new Headers(values));
  return wrapped;
}
