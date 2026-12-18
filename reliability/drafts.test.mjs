import test from 'node:test';
import assert from 'node:assert/strict';
import { createDraftStore } from './drafts.mjs';

function setup() {
  const data = new Map();
  const writes = [];
  const storage = {
    getItem: key => data.get(key) ?? null,
    setItem(key, text) { data.set(key, text); writes.push(key); },
  };
  return { storage, data, writes, store: createDraftStore(storage) };
}
const draft = (text = '') => ({ documents: [{ id: 'first', name: '舞台.luau', text }], activeId: 'first' });
const empty = { documents: [], activeId: null };

test('empty storage, first save, reload and Unicode contents', () => {
  const { storage, store } = setup();
  assert.deepEqual(store.load(), { ok: true, state: null, recovered: false, revision: 0 });
  const state = draft('print("مرحبا 🌲")\n');
  assert.deepEqual(store.save(state, 0), { ok: true, revision: 1 });
  assert.deepEqual(createDraftStore(storage).load(), { ok: true, state, recovered: false, revision: 1 });
});

test('rotating snapshots preserves the newest state and can persist an empty workspace', () => {
  const { store, writes } = setup();
  for (let i = 0; i < 3; i++) assert.equal(store.save(draft(String(i)), i).ok, true);
  assert.equal(writes[0], writes[2]);
  assert.notEqual(writes[0], writes[1]);
  assert.deepEqual(store.save(empty, 3), { ok: true, revision: 4 });
  assert.deepEqual(store.load().state, empty);
});

test('malformed latest snapshot restores previous untouched text; explicit save repairs bad slot', () => {
  const { store, data, writes } = setup();
  store.save(draft('saved'), 0);
  store.save(draft('newer'), 1);
  data.set(writes[1], '{bad json');
  assert.deepEqual(store.load(), { ok: true, state: draft('saved'), revision: 1, recovered: true });
  assert.equal(writes.length, 2);
  assert.equal(store.save(draft('restored'), 1).ok, true);
  assert.deepEqual(store.load(), { ok: true, state: draft('restored'), revision: 2, recovered: false });
});

test('corrupt-only input is preserved, never silently initialized', () => {
  const { store, data, writes } = setup();
  store.save(draft(), 0);
  data.set(writes[0], JSON.stringify({version:1, revision:9, state:{ documents:'no' }}));
  assert.deepEqual(store.load(), { ok: false, error:'corrupt' });
  assert.deepEqual(store.save(draft(), 0), { ok:false, error:'corrupt' });
  assert.equal(writes.length, 1);
});

test('newer schema alongside supported backup blocks writes to either slot', () => {
  const { store, writes, data } = setup();
  store.save(draft('older'), 0);
  store.save(draft('newer'), 1);
  data.set(writes[1], '{"version":2}');
  assert.deepEqual(store.load(), { ok:false, error:'unsupported-version' });
  assert.deepEqual(store.save(draft('accidental downgrade'), 1), { ok:false, error:'unsupported-version' });
  assert.equal(writes.length, 2);
});

test('stale editor revision rejects save rather than overwriting a newer draft', () => {
  const { store, storage } = setup();
  const second = createDraftStore(storage);
  store.save(draft('from first'), 0);
  assert.deepEqual(second.save(draft('from second'), 0), { ok:false, error:'conflict' });
  assert.deepEqual(second.load().state, draft('from first'));
});

test('invalid state or expected revision does not write anything', () => {
  const { store, writes } = setup();
  for (const state of [null, {}, {documents:[], activeId:'missing'}, {documents:[null],activeId:null},
    { documents: [draft().documents[0], draft().documents[0]], activeId: null },
    draft(123), { documents:[{id:'',name:'test',text:''}], activeId:null }]) {
    assert.deepEqual(store.save(state, 0), {ok:false,error:'invalid-input'});
  }
  for (const rev of [undefined, -1, 0.5, Infinity]) assert.equal(store.save(draft(), rev).ok, false);
  assert.equal(writes.length, 0);
});

test('reduces stored state to documented fields and snapshots input', () => {
  const { store, data } = setup();
  const input = draft('initial');
  input.hiddenMetadata = 'excluded';
  input.documents[0].other = 'excluded';
  store.save(input, 0);
  input.documents[0].text = 'edited later';
  assert.doesNotMatch([...data.values()][0], /excluded/);
  assert.deepEqual(store.load().state, draft('initial'));
});

test('blocked browser storage and quota errors are recoverable results', () => {
  assert.deepEqual(createDraftStore(null).load(), {ok:false,error:'storage-unavailable'});
  const { store, storage } = setup();
  store.save(draft('old'), 0);
  storage.setItem = () => { throw new DOMException('full','QuotaExceededError'); };
  assert.deepEqual(store.save(draft('new'), 1), {ok:false,error:'storage-full'});
  assert.deepEqual(store.load().state, draft('old'));
  storage.getItem = () => { throw new DOMException('blocked','SecurityError'); };
  assert.deepEqual(store.save(draft('new'), 1), {ok:false,error:'storage-unavailable'});
});

test('namespaces keep independent workspaces isolated', () => {
  const { store, storage } = setup();
  const other = createDraftStore(storage, {key:'second-project'});
  store.save(draft('first project'), 0);
  other.save(draft('second project'), 0);
  assert.deepEqual(store.load().state, draft('first project'));
  assert.deepEqual(other.load().state, draft('second project'));
});

test('ambiguous imported snapshots and exhausted revision sequences are never overwritten', () => {
  const { store, storage, data, writes } = setup();
  store.save(draft('one'), 0);
  store.save(draft('two'), 1);
  data.set(writes[1], data.get(writes[0]));
  assert.deepEqual(store.save(empty, 1), {ok:false,error:'ambiguous-revision'});
  data.delete(writes[1]);
  const e = JSON.parse(data.get(writes[0]));
  e.revision = Number.MAX_SAFE_INTEGER;
  storage.setItem(writes[0], JSON.stringify(e));
  assert.deepEqual(store.save(empty, e.revision), {ok:false,error:'revision-overflow'});
});
