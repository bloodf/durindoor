/**
 * Usage repository fallback diagnostics.
 *
 * Concern boundary: every usage concern module that degrades to a safe default
 * (missing connection labels, failed key identity lookups, invalid chart dates)
 * reports through this one function. Messages keep the historical `[usageRepo]`
 * prefix that operators and tests match on.
 *
 * Invariant: exception messages may carry credentials (connection strings, API
 * keys echoed by providers), so only the error class is logged, never the
 * message or stack. This module has no imports, so any usage module may use it.
 */

// Exception messages may contain credentials; keep fallback diagnostics safe.
export function logFallback(context, error) {
  console.warn(`[usageRepo] ${context}`, error instanceof Error ? "Error" : "non-Error thrown");
}
