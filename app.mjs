import { emptyWorkspace, updateWorkspace } from './model/documents.mjs';
import { createDraftStore } from './reliability/drafts.mjs';
import { createTextSearcher, findDocuments } from './performance/search.mjs';

const el = id => document.getElementById(id);
const tabs = el('tabs'), source = el('source'), query = el('query');
const scope = el('scope'), results = el('results'), renameForm = el('rename-form'), nameInput = el('name-input');
const initialDocs = [
  { id: 'lantern', name: 'Lantern.luau', text: '-- Studio notes: lantern palette\nlocal palette = {\n    warm = Color3.fromRGB(244, 183, 96),\n    cool = Color3.fromRGB(84, 151, 174),\n}\n\nreturn palette\n' },
  { id: 'tide', name: 'Tide.luau', text: '-- Shared constants for a shoreline scene\nlocal tide = {\n    height = 1.8,\n    period = 12,\n}\n\nreturn tide\n' },
];
function starters() {
  const added = initialDocs.reduce((s, document) => updateWorkspace(s, { type: 'open', document }), emptyWorkspace());
  return updateWorkspace(added, { type: 'select', id: initialDocs[0].id });
}
let storage; try { storage = window.localStorage; } catch { /* Restricted browser. */ }
const store = createDraftStore(storage);
const loaded = store.load();
let state = (loaded.ok && loaded.state) || starters();
// Navigation is per window. Restoring a view must never write or advance a draft revision.
const viewKey = 'luau-editor:active-draft';
try {
  const view = JSON.parse(sessionStorage.getItem(viewKey));
  if (view?.revision === loaded.revision && typeof view.id === 'string' && view.id.trim()) {
    state = updateWorkspace(state, {type:'select', id:view.id});
  }
} catch { /* A missing navigation preference does not affect draft recovery. */ }
if (state.activeId === null && state.documents.length) state = updateWorkspace(state, {type: 'select', id:state.documents[0].id});
let revision = loaded.ok ? loaded.revision : 0, dirty = false, saveTimer, searchTimer;
const active = () => state.documents.find(doc => doc.id === state.activeId);
const status = message => { if (el('status').textContent !== message) el('status').textContent = message; };
const storageError = reason => ({
  conflict:'Another window saved changes. Download your draft before reloading.',
  'storage-full':'Storage is full. Download your draft to keep a copy.',
  'storage-unavailable':'Browser storage is unavailable. Download your draft to keep a copy.',
}[reason] ?? 'Saved data could not be safely updated. Download your draft to keep a copy.');
function protectUnsavedDrafts(event) {
  flush();
  if (!dirty) return;
  event.preventDefault();
  event.returnValue = true;
}
function flush() {
  clearTimeout(saveTimer);
  if (!dirty) return;
  const result = store.save(state, revision);
  if (!result.ok) { status(storageError(result.error)); return; }
  revision = result.revision; dirty = false;
  window.removeEventListener('beforeunload', protectUnsavedDrafts);
  status('Saved in this browser.');
}
function change(action, immediate = true) {
  const next = updateWorkspace(state, action); if (next === state) return;
  state = next;
  if (!dirty) window.addEventListener('beforeunload', protectUnsavedDrafts);
  dirty = true; clearTimeout(saveTimer);
  if (immediate) flush();
  else { status('Saving…'); saveTimer = setTimeout(flush, 250); }
}
// Only structural operations reconcile tab membership. Clean switches update two nodes.
const tabNodes = new Map();
let nextTabId = 0, displayedId, textSearch;
function selectedTab() { return tabNodes.get(state.activeId); }
function focusActive() { (selectedTab() || el('create')).focus(); }
function syncTabs() {
  const existing = new Set(tabNodes.keys()), additions = document.createDocumentFragment();
  for (const item of state.documents) {
    existing.delete(item.id);
    let tab = tabNodes.get(item.id);
    if (!tab) {
      tab = document.createElement('button');
      tab.type = 'button'; tab.id = 'tab-' + nextTabId++; tab.dataset.id = item.id; tab.dataset.testid = 'document-tab';
      tab.setAttribute('role', 'tab'); tab.setAttribute('aria-controls', 'panel');
      tab.setAttribute('aria-selected', 'false'); tab.tabIndex = -1;
      tabNodes.set(item.id, tab); additions.append(tab);
    }
    if (tab.textContent !== item.name) tab.textContent = item.name;
  }
  for (const id of existing) { tabNodes.get(id).remove(); tabNodes.delete(id); }
  if (additions.childNodes.length) tabs.append(additions);
}
function markSelected(tab, selected) {
  if (!tab) return;
  tab.setAttribute('aria-selected', String(selected)); tab.tabIndex = selected ? 0 : -1;
}
function render(structureChanged = true) {
  renameForm.hidden = true;
  if (structureChanged) syncTabs();
  const doc = active();
  if (displayedId !== state.activeId) {
    markSelected(tabNodes.get(displayedId), false); markSelected(selectedTab(), true);
    source.value = doc?.text || ''; displayedId = state.activeId; textSearch = null;
  }
  if (doc) el('panel').setAttribute('aria-labelledby', selectedTab().id); else el('panel').removeAttribute('aria-labelledby');
  el('filename').textContent = doc?.name || 'No drafts yet';
  source.disabled = !doc; source.placeholder = doc ? '' : 'Create a new draft to start writing.';
  for (const id of ['rename','download','close','query','scope']) el(id).disabled = !doc;
  renderMatches();
}
function renderMatches() {
  clearTimeout(searchTimer);
  const doc = active(), term = query.value; results.replaceChildren();
  if (!doc || !term) { el('count').textContent = ''; return; }
  if (term.length > query.maxLength) { el('count').textContent = 'Search is too long.'; return; }
  // Neither file-name matching nor clean navigation needs to touch the source buffer.
  let matches, truncated;
  const items = document.createDocumentFragment();
  function addResult(label, activate) {
    const li = document.createElement('li'), button = document.createElement('button');
    button.dataset.testid = 'search-result'; button.textContent = label; button.onclick = activate;
    li.append(button); items.append(li);
  }
  if (scope.value === 'names') {
    ({documents: matches, truncated} = findDocuments(state.documents, term, {limit:40}));
    for (const file of matches) addResult(file.name, () => { select(file.id); source.focus(); });
  } else {
    // Textareas normalize CR/CRLF; offsets must refer to exactly this displayed string.
    if (!textSearch) {
      const text = source.value;
      textSearch = {text, search:createTextSearcher(text)};
    }
    ({matches, truncated} = textSearch.search(term, {limit:40}));
    for (const match of matches) {
      const excerpt = textSearch.text.slice(match.offset, match.offset + 46).split(/[\r\n]/, 1)[0];
      addResult('Line ' + match.line + ', column ' + match.column + ' · ' + excerpt, () => {
        source.focus(); source.setSelectionRange(match.offset, match.offset + match.length);
      });
    }
  }
  el('count').textContent = matches.length + (truncated ? '+' : '') + (matches.length === 1 ? ' match' : ' matches');
  results.append(items);
}
function select(id) {
  const next = updateWorkspace(state, {type:'select', id});
  if (next !== state) {
    state = next;
    try { sessionStorage.setItem(viewKey, JSON.stringify({revision, id})); } catch { /* Optional view state. */ }
    render(false);
  }
  focusActive();
}
function rename() {
  const doc = active(); if (!doc) return;
  renameForm.hidden = false; nameInput.setCustomValidity(''); nameInput.value = doc.name; nameInput.focus(); nameInput.select();
}
function remove() {
  const doc = active(); if (!doc || !confirm('Remove "' + doc.name + '" from this browser? Download it first if you need a copy.')) return;
  change({type:'close',id:doc.id}); render(); focusActive();
}
tabs.onclick = e => { const tab = e.target.closest('[role=tab]'); if (tab) select(tab.dataset.id); };
tabs.onkeydown = e => {
  const list = state.documents, i = list.findIndex(doc => doc.id === state.activeId);
  if (i < 0 || !e.target.closest('[role=tab]')) return;
  const positions = { ArrowLeft:(i + list.length - 1) % list.length, ArrowRight:(i + 1) % list.length, Home:0, End:list.length - 1 };
  if (Object.hasOwn(positions, e.key)) { e.preventDefault(); select(list[positions[e.key]].id); }
  else if (e.key === 'F2') { e.preventDefault(); rename(); }
  else if (e.key === 'Delete') { e.preventDefault(); remove(); }
};
el('rename').onclick = rename; el('close').onclick = remove;
el('cancel-rename').onclick = () => { renameForm.hidden = true; focusActive(); };
nameInput.oninput = () => nameInput.setCustomValidity('');
nameInput.onkeydown = e => { if (e.key === 'Escape') { e.preventDefault(); el('cancel-rename').click(); } };
renameForm.onsubmit = e => {
  e.preventDefault(); if (!active()) return;
  const name = nameInput.value.trim();
  if (!name) { nameInput.setCustomValidity('Enter a draft name.'); nameInput.reportValidity(); return; }
  change({type:'rename',id:state.activeId,name}); render(); focusActive();
};
el('create').onclick = () => {
  let n = 1; const names = new Set(state.documents.map(d => d.name));
  while (names.has('Untitled ' + n + '.luau')) ++n;
  // IDs only need to be unique within one workspace (no cloud or merge).
  const ids = new Set(state.documents.map(d => d.id));
  let i = n; while (ids.has('draft-' + i)) ++i;
  const id = 'draft-' + i;
  change({type:'open',document:{id,name:'Untitled ' + n + '.luau',text:''}}); render(); source.focus();
};
source.oninput = () => {
  if (!active()) return;
  change({type:'edit',id:state.activeId,text:source.value},false);
  textSearch = null;
  // A text edit leaves file-name results unchanged.
  if (query.value && scope.value === 'text') { results.replaceChildren(); el('count').textContent = ''; clearTimeout(searchTimer); searchTimer = setTimeout(renderMatches, 90); }
};
function setSearchScope(mode) {
  scope.value = mode;
  const names = mode === 'names';
  query.placeholder = names ? 'Search file names…' : 'Search text…';
  query.setAttribute('aria-label', names ? 'Find file names' : 'Find text in current draft');
  renderMatches(); query.focus(); query.select();
}
scope.onchange = () => setSearchScope(scope.value);
query.oninput = renderMatches;
query.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); results.querySelector('button')?.click(); } };
el('save').onclick = () => { if (!dirty) return; flush(); };
el('download').onclick = () => {
  const doc = active(); if (!doc) return;
  const url = URL.createObjectURL(new Blob([doc.text],{type:'text/plain;charset=utf-8'}));
  const link = document.createElement('a'); link.href = url; link.download = doc.name; link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
};
document.addEventListener('keydown', e => {
  if (!e.ctrlKey && !e.metaKey) return;
  if (e.key.toLowerCase() === 's') { e.preventDefault(); flush(); }
  if (active() && !e.shiftKey && !e.altKey) {
    const key = e.key.toLowerCase();
    if (key === 'f' || key === 'p') { e.preventDefault(); setSearchScope(key === 'p' ? 'names' : 'text'); }
  }
});
document.addEventListener('visibilitychange', () => { if (document.hidden) flush(); });
window.addEventListener('pagehide', flush);
render();
status(!loaded.ok ? storageError(loaded.error) : loaded.recovered ? 'Recovered the last readable draft snapshot.' : loaded.state ? 'Restored local drafts.' : 'Sample drafts. Changes save in this browser.');
