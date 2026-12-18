/**
 * A two-slot local draft store. Storage is injected so the UI can report a
 * blocked/quota-limited store without ever discarding its in-memory edits.
 * This module does not execute or interpret source text.
 */
const VERSION = 1;
const fail = error => ({ ok: false, error });

function isState(value) {
  if (!value || !Array.isArray(value.documents)) return false;
  const ids = new Set();
  for (const doc of value.documents) {
    if (!doc || typeof doc.id !== 'string' || !doc.id.trim() || ids.has(doc.id) ||
        typeof doc.name !== 'string' || !doc.name.trim() || typeof doc.text !== 'string') return false;
    ids.add(doc.id);
  }
  return value.activeId === null || ids.has(value.activeId);
}

// Persist only the documented fields, not unrelated UI state or private metadata.
function copyState({ documents, activeId }) {
  return { documents: documents.map(({ id, name, text }) => ({ id, name, text })), activeId };
}

function parseSlot(raw) {
  if (raw === null) return { kind: 'empty' };
  let envelope;
  try { envelope = JSON.parse(raw); } catch { return { kind: 'corrupt' }; }
  if (Number.isInteger(envelope?.version) && envelope.version > VERSION) return { kind: 'future' };
  if (envelope?.version !== VERSION || !Number.isSafeInteger(envelope.revision) ||
      envelope.revision <= 0 || !isState(envelope.state)) return { kind: 'corrupt' };
  return { kind: 'valid', revision: envelope.revision, state: copyState(envelope.state) };
}

/**
 * load(): {ok, state, revision, recovered} | {ok:false, error}
 * save(state, expectedRevision): {ok, revision} | {ok:false, error}
 * Use expectedRevision=0 only for a new store. Treat non-ok as unsaved.
 * A revision check catches previous writes, but localStorage has no cross-tab
 * compare-and-swap. Concurrent editors should be coordinated by their host.
 */
export function createDraftStore(storage, { key = 'luau-editor:drafts' } = {}) {
  if (typeof key !== 'string' || !key.trim()) throw new TypeError('A nonempty storage key is required');
  const keys = [key + ':a', key + ':b'];

  function inspect() {
    let slots;
    try { slots = keys.map(k => parseSlot(storage.getItem(k))); }
    catch { return fail('storage-unavailable'); }
    if (slots.some(slot => slot.kind === 'future')) return fail('unsupported-version');
    const corrupt = slots.some(slot => slot.kind === 'corrupt');
    const [a, b] = slots;
    if (a.kind === 'valid' && b.kind === 'valid' && a.revision === b.revision)
      return fail('ambiguous-revision');
    const best = slots.reduce((picked, slot, index) => slot.kind === 'valid' &&
      (!picked || slot.revision > picked.slot.revision) ? { slot, index } : picked, null);
    if (!best && corrupt) return fail('corrupt');
    return {
      ok: true, state: best?.slot.state ?? null, revision: best?.slot.revision ?? 0,
      recovered: corrupt, nextIndex: best ? 1 - best.index : 0
    };
  }

  function load() {
    const result = inspect();
    if (!result.ok) return result;
    const { nextIndex, ...snapshot } = result;
    return snapshot;
  }

  function save(state, expectedRevision) {
    if (!isState(state) || !Number.isSafeInteger(expectedRevision) || expectedRevision < 0)
      return fail('invalid-input');
    const snapshot = inspect();
    if (!snapshot.ok) return snapshot;
    if (snapshot.revision !== expectedRevision) return fail('conflict');
    const revision = snapshot.revision + 1;
    if (!Number.isSafeInteger(revision)) return fail('revision-overflow');
    const data = JSON.stringify({ version: VERSION, revision, state: copyState(state) });
    try { storage.setItem(keys[snapshot.nextIndex], data); }
    catch (error) { return fail(error?.name === 'QuotaExceededError' ? 'storage-full' : 'storage-unavailable'); }
    return { ok: true, revision };
  }

  return { load, save };
}
