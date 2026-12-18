/** Returned offsets and columns use UTF-16 code units, like textarea selections. */
export const MAX_MATCHES = 1_000;
export const MAX_QUERY_LENGTH = 8_192;

export function searchText(text, query, { limit = 100, signal } = {}) {
  if (typeof text !== 'string' || typeof query !== 'string') {
    throw new TypeError('Expected text and query to be strings');
  }
  if (!Number.isInteger(limit) || limit < 0 || limit > MAX_MATCHES) {
    throw new RangeError(`limit must be an integer between 0 and ${MAX_MATCHES}`);
  }
  if (query.length > MAX_QUERY_LENGTH) {
    throw new RangeError(`query exceeds ${MAX_QUERY_LENGTH} UTF-16 code units`);
  }
  // This synchronous operation cannot interrupt a running browser event handler.
  signal?.throwIfAborted();

  const matches = [];
  if (!query) return { matches, truncated: false };

  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const pattern = new RegExp(escaped, 'giu');
  let line = 1;
  let lineStart = 0;
  let scanned = 0;

  for (let hit; (hit = pattern.exec(text)) !== null;) {
    if (matches.length === limit) return { matches, truncated: true };
    // Advance once through the source; don't split or rescan it for each hit.
    for (; scanned < hit.index; scanned++) {
      const ch = text.charCodeAt(scanned);
      if (ch === 10 || (ch === 13 && text.charCodeAt(scanned + 1) !== 10)) {
        line++;
        lineStart = scanned + 1;
      }
    }
    matches.push({ offset: hit.index, length: hit[0].length,
      line, column: hit.index - lineStart + 1 });
  }
  return { matches, truncated: false };
}
