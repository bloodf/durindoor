// Compatibility facade. The state (flights, last-good catalogs, generations)
// lives in core so open-sse never imports upwards from the app; re-exporting
// keeps both paths on one module instance and cache.
export * from "../../../open-sse/services/catalogs/catalogDeadline.js";
