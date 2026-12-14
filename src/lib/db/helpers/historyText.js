// 500 projected rows stay below the adapter cap even after JSON escaping.
export const pgHistoryTokensProjection = `CASE WHEN OCTET_LENGTH(tokens) <= 2048 THEN tokens END AS tokens,
  CASE WHEN OCTET_LENGTH(tokens) > 2048 THEN 1 ELSE 0 END AS "largeTokens"`;

// Limit each adapter response, including the JSON escaping of control characters.
export function readHistoryText(db, column, locator, historyId) {
  const size = 256 * 1024;
  const parts = [];
  for (let start = 1; ; start += size) {
    const row = db.get(
      `SELECT SUBSTR(${column}, ?, ?) AS chunk FROM usageHistory WHERE ${locator} = ?`,
      [start, size, historyId],
    );
    if (!row?.chunk) break;
    parts.push(row.chunk);
    if (row.chunk.length < size) break;
  }
  return parts.join("");
}
