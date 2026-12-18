// Measure isolated local editor UI. Optional first argument: baseline checkout to serve.
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { resolve, relative, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(import.meta.url)(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = resolve(process.argv[2] || resolve(dirname(fileURLToPath(import.meta.url)), '..'));
const mime = {'.html':'text/html','.mjs':'text/javascript','.css':'text/css'};
const server = createServer(async (req,res) => {
  try {
    let name = new URL(req.url,'http://localhost').pathname;
    if(name==='/favicon.ico') return res.writeHead(204).end();
    const file=resolve(root,'.'+(name==='/'?'/index.html':name));
    if(relative(root,file).split('/').some(v=>v.startsWith('.')) || !mime[extname(file)]) throw Error();
    const bytes=await readFile(file); res.writeHead(200,{'Content-Type':mime[extname(file)],'Cache-Control':'no-store'}).end(bytes);
  } catch { res.writeHead(404).end(); }
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));
const origin='http://127.0.0.1:'+server.address().port;
let browser;
const fixtures=[{name:'everyday',count:40,small:1500,big:32768},{name:'heavy',count:160,small:2800,big:196608}];
try {
  browser=await chromium.launch({headless:true,...(process.env.CHROME_PATH?{executablePath:process.env.CHROME_PATH}:{})});
  const out={browser:browser.version(),milliseconds:true,fixtures:[]};
  for(const f of fixtures) {
    const ctx=await browser.newContext({viewport:{width:1200,height:780}, serviceWorkers:'block'});
    await ctx.route('**/*',r=> new URL(r.request().url()).origin===origin?r.continue():r.abort());
    const page=await ctx.newPage();
    await page.goto(origin);
    const payload=await page.evaluate(f=>{
      const line='local daylight = Color3.fromRGB(248, 232, 210) -- source fixture\n';
      const documents=Array.from({length:f.count},(_,i)=>{
        const prefix='-- document '+i+'\n', size=i>=f.count-2?f.big:f.small;
        return {id:'doc-'+i,name:'Environment-'+i+'.luau',text:prefix+line.repeat(Math.ceil(size/line.length)).slice(0,size)+'\n-- needle-alpha / needle-bravo\n'};
      });
      const key='luau-editor:drafts:';
      let chars=0;
      for(const [suffix,revision] of [['a',1],['b',2]]){
        const raw=JSON.stringify({version:1,revision,state:{documents,activeId:'doc-0'}});
        localStorage.setItem(key+suffix,raw); chars=raw.length;
      }
      return chars;
    },f);
    await page.reload(); await page.getByTestId('document-tab').last().waitFor();
    assert.equal(await page.getByTestId('document-tab').count(),f.count);
    const result=await page.evaluate(async f=>{
      const tabs=document.querySelector('#tabs'), ed=document.querySelector('[data-testid=source-editor]'), input=document.querySelector('[data-testid=search-input]');
      const frame=()=>new Promise(r=>requestAnimationFrame(r));
      const sleep=ms=>new Promise(r=>setTimeout(r,ms));
      const rows={}, round=n=>Number(n.toFixed(2));
      let writes=0,writtenChars=0;
      const rawSet=Storage.prototype.setItem;
      Storage.prototype.setItem=function(k,v){if((k==='luau-editor:drafts:a'||k==='luau-editor:drafts:b')){ ++writes;writtenChars+=v.length; }return rawSet.call(this,k,v)};
      function stats(xs){const sorted=xs.slice().sort((a,b)=>a-b);return {n:xs.length,p50:round(sorted[Math.ceil(xs.length*.5)-1]),p95:round(sorted[Math.ceil(xs.length*.95)-1])}}
      async function measure(key,fn){
        const dispatch=[], presented=[];let retained=0; let writes0=0,chars0=0;
        for(let i=0;i<27;i++){
          await frame();
          if(i===3){writes0=writes;chars0=writtenChars;}
          const old=tabs.firstElementChild,t=performance.now();
          const done=fn(i);
          if(done) await done;
          // Force layout, then wait two frames as an approximation of a presented result.
          ed.getBoundingClientRect(); const duration=performance.now()-t;
          await frame(); await frame();
          if(i>=3){dispatch.push(duration);presented.push(performance.now()-t);retained+=Number(old===tabs.firstElementChild);}
        }
        rows[key]={ready:stats(dispatch),twoFrames:stats(presented),sameFirstTab:retained,draftWrites:writes-writes0,draftCharsWritten:writtenChars-chars0};
      }
      function open(i){const tab=tabs.children[i];tab.click();if(!ed.value.startsWith('-- document '+i+'\n'))throw Error('wrong open '+i);}
      await measure('switchSmall',i=>open(1+i%2));
      await measure('switchLarge',i=>open(f.count-2+i%2));
      await measure('searchTail',async i=>{
        const term=i%2?'needle-alpha':'needle-bravo';
        input.value=term; input.dispatchEvent(new Event('input',{bubbles:true}));
        const deadline=performance.now()+3000;
        while(!document.querySelector('[data-testid=search-result]')?.textContent.includes('· '+term)) {
          if(performance.now()>deadline)throw Error('search did not show '+term);
          await sleep(2);
        }
      });
      const scope=document.querySelector('#scope');
      if(scope && [...scope.options].some(o=>o.value==='names')){
        scope.value='names'; scope.dispatchEvent(new Event('change',{bubbles:true}));
        await measure('findFilename', async i=>{
          const target='Environment-'+(i%2?15:16)+'.luau';
          input.value=target; input.dispatchEvent(new Event('input',{bubbles:true}));
          const deadline=performance.now()+3000;
          while(document.querySelector('[data-testid=search-result]')?.textContent!==target){
            if(performance.now()>deadline)throw Error('file not found: '+target);
            await sleep(2);
          }
        });
      }
      Storage.prototype.setItem=rawSet;
      return rows;
    },f);
    // Browser process warm, no HTTP cache; this is a saved workspace reload, not a cold app launch.
    const reloads=[];
    for(let i=0;i<14;i++){
      await page.reload({waitUntil:'load'});
      assert.equal(await page.getByTestId('document-tab').count(),f.count);
      const ms=await page.evaluate(()=>performance.getEntriesByType('navigation')[0].domContentLoadedEventEnd);
      if(i>=2) reloads.push(ms);
    }
    reloads.sort((a,b)=>a-b);
    result.restoreDcl={n:reloads.length,p50:Number(reloads[5].toFixed(2)),p95:Number(reloads[11].toFixed(2))};
    out.fixtures.push({...f,charsPerSnapshot:payload,results:result});
    await ctx.close();
  }
  console.log(JSON.stringify(out,null,2));
} finally { if(browser)await browser.close(); await new Promise(r=>server.close(r)); }
