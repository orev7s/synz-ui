# Offline document search

This module searches local source text or document names; it never executes a document. It has no runtime dependencies or side effects.

```js
import { searchText } from './search.mjs';
const { matches, truncated } = searchText(source, 'update', { limit: 100 });
```

- Results are non-overlapping, literal, case-insensitive matches (ECMAScript Unicode simple case folding; not accent-, normalization-, or locale-insensitive).
- `line` and `column` are 1-based; `offset`, `length` and columns use original UTF-16 units for native selection APIs. LF, CRLF and CR are supported.
- Empty queries return no matches. The default result limit is 100; valid range is 0–1,000. `truncated` means at least one more match actually exists. Query length is limited to 8,192 UTF-16 units; apply `maxlength` to the search input.
- A supplied, already-aborted `AbortSignal` stops a call before scanning. This is synchronous, not in-flight cancellation. For very large files, invoke it in a dedicated worker rather than promising a frame deadline.
- For an active document, use `const search = createTextSearcher(displayedText)` and call `search(query, options)` across keystrokes; discard it on source change. Search adds one small line/offset checkpoint per 16,384 UTF-16 code units **up to a matched region**, not for every line. Missing queries allocate no additional checkpoints. No lowercased source copy or global cache is retained.
- Quick Open uses `findDocuments(documents, query, {limit:40})`. This searches only names, preserves workspace order and stops after the first omitted hit. Leading/trailing query whitespace is ignored here, not in source search. Results refer to the original document objects; file contents are not read.

### Verify locally

```sh
node --test performance/search.test.mjs
node performance/bench.mjs
```

The basic benchmark uses generated ASCII Luau-like lines (1 and 8 MiB). For a paired comparison with the original offline baseline, extract its search module to a temporary `.mjs` file and pass the path to the comparison harness:

```sh
git show 472af5d:performance/search.mjs > /tmp/synz-baseline-search.mjs
node performance/compare-search.mjs /tmp/synz-baseline-search.mjs
```

On Node 26.13.1/Linux, one interleaved run (5 warmups, 30 samples, 8 MiB synthetic source) found a median **9.52 → 5.06 ms** for a repeated EOF match and **9.86 → 6.65 ms** for a cold EOF match. A common capped term measured **0.036 → 0.040 ms**; a miss was **5.01 → 5.02 ms**. With 20,000 synthetic filenames, a match at the end took **0.49 ms**; a common query returning the first 40 took **0.005 ms**. Filename search did not exist in the baseline. These are module measurements and not app open times, UI frame times or a promise for other hardware.

The same harness also exercises short source files, one newline per character, 64 KiB lines, and mixed CR/CRLF. Example median for a cold EOF hit on 1 MiB of only newlines: 33.59 → 10.06 ms; for a 1.05-million-unit mixed-CR/CRLF fixture: 3.73 → 1.68 ms. An 8 MiB ASCII document retains at most 513 two-number checkpoint records, and switching documents discards the old searcher.
