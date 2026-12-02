// Shared quota-window semantics for admission and conservative retention.
export const METRICS = {
  tokens: { label: "tokens", read: (u) => u.inputTokens + u.outputTokens },
  inputTokens: { label: "input tokens", read: (u) => u.inputTokens },
  outputTokens: { label: "output tokens", read: (u) => u.outputTokens },
  requests: { label: "requests", read: (u) => u.requests },
  cost: { label: "budget", read: (u) => u.cost, money: true },
};

// `enforce: false` rows are skipped by checkApiKeyLimits and shown on the
// dashboard. The daily total is the older `dailyLimitTokens` column, which is
// enforced with committed-token accounting by the chat/native admission and by
// enforceApiKeyLimits (shared admission), so every billable route returns the
// same 429 once the cap is reached. Usage retention therefore protects it with
// its own committed-token check (pruneUsageOlderThan), not through `enforce`.
export const USAGE_LIMITS = [
  { field: "dailyLimitTokens", period: "day", metric: "tokens", label: "Tokens today", always: true, enforce: false },
  { field: "dailyInputTokenLimit", period: "day", metric: "inputTokens", label: "Input tokens today" },
  { field: "dailyOutputTokenLimit", period: "day", metric: "outputTokens", label: "Output tokens today" },
  { field: "dailyBudget", period: "day", metric: "cost", label: "Cost today", always: true },
  { field: "weeklyTokenLimit", period: "week", metric: "tokens", label: "Tokens this week" },
  { field: "weeklyInputTokenLimit", period: "week", metric: "inputTokens", label: "Input tokens this week" },
  { field: "weeklyOutputTokenLimit", period: "week", metric: "outputTokens", label: "Output tokens this week" },
  { field: "weeklyBudget", period: "week", metric: "cost", label: "Cost this week", always: true },
  { field: "monthlyTokenLimit", period: "month", metric: "tokens", label: "Tokens this month" },
  { field: "monthlyInputTokenLimit", period: "month", metric: "inputTokens", label: "Input tokens this month" },
  { field: "monthlyOutputTokenLimit", period: "month", metric: "outputTokens", label: "Output tokens this month" },
  { field: "monthlyRequestLimit", period: "month", metric: "requests", label: "Requests this month" },
  { field: "monthlyBudget", period: "month", metric: "cost", label: "Cost this month", always: true },
];

export function limitOf(record, field) {
  const value = field === "dailyLimitTokens" ? record?.dailyLimitTokens : record?.policy?.[field];
  return Number.isFinite(value) && value > 0 ? value : null;
}

export function periodBounds(now = new Date()) {
  // The week starts on Monday (ISO-8601): Sunday is 6 days in, Monday is 0.
  const daysIntoWeek = (now.getDay() + 6) % 7;
  return {
    day: new Date(now.getFullYear(), now.getMonth(), now.getDate()),
    nextDay: new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1),
    week: new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysIntoWeek),
    nextWeek: new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysIntoWeek + 7),
    month: new Date(now.getFullYear(), now.getMonth(), 1),
    nextMonth: new Date(now.getFullYear(), now.getMonth() + 1, 1),
  };
}

export const COUNTED_USAGE_SQL = "NOT (COALESCE(provider, '') = 'mcp-gateway' AND COALESCE(status, '') = 'error')";
