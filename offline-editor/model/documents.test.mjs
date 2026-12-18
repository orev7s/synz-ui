import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyWorkspace, updateWorkspace as apply } from './documents.mjs';

const open = (state, id, text = '') => apply(state, {
  type: 'open', document: { id, name: id + '.luau', text },
});
const abc = () => ['a', 'b', 'c'].reduce((state, id) => open(state, id), emptyWorkspace());

test('opens a fresh document without retaining the mutable action object', () => {
  const state = emptyWorkspace();
  const document = { id: 'a', name: 'rain.luau', text: '-- rain' };
  const next = apply(state, { type: 'open', document });
  document.name = 'changed';
  assert.deepEqual(state, { documents: [], activeId: null });
  assert.deepEqual(next, { documents: [{ id: 'a', name: 'rain.luau', text: '-- rain' }], activeId: 'a' });
});

test('reopening an ID focuses its existing unsaved document instead of overwriting it', () => {
  const state = open(open(emptyWorkspace(), 'a', 'unsaved'), 'b');
  const reopened = open(state, 'a', 'stale');
  assert.equal(reopened.documents, state.documents);
  assert.equal(reopened.documents[0].text, 'unsaved');
  assert.equal(reopened.activeId, 'a');
  assert.equal(open(reopened, 'a', 'stale'), reopened);
});

test('selecting only changes focus; edits and renames preserve active tab and sibling identity', () => {
  const start = abc();
  const state = apply(start, { type: 'select', id: 'b' });
  assert.equal(state.documents, start.documents);
  assert.equal(apply(state, { type: 'select', id: 'b' }), state);
  const renamed = apply(state, { type: 'rename', id: 'a', name: '猫.luau' });
  const edited = apply(renamed, { type: 'edit', id: 'a', text: 'a\n🙂' });
  assert.equal(state.documents[0].name, 'a.luau');
  assert.equal(renamed.documents[0].text, '');
  assert.deepEqual(edited.documents[0], {id:'a',name:'猫.luau',text:'a\n🙂'});
  assert.equal(edited.activeId, 'b');
  assert.equal(edited.documents[1], start.documents[1]);
  assert.equal(apply(edited, { type: 'edit', id: 'a', text: '' }).documents[0].text, '');
});

test('closing active prefers the next, then previous, then null', () => {
  const focused = apply(abc(), { type: 'select', id: 'b' });
  const next = apply(focused, { type: 'close', id: 'b' });
  assert.equal(next.activeId, 'c');
  const previous = apply(next, { type: 'close', id: 'c' });
  assert.equal(previous.activeId, 'a');
  assert.deepEqual(apply(previous, { type: 'close', id: 'a' }), emptyWorkspace());
});

test('closing an inactive tab keeps the same active document', () => {
  const next = apply(abc(), { type: 'close', id: 'a' });
  assert.equal(next.activeId, 'c');
  assert.deepEqual(next.documents.map(d => d.id), ['b', 'c']);
});

test('stale and equivalent changes are referential no-ops', () => {
  const state = abc();
  for (const action of [
    {type:'select',id:'gone'}, {type:'close',id:'gone'},
    {type:'edit',id:'gone',text:'data'}, {type:'rename',id:'gone',name:'name'},
    {type:'rename',id:'a',name:'a.luau'}, {type:'edit',id:'a',text:''},
  ]) assert.equal(apply(state, action), state);
});

test('invalid action data fails without corrupting original state', () => {
  const state = Object.freeze(emptyWorkspace());
  Object.freeze(state.documents);
  for (const action of [
    {type:'open',document:{id:' ',name:'x',text:''}},
    {type:'open',document:{id:'x',name:' ',text:''}},
    {type:'open',document:{id:'x',name:'x',text:0}},
    {type:'rename',id:'x',name:' '}, {type:'edit',id:'x',text:null},
    {type:'select',id:''}, {type:'other',id:'x'},
  ]) assert.throws(() => apply(state, action), TypeError);
  assert.deepEqual(state, { documents: [], activeId: null });
});
