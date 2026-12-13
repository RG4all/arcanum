/* PWA end-to-end on a nested static deployment path. */
const { chromium } = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const http = require('node:http');
const crypto = require('node:crypto');
const vm = require('node:vm');
const root = path.resolve(__dirname,'..');
const shell='arcanum_tarot_browsergame_codex.html';
const originalManifest=fs.readFileSync(path.join(root,'precache-manifest.js'),'utf8');
const sandbox={self:{}};
vm.runInNewContext(originalManifest,sandbox);
const original=sandbox.self.ARCANUM_PRECACHE;
const clone=x=>JSON.parse(JSON.stringify(x));
const hash=b=>crypto.createHash('sha1').update('blob '+b.length+'\0').update(b).digest('hex');
const next=clone(original);
next.version='0.8.0-beta.2';
const nextHtml=Buffer.from(fs.readFileSync(path.join(root,shell),'utf8').replaceAll(original.version,next.version));
const nextRules=Buffer.from(fs.readFileSync(path.join(root,'js/rules.js'),'utf8')+'\n// Test fixture: release update, same rule semantics.\n');
next.assets.find(a=>a.path===shell).sha=hash(nextHtml);
next.assets.find(a=>a.path==='js/rules.js').sha=hash(nextRules);
next.id=crypto.createHash('sha1').update(JSON.stringify(next.assets)).digest('hex');
const nextManifest='self.ARCANUM_PRECACHE = '+JSON.stringify(next)+';\n';
let variant='old';
const types={'.html':'text/html; charset=utf-8','.js':'application/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.png':'image/png','.webmanifest':'application/manifest+json'};
const server=http.createServer((req,res)=>{
  const url=new URL(req.url,'http://127.0.0.1');
  if(!url.pathname.startsWith('/game/')) {res.writeHead(404).end();return;}
  const file=url.pathname.slice('/game/'.length)||shell;
  if(file==='private-session') {res.writeHead(200,{'Content-Type':'text/plain'}).end('not cacheable');return;}
  if(!original.assets.some(a=>a.path===file)&&!['sw.js','precache-manifest.js'].includes(file)) {res.writeHead(404).end();return;}
  let body=fs.readFileSync(path.join(root,file));
  if(variant!=='old') {
    if(file==='precache-manifest.js') body=Buffer.from(nextManifest);
    if(file===shell) body=nextHtml;
    if(file==='js/rules.js') body=variant==='broken'?Buffer.from('bad release'):nextRules;
    if(file==='sw.js') body=Buffer.concat([body,Buffer.from('\n// fixture '+variant+'\n')]);
  }
  res.writeHead(200,{'Content-Type':types[path.extname(file)]||'application/octet-stream','Cache-Control':'no-store'});
  res.end(body);
});
async function round(page) {
  const result=await page.evaluate(()=>{
    const game=window.GameEngine;
    window.currentActiveMode='raw';game.seed=1729;game.initGame(3);game.submitHumanBid(1);
    let moves=0;
    while(game.phase==='playing'&&moves<120) {
      const idx=game.activePlayerIdx,legal=game.legalCardIndices(idx);
      if(!legal.length)throw Error('No legal card');
      game.playCard(idx,legal[0]);moves++;
    }
    game.clearTimers();
    return {phase:game.phase,moves,deck:Object.keys(window.ArcanumCards.DECK_BY_UID).length};
  });
  assert.equal(result.phase,'roundOver');assert.ok(result.moves>=9);assert.equal(result.deck,78);
}
async function run(){
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  const url='http://127.0.0.1:'+server.address().port+'/game/'+shell;
  let browser;
  try {
    browser=await chromium.launch({channel:'chromium',headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']});
    const context=await browser.newContext({viewport:{width:390,height:844},serviceWorkers:'allow'});
    function diagnostics(page) {
      page.on('pageerror',error=>console.error('PWA pageerror:',error.message));
      page.on('requestfailed',request=>{
        if(request.url().startsWith(url.split('/game/')[0]))
          console.log('PWA local request failed:',new URL(request.url()).pathname,request.failure()?.errorText);
      });
      page.on('response',response=>{
        if(response.status()>=400&&response.url().startsWith(url.split('/game/')[0]))
          console.log('PWA local HTTP:',response.status(),new URL(response.url()).pathname);
      });
      return page;
    }
    let page=diagnostics(await context.newPage());
    await page.goto(url,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(async()=> {
      const r=await navigator.serviceWorker.getRegistration();
      return r&&r.active&&r.active.state==='activated';
    },null,{timeout:30000});
    console.log('PWA initial worker activated');
    // No claim(): activation alone must not take over a document loaded before
    // the worker existed. Use a normal renderer-initiated reload, as a user would.
    // The full Chromium channel avoids headless-shell navigation differences.
    assert.equal(await page.evaluate(()=>navigator.serviceWorker.controller===null),true,
      'Initial uncontrolled document must not be forcibly claimed');
    async function normalNavigation(target, reload=false) {
      const [response]=await Promise.all([
        page.waitForNavigation({waitUntil:'domcontentloaded',timeout:30000}),
        page.evaluate(({target,reload})=>{if(reload)location.reload();else location.assign(target);},{target,reload})
      ]);
      assert.ok(response,'Expected a document navigation');
      return response;
    }
    try {
      const response=await normalNavigation(url,true);
      await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated',null,{timeout:30000,polling:100});
      assert.ok(response.fromServiceWorker(),'Initial reload must be served by the active worker');
      await page.waitForFunction(()=>Boolean(window.GameEngine),null,{timeout:30000});
    } catch (error) {
      console.error('PWA first controlled navigation:',await page.evaluate(async()=>{
        const r=await navigator.serviceWorker.getRegistration();
        const keys=await caches.keys();
        return {url:location.pathname,secure:isSecureContext,scope:r?.scope,script:r?.active?.scriptURL,controller:navigator.serviceWorker.controller?.state,
          active:r?.active?.state,waiting:r?.waiting?.state,game:!!window.GameEngine,
          html:document.title,cacheKeys:keys,cacheCounts:await Promise.all(keys.map(async k=>(await (await caches.open(k)).keys()).length))};
      }));
      throw error;
    }
    assert.equal(await page.locator('meta[name=version]').getAttribute('content'),original.version);
    const cdp=await context.newCDPSession(page);
    const manifest=await cdp.send('Page.getAppManifest');
    assert.ok(manifest.data.includes('ARCANUM'));
    assert.equal(manifest.errors.filter(e=>e.critical).length,0);
    // Session-shaped URLs, including a query against a static path, may never enter the release cache.
    await page.evaluate(async()=> {
      await fetch('./private-session?token=fake-secret');
      await fetch('./js/rules.js?turn=not-a-real-password');
      sessionStorage.setItem('test-rejoin-secret','fake-token');
    });
    const checkCache=async(p,id)=>{
      const cache=await p.evaluate(async()=>{
        const names=(await caches.keys()).filter(n=>n.startsWith('arcanum-static:'));
        const entries=await Promise.all(names.map(async n=>({name:n,urls:(await (await caches.open(n)).keys()).map(r=>r.url)})));
        return entries;
      });
      const entry=cache.find(c=>c.name.endsWith(id));assert.ok(entry);
      assert.equal(entry.urls.length,original.assets.length);
      assert.ok(entry.urls.every(u=>!u.includes('?')&&!u.includes('private-session')));
      return cache;
    };
    await checkCache(page,original.id);
    console.log('PWA controlled initial release with complete cache');
    await context.setOffline(true);
    assert.ok((await normalNavigation(url,true)).fromServiceWorker(),'Offline shell must come from the worker');
    await page.waitForFunction(()=>window.GameEngine&&navigator.serviceWorker.controller?.state==='activated');
    await round(page);
    await context.setOffline(false);
    // A bad new rules asset must fail install, leaving old client and release intact.
    variant='broken';
    const failed=page.evaluate(async()=>{
      const reg=await navigator.serviceWorker.getRegistration();
      await new Promise((resolve,reject)=>{
        const timeout=setTimeout(()=>reject(Error('update failure not observed')),30000);
        const watch=()=>{
          const w=reg.installing;
          if(!w)return;
          const state=()=>{if(w.state==='redundant'){clearTimeout(timeout);resolve();}};
          w.addEventListener('statechange',state);state();
        };
        reg.addEventListener('updatefound',watch,{once:true});
        reg.update().then(watch).catch(reject);
      });
    });
    await failed;
    assert.equal((await checkCache(page,original.id)).length,1);
    console.log('PWA bad release rejected; original cache retained');
    await context.setOffline(true);
    assert.ok((await normalNavigation(url,true)).fromServiceWorker(),'Old release must still work offline');
    await round(page);
    await context.setOffline(false);
    // Complete new release waits rather than forcibly replacing an old client.
    variant='new';
    await page.evaluate(async()=>{const r=await navigator.serviceWorker.getRegistration();await r.update();});
    await page.waitForFunction(async({id,count})=>{
      const r=await navigator.serviceWorker.getRegistration();
      if(!r||!r.waiting||r.waiting.state!=='installed')return false;
      const keys=(await caches.keys()).filter(k=>k.endsWith(id));
      return keys.length===1&&(await (await caches.open(keys[0])).keys()).length===count;
    },{id:next.id,count:original.assets.length},{timeout:30000});
    assert.equal(await page.locator('meta[name=version]').getAttribute('content'),original.version);
    assert.equal((await checkCache(page,next.id)).length,2);
    console.log('PWA new verified release waiting; old client retained');
    // Poll activation from a non-controlled same-origin page to avoid keeping old client alive.
    await page.close();
    page=diagnostics(await context.newPage());
    // Opening the exact scoped app only after the new worker has activated avoids racing old worker.
    await page.goto(new URL('/outside',url).href,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(async({url,id})=>{
      const r=await navigator.serviceWorker.getRegistration(url);
      const keys=(await caches.keys()).filter(k=>k.startsWith('arcanum-static:'));
      return r&&r.active&&r.active.state==='activated'&&!r.waiting&&keys.length===1&&keys[0].endsWith(id);
    },{url,id:next.id},{timeout:30000});
    assert.ok((await normalNavigation(url)).fromServiceWorker(),'New release navigation must come from the worker');
    await page.waitForFunction(()=>navigator.serviceWorker.controller?.state==='activated',null,{timeout:30000,polling:100});
    assert.equal(await page.locator('meta[name=version]').getAttribute('content'),next.version);
    assert.equal((await checkCache(page,next.id)).length,1);
    await context.setOffline(true);
    assert.ok((await normalNavigation(url,true)).fromServiceWorker(),'New release must work offline');
    await round(page);
    console.log('PWA Chromium: install manifest, 78 cards offline, old release retained on broken update, atomic new release activated');
    await context.close();
  } finally {if(browser)await browser.close();await new Promise(resolve=>server.close(resolve));}
}
run().catch(error=>{console.error(error);process.exitCode=1;});
