# Local draft storage

Use `createDraftStore(storage)` with a browser's `localStorage`, or inject a
storage adapter with synchronous `getItem` and `setItem` methods. Some browsers
throw when accessing the `localStorage` property itself; obtain it in a try/catch
and pass `null` if unavailable. The store never sends data over the network.

- `load()` returns `{ ok: true, state, revision, recovered }`. A fresh store has
  `state: null` and `revision: 0`; a saved, intentionally empty workspace has
  `{ documents: [], activeId: null }`.
- Each document has string `id`, `name`, and `text`. IDs must be unique; an
  active ID must refer to a document or be null. Document titles need not be unique.
- `save(state, revision)` returns `{ ok: true, revision }` **only after**
  storage accepts the write. Use that revision for the next save.
- Both methods return `{ ok: false, error }` on recoverable errors. Keep the
  text in memory and offer an explicit export/copy if the save failed. Do not
  silently clear storage, overwrite conflicts, or label memory-only edits saved.

Keep the returned state and revision together. For a fresh store, the caller
can choose initial documents and use revision zero. A successful `load()`
with `recovered: true` means one snapshot is damaged; show that a fallback
was used and let the user inspect it before saving a replacement.

## Persistence boundaries

Two alternating keys retain the previous successful snapshot. No write is
performed during recovery. Future schema versions and unresolvable corruption
are left untouched. `storage-full` is detected via the standard quota exception;
other blocked/read/write errors report `storage-unavailable`. Storage quotas
apply to both copies; recent deletions can still exist in the fallback snapshot.
This is draft recovery, not a secure erase or backup.

The revision check protects against a later save from a stale editor after a
completed write. Web Storage provides no atomic cross-tab compare-and-swap;
hosts supporting simultaneous writers should serialize them separately.

Run `node --test drafts.test.mjs`.
