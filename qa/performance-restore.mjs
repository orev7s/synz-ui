// Paired fresh browser-context restore diagnostic; pass each exported checkout.
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, relative, extname, sep } from 'node:path';
import assert from 'node:assert/strict';
const { chromium }=createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH||'playwright');
const roots=process.argv.slice(2).map(p=>resolve(p));
if(roots.length!==2)throw Error('Expected paths to baseline and candidate offline editor snapshots');
const names=['before','after'], mime={'.html':'text/html','.mjs':'text/javascript','.css':'text/css'};
const server=createServer(async(req,res)=>{try{
  const [kind,...rest]=new URL(req.url,'http://localhost').pathname.slice(1).split('/');
  if(kind==='seed'||kind==='favicon.ico')return res.writeHead(200,{'content-type':'text/html'}).end('<!doctype html>');
  const root=roots[names.indexOf(kind)]; if(!root)throw Error();
  const path=resolve(root,rest.join('/')||'index.html');
  if(relative(root,path).split(sep).some(p=>p.startsWith('.'))||!mime[extname(path)])throw Error();
  res.writeHead(200,{'Cache-Control':'no-store','Content-Type':mime[extname(path)]}).end(await readFile(path));
}catch{res.writeHead(404).end();}});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
const browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
const line='local daylight = Color3.fromRGB(248, 232, 210) -- source fixture\n';
const documents=Array.from({length:160},(_,i)=>{const size=i>=158?196608:2800;return {
  id:'doc-'+i,name:'Environment-'+i+'.luau',
  text:'-- document '+i+'\n'+line.repeat(Math.ceil(size/line.length)).slice(0,size)+'\n-- needle-alpha / needle-bravo\n'
}});
const state={documents,activeId:'doc-159'};
const snap=[1,2].map(revision=>JSON.stringify({version:1,revision,state}));
const sampleCount=Number(process.env.PERF_PAIRS_PER_BLOCK||8);
const round=n=>Number(n.toFixed(2));
const percentile=(xs,p)=>round(xs.slice().sort((a,b)=>a-b)[Math.ceil(xs.length*p)-1]);
function summary(ss){return Object.fromEntries(Object.keys(ss[0]).map(k=>[k,{p50:percentile(ss.map(s=>s[k]),.5),p95:percentile(ss.map(s=>s[k]),.95)}]));}
async function sample(which){
 const ctx=await browser.newContext({viewport:{width:1200,height:780},serviceWorkers:'block'});
 try {
  const page=await ctx.newPage(); await page.goto(origin+'/seed');
  await page.evaluate(s=>{localStorage.setItem('luau-editor:drafts:a',s[0]);localStorage.setItem('luau-editor:drafts:b',s[1]);},snap);
  const times=async()=>await page.evaluate(()=>{
    const nav=performance.getEntriesByType('navigation')[0],res=performance.getEntriesByType('resource').filter(x=>/\.(mjs|css)$/.test(new URL(x.name).pathname));
    const last=Math.max(nav.responseEnd,...res.map(x=>x.responseEnd));
    const ok=document.querySelectorAll('[role=tab]').length===160&&document.querySelector('#source').value.startsWith('-- document 159\n');if(!ok)throw Error('wrong rendered workspace');
    return {htmlResponse:nav.responseEnd,resourcesReady:last,remainingToDcl:Math.max(0,nav.domContentLoadedEventEnd-last),dcl:nav.domContentLoadedEventEnd,load:nav.loadEventEnd};
  });
  await page.goto(origin+'/'+which+'/');const mount=await times();
  await page.reload({waitUntil:'load'});const reload=await times();
  return {mount,reload};
 }finally {await ctx.close();}
}
try{
 const sequence=[['before','after'],['after','before'],['before','after']];
 const aggregate={before:{mount:[],reload:[]},after:{mount:[],reload:[]}},blocks=[];
 for(const order of sequence){
  const data={before:{mount:[],reload:[]},after:{mount:[],reload:[]}};
  for(let pair=0;pair<sampleCount+1;pair++)for(const w of order){
   const s=await sample(w); if(pair===0)continue;
   for(const k of ['mount','reload']){data[w][k].push(s[k]);aggregate[w][k].push(s[k]);}
  }
  blocks.push({order:order.join(' → '),n:sampleCount,...Object.fromEntries(names.map(n=>[n,{mount:summary(data[n].mount),reload:summary(data[n].reload)}]))});
 }
 assert.equal(aggregate.after.reload.length,sequence.length*sampleCount);
 const sums=Object.fromEntries(names.map(n=>[n,{mount:summary(aggregate[n].mount),reload:summary(aggregate[n].reload)}]));
 console.log(JSON.stringify({browser:browser.version(),unit:'ms',pairsPerBlock:sampleCount,summary:sums,blocks},null,2));
}finally{await browser.close();await new Promise(r=>server.close(r));}
