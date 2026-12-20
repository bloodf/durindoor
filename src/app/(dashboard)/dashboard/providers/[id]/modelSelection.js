/** Filter model rows while preserving selection independently of visibility. */
export function filterModelRows(rows, text, group, operator, sort) {
  const query = text.trim().toLowerCase();
  const filtered = rows.filter((model) => {
    // Compare each identifier separately. Joining a model's ID, label and
    // aliases made exact matches impossible and suffixes depend on field order.
    const values = [model.id, model.name, model.fullModel, model.alias].filter(Boolean).map((value) => String(value).toLowerCase());
    const match = !query || (operator === "notContains"
      ? values.every((value) => !value.includes(query))
      : values.some((value) => {
        if (operator === "startsWith") return value.startsWith(query);
        if (operator === "endsWith") return value.endsWith(query);
        if (operator === "equals") return value === query;
        return value.includes(query);
      }));
    return (group === "all" || model.group === group) && match;
  });
  return sort ? filtered.sort((a, b) => (sort === "asc" ? 1 : -1) * a.id.toLowerCase().localeCompare(b.id.toLowerCase())) : filtered;
}

export function toggleVisibleModels(selected, visible) {
  const keys = visible.map((model) => model.key);
  return keys.every((key) => selected.includes(key)) ? selected.filter((key) => !keys.includes(key)) : [...new Set([...selected, ...keys])];
}

/** Execute each operation independently so failures remain selected for retry. */
export async function runModelOperations(targets, operation) {
  const succeeded = [], failed = [];
  for (const model of targets) {
    try { await operation(model); succeeded.push(model.key); }
    catch { failed.push(model.id); }
  }
  return { succeeded, failed };
}
