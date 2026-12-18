# Synz · offline editor study

A small source-editing workspace and three design studies. All files are local.
The existing Synz API is untouched: this project contains no executor, injector,
IPC, or game-client integration. No account or installation is needed to try
a preview.

## Run locally

From this directory, run:

```sh
python3 -m http.server 4173 --bind 127.0.0.1
```

Open the editor at <http://127.0.0.1:4173/index.html>. Keep the same browser,
host, and port to keep using
the same draft storage. Use Ctrl+C to stop the server.

## How to maintain it

- `model/documents.mjs` is the immutable local document and active-tab model.
- `reliability/drafts.mjs` stores and restores that model. A versioned second
  snapshot preserves the previous successful save. The host must report a
  fallback, quota error, or unavailable storage; memory-only edits are not saved.
  See [the draft contract](reliability/README.md) for recovery details.
- `performance/search.mjs` provides bounded literal search; run
  `node performance/bench.mjs` for a reproducible local benchmark.
- `design/` holds three visual directions, not three production implementations.
  Review these separately before selecting a final design.

Run module tests from the root with `node --test`. Modules are native ES modules;
the Node tests need no npm install. Keep document changes, storage, search, and
presentation separate; test through the public module interfaces.

Local drafts are not a backup. Clearing browser data removes them. A previous
revision check catches stale saves but cannot serialize simultaneous writes
in independent tabs. Edit in one tab per workspace until the host coordinates
cross-tab writes.
