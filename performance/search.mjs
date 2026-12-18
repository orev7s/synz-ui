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
  // Match the last code unit in each logical line ending, even for CRLF.
  const newline = /\n|\r(?!\n)/g;
  let nextBreak;

  for (let hit; (hit = pattern.exec(text)) !== null;) {
    if (matches.length === limit) return { matches, truncated: true };
    // Keep a forward-only newline cursor rather than allocating all lines.
    if (nextBreak === undefined && hit.index > 0) nextBreak = newline.exec(text);
    while (nextBreak && nextBreak.index < hit.index) {
      line++;
      lineStart = nextBreak.index + 1;
      nextBreak = newline.exec(text);
    }
    matches.push({ offset: hit.index, length: hit[0].length,
      line, column: hit.index - lineStart + 1 });
  }
  return { matches, truncated: false };
}
