// Frozen #4850 public header names and output bounds.
export const ROUTE_ATTRIBUTION = {
  maxTokenLength: 160,
  maxAttempts: 32,
  headers: {
    requestedModel: "X-9Router-Requested-Model",
    routePath: "X-9Router-Route-Path",
    resolvedProvider: "X-9Router-Resolved-Provider",
    resolvedModel: "X-9Router-Resolved-Model",
    fallbackCount: "X-9Router-Fallback-Count",
    attemptedModels: "X-9Router-Attempted-Models",
    model: "x-model",
    routerModel: "x-9router-model",
    combo: "x-9router-combo",
  },
};
