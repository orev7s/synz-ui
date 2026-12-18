// Usage: node performance/compare-search.mjs /path/to/older-search.mjs
import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { createTextSearcher, findDocuments } from './search.mjs';
if (!process.argv[2]) throw Error('Pass the baseline search module (see performance/README.md).');
const baseline = await import(pathToFileURL(resolve(process.argv[2])));
const row = 'local function UpdateIndicator(state) return state.ready end\n';
const text = row.repeat(Math.ceil(8 * 1024**2 / row.length)) + '-- sentinel_at_eof';
const ready = createTextSearcher(text);
const eof = 'sentinel_at_eof';
const elapsed = fn => { const t = performance.now(); fn(); return performance.now()-t; };
const stat = (values,f) => values.sort((a,b)=>a-b)[Math.ceil(values.length*f)-1];
function compare(name, before, after) {
  const a=[], b=[];
  for (let i=0;i<35;i++) {
    // Interleave measurements in alternating order to reduce systematic bias.
    const times = i%2===0 ? [elapsed(before),elapsed(after)] : [elapsed(after),elapsed(before)].reverse();
    if(i>=5){ a.push(times[0]); b.push(times[1]); }
  }
  console.log(name + ' (ms): before ' + stat(a,.5).toFixed(3) + ' / ' + stat(a,.95).toFixed(3) +
    ', after ' + stat(b,.5).toFixed(3) + ' / ' + stat(b,.95).toFixed(3) + ' (median / p95)');
}
assert.deepEqual(ready(eof),baseline.searchText(text,eof));
compare('8 MiB cold EOF hit',()=>baseline.searchText(text,eof),()=>createTextSearcher(text)(eof));
for (const [name,q] of [['repeated EOF hit',eof],['dense capped hit','local'],['absent','not_here_ever']]) {
  compare('8 MiB '+name,()=>baseline.searchText(text,q),()=>ready(q));
}
// New feature: absolute timing only; the prior build has no filename search.
const docs = Array.from({length:20_000},(_,i)=>({name:'Scene-'+i+'.luau'}));
for(const q of ['Scene-','Scene-19999','absent']){
  const times=Array.from({length:35},()=>elapsed(()=>findDocuments(docs,q))).slice(5);
  console.log('20,000 filenames / '+q+' (ms): '+stat(times,.5).toFixed(3)+' / '+stat(times,.95).toFixed(3)+' (median / p95)');
}

// Probe layouts that stress line tracking independently of literal matching.
for (const [label, body] of [
  ['1 MiB all newlines', '\n'.repeat(1024**2)],
  ['16 KiB short source', 'local title = "sky"\n'.repeat(819)],
  ['4 MiB 64 KiB lines', ('a'.repeat(65_535)+'\n').repeat(64)],
  ['1.05M units mixed CR and CRLF', 'local t=2\r\nlocal x=9\r'.repeat(50_000)]
]) {
  const source = body + 'NeEdLe';
  const query = 'needle';
  const cached = createTextSearcher(source);
  assert.deepEqual(cached(query), baseline.searchText(source, query));
  compare(label+' cold EOF',()=>baseline.searchText(source,query),()=>createTextSearcher(source)(query));
  compare(label+' repeated EOF',()=>baseline.searchText(source,query),()=>cached(query));
}
