import { isString } from "../../src/shared/utils/typeChecks.js";
import { LEGACY_ROUTE_HEADERS, ROUTE_ATTRIBUTION } from "../config/routeAttribution.js";
import { copyServedRouteProvenance, readServedRouteProvenance } from "../utils/routeResponseHeaders.js";

// Only responses annotated in this module may contribute nested attribution.
const trustedAttribution = new WeakMap();

const EXPOSED_HEADERS = [...new Set(Object.values(ROUTE_ATTRIBUTION.headers))];

function routeHeadersDisabled() {
  return /^(?:0|false)$/i.test(process.env.DURINDOOR_ROUTE_HEADERS || "");
}

// Only a model this process recorded is a served route. A header, including a
// real registry id, does not become that record.
function truthfulModel(value) {
  return isString(value) && value !== "" && value !== "unknown" && !/^unknown-\d+$/.test(value);
}

function displayValues(response, values) {
  const name = ROUTE_ATTRIBUTION.headers.model;
  const local = readServedRouteProvenance(response)?.model;
  if (truthfulModel(local)) return values[name] === local ? values : { ...values, [name]: local };
  return values;
}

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

const LEGACY_EXPOSE = new Set(LEGACY_ROUTE_HEADERS.map(name => name.toLowerCase()));

// Opt-out skips new metadata. It still removes forged legacy attribution names
// and their CORS exposure. Truthful served-route headers stay. The enabled
// path filters the same exposure names before it appends the public list.
export function stripLegacyRouteHeaders(response) {
  if (!(response instanceof Response)) return response;
  const headers = new Headers(response.headers);
  let changed = false;
  for (const name of LEGACY_ROUTE_HEADERS) {
    if (headers.has(name)) {
      headers.delete(name);
      changed = true;
    }
  }
  const rawExpose = headers.get("access-control-expose-headers");
  if (rawExpose != null) {
    const parts = rawExpose.split(",").map(value => value.trim()).filter(Boolean);
    const kept = parts.filter(name => !LEGACY_EXPOSE.has(name.toLowerCase()));
    if (kept.length !== parts.length) {
      changed = true;
      if (kept.length === 0) headers.delete("access-control-expose-headers");
      else headers.set("access-control-expose-headers", kept.join(", "));
    }
  }
  if (!changed) return response;
  const wrapped = new Response(response.body, {
    status: response.status,
    statusText: response.statusText,
    headers,
  });
  return copyServedRouteProvenance(response, wrapped);
}

export function withHeaders(response, values) {
  if (!(response instanceof Response)) return response;
  if (routeHeadersDisabled()) return stripLegacyRouteHeaders(response);
  const headers = new Headers(response.headers);
  for (const name of EXPOSED_HEADERS) headers.delete(name);
  for (const name of LEGACY_ROUTE_HEADERS) headers.delete(name);
  for (const [name, value] of Object.entries(values)) {
    if (value != null && value !== "") {
      headers.set(name, String(value));
    }
  }
  const exposed = (headers.get("Access-Control-Expose-Headers") || "")
    .split(",").map(value => value.trim()).filter(Boolean)
    .filter(name => !LEGACY_EXPOSE.has(name.toLowerCase()));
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
    [headers.combo]: combo,
  });
}

// Callers must pass public model/combo names, never IDs, credentials or upstream metadata.
// Internal metadata survives only on the exact returned Response, not copies/clones.
function annotateTrusted(response, values) {
  if (!(response instanceof Response)) return response;
  if (routeHeadersDisabled()) return stripLegacyRouteHeaders(response);
  const wrapped = withHeaders(response, displayValues(response, values));
  copyServedRouteProvenance(response, wrapped);
  // Direct annotations clear a combo flag. A truthful public combo name stays
  // when this annotation itself recorded one. Unrelated headers are not touched.
  if (!values[ROUTE_ATTRIBUTION.headers.combo]) wrapped.headers.delete(ROUTE_ATTRIBUTION.headers.combo);
  // Trust is the locally computed record, never the display header or upstream.
  trustedAttribution.set(wrapped, new Headers(values));
  return wrapped;
}
