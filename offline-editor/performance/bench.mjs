import { performance } from 'node:perf_hooks';
import { searchText } from './search.mjs';
const row = 'local function UpdateIndicator(state) return state.ready end\n';
const sizes = [1,8];
for (const size of sizes) {
  const text = row.repeat(Math.ceil((size*1024*1024)/row.length)) + '-- sentinel_at_eof';
  for (const [label,q] of [['dense early limit','local'],['single EOF hit','sentinel_at_eof'],['not found','no_such_token']]) {
    const samples = [];
    let r;
    for (let i=0;i<35;i++) {
      const begin=performance.now();
      r = searchText(text,q);
      const elapsed=performance.now()-begin;
      if(i>=5) samples.push(elapsed);
    }
    samples.sort((a,b)=>a-b);
    console.log(`${(text.length/1024/1024).toFixed(2)} MiB | ${label} | ${r.matches.length} hits${r.truncated?'+':''} | median ${((samples[14]+samples[15])/2).toFixed(2)} ms | p95 ${samples[28].toFixed(2)} ms`);
  }
}
