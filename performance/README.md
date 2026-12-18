# Offline document search

This module searches a local source string without reading or running it. It has no runtime dependencies or side effects.

```js
import { searchText } from './search.mjs';
const { matches, truncated } = searchText(source, 'update', { limit: 100 });
```

- Results are non-overlapping, literal, case-insensitive matches (ECMAScript Unicode simple case folding; not accent-, normalization-, or locale-insensitive).
- `line` and `column` are 1-based; `offset`, `length` and columns use original UTF-16 units for native selection APIs. LF, CRLF and CR are supported.
- Empty queries return no matches. The default result limit is 100; valid range is 0–1,000. `truncated` means at least one more match actually exists. Query length is limited to 8,192 UTF-16 units; apply `maxlength` to the search input.
- A supplied, already-aborted `AbortSignal` stops a call before scanning. This is synchronous, not in-flight cancellation. For very large files, invoke it in a dedicated worker rather than promising a frame deadline.
- Literal search and line-location scans move forward through the source. No lowercased source copy or complete line index is allocated. Returned data grows only with the match limit.

### Verify locally

```sh
node --test performance/search.test.mjs
node performance/bench.mjs
```

The benchmark uses generated ASCII Luau-like lines (1 and 8 MiB), 5 warmups and 30 samples/workload. Example medians on Node 26.13.1/Linux, measured on the development VPS: at 8 MiB, 0.03 ms for a frequent term capped at 100 results, 9.37 ms for a single match at EOF, and 1.20 ms for no hits. These are module timings, not UI frame times or an original-app speedup. Encoding, hardware, source layout and browser engines affect timing.
