/**
 * Black-box tests for the isolated local editor. Start from any directory.
 * Install Playwright in your QA environment or set PLAYWRIGHT_PATH to its module.
 */
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {createServer} from 'node:http';
import {readFile, mkdir, writeFile} from 'node:fs/promises';
import {resolve, relative, dirname, extname, sep} from 'node:path';
import {fileURLToPath} from 'node:url';

const require = createRequire(import.meta.url);
const {chromium} = require(process.env.PLAYWRIGHT_PATH || 'playwright');
const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const evidence = process.env.QA_OUTPUT ? resolve(process.env.QA_OUTPUT) : null;
const mime = {'.html':'text/html','.mjs':'text/javascript','.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.png':'image/png','.json':'application/json'};
const server = createServer(async (req,res) => {
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = decodeURIComponent(url.pathname);
    if (pathname === '/favicon.ico') { res.writeHead(204).end(); return; }
    const path = resolve(root, '.' + (pathname === '/' ? '/index.html' : pathname));
    const parts = relative(root, path).split(sep);
    if (parts.some(p=>p.startsWith('.')) || !Object.hasOwn(mime, extname(path))) throw Error('Not served');
    const bytes = await readFile(path);
    res.writeHead(200, {'Content-Type':mime[extname(path)]+'; charset=utf-8','Cache-Control':'no-store'}).end(bytes);
  } catch { res.writeHead(404).end(); }
});
await new Promise((ok,fail)=>server.once('error',fail).listen(0, '127.0.0.1', ok));
const origin = 'http://127.0.0.1:' + server.address().port;
let browser;
const report = {browser:'', checks:[], errors:[], externalRequests:[]};
const note = (description, details={}) => {
  report.checks.push({description,...details});
  console.log('PASS', description, JSON.stringify(details));
};
const fixtureText = '-- offline editor QA\nlocal marker = "A.*b"\nlocal second = "a.*B"\nreturn marker';
try {
  browser = await chromium.launch({headless:true,...(process.env.CHROME_PATH && {executablePath:process.env.CHROME_PATH})});
  report.browser = browser.version();
  const ctx = await browser.newContext({viewport:{width:1120,height:760},serviceWorkers:'block'});
  async function guard(route) {
    const url = new URL(route.request().url());
    if ((url.protocol === 'http:' || url.protocol === 'https:') && url.origin !== origin) {
      report.externalRequests.push(url.origin); return route.abort();
    }
    return route.continue();
  }
  await ctx.route('**/*',guard);
  await ctx.routeWebSocket('**/*',ws=>{ report.externalRequests.push('WebSocket: '+new URL(ws.url()).origin); ws.close(); });
  const page = await ctx.newPage(); page.setDefaultTimeout(4500);
  page.on('pageerror',e=>report.errors.push(e.message));
  const el = n => page.getByTestId(n);
  const tabs = el('document-tab');
  const selectedTab = page.locator('[data-testid=document-tab][aria-selected=true]');
  const editor = el('source-editor');
  async function snapshot(name) {
    if(evidence) { await mkdir(evidence,{recursive:true}); await page.screenshot({path:resolve(evidence,name+'.png'),animations:'disabled'}); }
  }
  await page.goto(origin); await editor.waitFor({state:'visible'});
  const initialCount = await tabs.count(); assert.ok(initialCount>=1);
  await tabs.last().click();
  const originalTitle = await selectedTab.textContent();
  const originalText = await editor.inputValue();
  await el('new-document').click(); assert.equal(await tabs.count(),initialCount+1);
  await selectedTab.focus(); await page.keyboard.press('F2');
  const field = el('rename-input'); await field.fill('Harbor QA.luau'); await field.press('Enter');
  assert.match(await selectedTab.textContent(),/Harbor QA/);
  await editor.focus(); await editor.press('Control+a'); await page.keyboard.insertText(fixtureText);
  assert.equal(await editor.inputValue(),fixtureText);
  note('Created, renamed and edited a real tab using keyboard input');
  await selectedTab.focus(); await page.keyboard.press('ArrowLeft');
  assert.equal(await editor.inputValue(),originalText);
  assert.equal(await selectedTab.textContent(),originalTitle);
  await page.keyboard.press('ArrowRight'); assert.match(await selectedTab.textContent(),/Harbor QA/);
  assert.equal(await editor.inputValue(),fixtureText);
  note('Arrow navigation selected real tabs with independent draft buffers');

  await editor.focus(); await page.keyboard.press('Control+f');
  const search = el('search-input'); assert.equal(await search.evaluate(e=>e===document.activeElement),true);
  await search.fill('a.*b'); await el('search-result').first().waitFor();
  assert.equal(await el('search-result').count(),2);
  await el('search-result').first().click();
  const selectedText = await editor.evaluate(e=>e.value.substring(e.selectionStart,e.selectionEnd));
  assert.equal(selectedText,'A.*b');
  note('Literal case-insensitive search returned two matches and selected their original text');

  await editor.focus(); await editor.press('Control+End'); await page.keyboard.insertText('\n-- saved');
  await page.waitForFunction(() => {
    const el=document.querySelector('[data-testid=save-status]');
    return el && /saved/i.test(el.textContent) && !/unsaved/i.test(el.textContent);
  });
  await page.reload(); await editor.waitFor({state:'visible'});
  assert.match(await selectedTab.textContent(),/Harbor QA/);
  assert.equal(await editor.inputValue(),fixtureText+'\n-- saved');
  note('Reload restored the active tab and last autosaved edit');
  await snapshot('desktop');
  await page.setViewportSize({width:360,height:780});
  const metrics=await page.evaluate(()=>{
    const e=document.querySelector('[data-testid=source-editor]');
    const rect=e.getBoundingClientRect();
    return {viewport:innerWidth,pageWidth:document.documentElement.scrollWidth,editorWidth:Math.round(rect.width),editorHeight:Math.round(rect.height),editorLeft:Math.round(rect.left),editorRight:Math.round(rect.right)};
  });
  assert.ok(metrics.pageWidth<=metrics.viewport+1,'page overflow '+JSON.stringify(metrics));
  assert.ok(metrics.editorWidth>180 && metrics.editorHeight>150 && metrics.editorLeft>=-1 && metrics.editorRight<=metrics.viewport+1,JSON.stringify(metrics));
  await editor.focus(); await editor.press('Control+End'); await page.keyboard.insertText('\n-- phone');
  assert.ok((await editor.inputValue()).endsWith('-- phone'));
  await snapshot('phone');
  note('360 px viewport held the editor in bounds and accepted typing',metrics);

  page.once('dialog',dialog=>dialog.dismiss());
  await el('close-document').click();
  assert.match(await selectedTab.textContent(),/Harbor QA/);
  assert.ok((await editor.inputValue()).endsWith('-- phone'));
  page.once('dialog',dialog=>dialog.accept());
  await el('close-document').click();
  assert.equal(await tabs.count(),initialCount);
  await page.reload(); await editor.waitFor();
  assert.equal(await tabs.count(),initialCount);
  assert.equal(await tabs.filter({hasText:'Harbor QA'}).count(),0);
  note('Cancel preserved the draft; intentional removal survived reload');

  // Both pages load the same revision. Only the tab which writes first may save it.
  const rival = await ctx.newPage();
  await rival.goto(origin);
  await page.getByTestId('source-editor').fill('-- first window draft');
  await page.getByTestId('source-editor').press('Control+s');
  await rival.getByTestId('source-editor').fill('-- second window edits');
  await rival.getByTestId('source-editor').press('Control+s');
  assert.match(await rival.getByTestId('save-status').textContent(),/another window/i);
  assert.equal(await rival.getByTestId('source-editor').inputValue(),'-- second window edits');
  await page.reload();
  assert.equal(await editor.inputValue(),'-- first window draft');
  await rival.close();
  note('Two normal tabs detected a stale revision without overwriting the other window');

  // Force storage write failure only. Exercise the real UI and inspect the downloaded bytes.
  const limited = await browser.newContext({serviceWorkers:'block',acceptDownloads:true});
  await limited.route('**/*',guard);
  await limited.addInitScript(() => {Storage.prototype.setItem = () => {throw new DOMException('QA quota','QuotaExceededError');};});
  const blocked = await limited.newPage(); blocked.on('pageerror',e=>report.errors.push(e.message));
  await blocked.goto(origin);
  await blocked.getByTestId('source-editor').fill('-- hand back an unsaved draft');
  await blocked.getByTestId('source-editor').press('Control+s');
  assert.match(await blocked.getByTestId('save-status').textContent(),/storage is full/i);
  const downloadPromise=blocked.waitForEvent('download');
  await blocked.getByRole('button',{name:/download/i}).click();
  const download = await downloadPromise;
  assert.equal(await download.failure(),null);
  assert.equal(await readFile(await download.path(),'utf8'),'-- hand back an unsaved draft');
  assert.ok(download.suggestedFilename().endsWith('.luau'));
  note('On simulated disk-quota failure, real Download exported the exact unsaved text');

  // Click a real anchor, preserving the user activation browsers require for beforeunload.
  async function appendLeaveLink(tab, target) {
    await tab.evaluate(href=>{
      const link=document.createElement('a');
      link.href=href;
      link.textContent='Leave editor (QA)';
      Object.assign(link.style,{position:'fixed',bottom:'4px',right:'4px',zIndex:'999',background:'white',color:'black'});
      document.body.append(link);
    }, target);
    return tab.getByRole('link',{name:'Leave editor (QA)',exact:true});
  }
  const blockedLink=await appendLeaveLink(blocked,'/?try-leave-unsaved');
  const fromBlocked=blocked.url();
  // Set up both waiters before clicking: without a guard the page really does leave.
  const maybeDialog=blocked.waitForEvent('dialog',{timeout:2000})
    .then(async dialog=>{const type=dialog.type(); await dialog.dismiss(); return type;})
    .catch(()=>null);
  await blockedLink.click({noWaitAfter:true});
  assert.equal(await maybeDialog,'beforeunload','browser must warn before discarding an unsaved draft');
  assert.equal(blocked.url(),fromBlocked);
  assert.equal(await blocked.getByTestId('source-editor').inputValue(),'-- hand back an unsaved draft');
  await limited.close();
  note('Canceling the native leave-page warning kept the exact unsaved draft');

  const savedLink=await appendLeaveLink(page,'/?try-leave-saved');
  const savedDialogs=[];
  const recordSavedDialog=async dialog=>{savedDialogs.push(dialog.type()); await dialog.accept();};
  page.on('dialog',recordSavedDialog);
  await Promise.all([page.waitForURL(origin+'/?try-leave-saved'),savedLink.click()]);
  page.off('dialog',recordSavedDialog);
  assert.deepEqual(savedDialogs,[],'a saved draft should not prompt before leaving');
  assert.equal(await editor.inputValue(),'-- first window draft');
  note('A saved draft allowed immediate navigation without warning and was restored afterward');

  // A draft written on a different OS may carry CRLF. Browser textareas expose LF.
  const imported = await ctx.newPage();
  await imported.goto(origin);
  await imported.evaluate(()=>{
    const draft={id:'qa-crlf',name:'Mixed.luau',text:'-- a\r\n-- b\r\nlocal marker = true'};
    localStorage.clear();
    localStorage.setItem('luau-editor:drafts:a',JSON.stringify({version:1,revision:1,state:{documents:[draft],activeId:draft.id}}));
  });
  await imported.reload();
  await imported.getByTestId('search-input').fill('marker');
  const hit=imported.getByTestId('search-result');
  assert.match(await hit.textContent(),/line 3, column 7/i);
  await hit.click();
  assert.equal(await imported.getByTestId('source-editor').evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'marker');
  await imported.close();
  note('A restored Windows CRLF draft selected the exact match after two line breaks');

  // A navigation-only gesture must neither recreate file tabs nor serialize drafts.
  const nav = await browser.newContext({serviceWorkers:'block'}); await nav.route('**/*', guard);
  const viewer = await nav.newPage(); await viewer.goto(origin);
  await viewer.getByTestId('source-editor').fill('-- workspace fixture'); await viewer.keyboard.press('Control+s');
  await viewer.evaluate(() => {
    window.firstFileTab = document.querySelector('[role=tab]');
    window.navSlots = ['a','b'].map(k=>localStorage.getItem('luau-editor:drafts:'+k));
  });
  await viewer.keyboard.press('Control+p');
  const quickFind = viewer.getByTestId('search-input');
  await quickFind.fill('TID'); await quickFind.press('Enter');
  assert.equal(await viewer.locator('[role=tab][aria-selected=true]').textContent(),'Tide.luau');
  assert.equal(await viewer.evaluate(()=>window.firstFileTab === document.querySelector('[role=tab]')),true);
  assert.equal(await viewer.evaluate(()=>window.navSlots.every((v,i)=>v===localStorage.getItem('luau-editor:drafts:'+['a','b'][i]))),true);
  await viewer.reload();
  assert.equal(await viewer.locator('[role=tab][aria-selected=true]').textContent(),'Tide.luau');
  note('Quick-open found a file name without rebuilding tabs or overwriting draft snapshots; the selection survived reload');
  await viewer.keyboard.press('Control+f'); await quickFind.fill('height');
  assert.equal(await viewer.getByTestId('search-result').count(),1);
  await viewer.getByTestId('source-editor').fill('new buffer without matches');
  await viewer.getByTestId('search-result').waitFor({state:'detached'});
  await quickFind.fill('new buffer'); await quickFind.press('Enter');
  assert.equal(await viewer.getByTestId('source-editor').evaluate(e=>e.value.slice(e.selectionStart,e.selectionEnd)),'new buffer');
  await nav.close();
  note('Text search discarded its previous document index after typing');
  assert.deepEqual(report.externalRequests,[], 'unexpected remote connections');
  assert.deepEqual(report.errors,[], 'uncaught page errors');
  note('No external page requests, WebSockets or uncaught page errors');
} finally {
  if(evidence) { await mkdir(evidence,{recursive:true}); await writeFile(resolve(evidence,'report.json'),JSON.stringify(report,null,2)+'\n'); }
  if(browser) await browser.close();
  await new Promise(resolve=>server.close(resolve));
}
