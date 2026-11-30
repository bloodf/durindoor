// Frozen #4850 names nine source headers. DurinDoor publishes eight because
// the two source model aliases share x-durindoor-model.
//   X-9Router-Requested-Model  -> x-durindoor-requested-model
//   X-9Router-Route-Path       -> x-durindoor-route-path
//   X-9Router-Resolved-Provider -> x-durindoor-resolved-provider
//   X-9Router-Resolved-Model   -> x-durindoor-resolved-model
//   X-9Router-Fallback-Count   -> x-durindoor-fallback-count
//   X-9Router-Attempted-Models -> x-durindoor-attempted-models
//   x-model                    -> x-durindoor-model
//   x-9router-model            -> x-durindoor-model
//   x-9router-combo            -> x-durindoor-combo (public combo name, never the flag true)
export const ROUTE_ATTRIBUTION = {
  maxTokenLength: 160,
  maxAttempts: 32,
  headers: {
    requestedModel: "x-durindoor-requested-model",
    routePath: "x-durindoor-route-path",
    resolvedProvider: "x-durindoor-resolved-provider",
    resolvedModel: "x-durindoor-resolved-model",
    fallbackCount: "x-durindoor-fallback-count",
    attemptedModels: "x-durindoor-attempted-models",
    model: "x-durindoor-model",
    routerModel: "x-durindoor-model",
    combo: "x-durindoor-combo",
  },
};

// Upstream copies of the nine source names are stripped on annotation.
// They never seed the trusted composition record.
export const LEGACY_ROUTE_HEADERS = [
  "x-model",
  "x-9router-model",
  "x-9router-combo",
  "x-9router-requested-model",
  "x-9router-route-path",
  "x-9router-resolved-provider",
  "x-9router-resolved-model",
  "x-9router-fallback-count",
  "x-9router-attempted-models",
];
