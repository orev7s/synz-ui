/** Returned offsets and columns use UTF-16 code units, like textarea selections. */
export const MAX_MATCHES = 1_000;
export const MAX_QUERY_LENGTH = 8_192;

// Fixed-size checkpoints let repeat queries jump near a hit without indexing all lines.
const STRIDE = 16_384;
function advance(text, position, from, to) {
  if (from >= to) return;
  const part = text.slice(from, to);
  // Use native indexOf for common LF-only sources. CRLF counts at its LF,
  // even if the interval ends (or a match starts) between CR and LF.
  if (!part.includes('\r')) {
    for (let i = part.indexOf('\n'); i !== -1; i = part.indexOf('\n', i + 1)) {
      position.line++;
      position.start = from + i + 1;
    }
  } else {
    const breaks = /[\r\n]/g;
    for (let hit; (hit = breaks.exec(part));) {
      const at = from + hit.index;
      if (hit[0] === '\r' && text.charCodeAt(at + 1) === 10) continue;
      position.line++;
      position.start = at + 1;
    }
  }
}

/** Keep this function for repeat queries on one immutable document. */
export function createTextSearcher(text) {
  if (typeof text !== 'string') throw new TypeError('Expected a string document');
  const points = [{start:0, line:1}];
  return (query, options) => find(text, points, query, options);
}

export function searchText(text, query, options) {
  return createTextSearcher(text)(query, options);
}

function literal(query, flags) {
  const escaped = query.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  return new RegExp(escaped, flags);
}

function checkBounds(query, limit) {
  if (!Number.isInteger(limit) || limit < 0 || limit > MAX_MATCHES) {
    throw new RangeError(`limit must be an integer between 0 and ${MAX_MATCHES}`);
  }
  if (query.length > MAX_QUERY_LENGTH) {
    throw new RangeError(`query exceeds ${MAX_QUERY_LENGTH} UTF-16 code units`);
  }
}

function find(text, points, query, { limit = 100, signal } = {}) {
  if (typeof query !== 'string') throw new TypeError('Expected a string query');
  checkBounds(query, limit);
  // This synchronous operation cannot interrupt a running browser event handler.
  signal?.throwIfAborted();

  const matches = [];
  if (!query) return { matches, truncated: false };

  const pattern = literal(query, 'giu');
  let position = {line:1, start:0}, cursor = 0;
  for (let hit; (hit = pattern.exec(text)) !== null;) {
    if (matches.length === limit) return { matches, truncated: true };
    const block = Math.floor(hit.index / STRIDE);
    while (points.length <= block) {
      const next = {...points[points.length - 1]};
      advance(text, next, (points.length - 1) * STRIDE, points.length * STRIDE);
      points.push(next);
    }
    if (cursor < block * STRIDE) {
      position = {...points[block]};
      cursor = block * STRIDE;
    }
    advance(text, position, cursor, hit.index);
    cursor = hit.index;
    matches.push({offset:cursor, length:hit[0].length,
      line:position.line, column:cursor - position.start + 1});
  }
  return { matches, truncated: false };
}

/** Search names only, in workspace order; stop after the first omitted result. */
export function findDocuments(documents, query, {limit = 40} = {}) {
  if (!Array.isArray(documents) || typeof query !== 'string') throw new TypeError('Expected document list and string query');
  checkBounds(query, limit);
  const result = [];
  const term = query.trim();
  if (!term) return {documents:result, truncated:false};
  const pattern = literal(term, 'iu');
  for (const doc of documents) {
    if (!pattern.test(doc.name)) continue;
    if (result.length === limit) return {documents:result, truncated:true};
    result.push(doc);
  }
  return {documents:result, truncated:false};
}
