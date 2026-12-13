/* Real WebRTC and WebSocket signaling with the same relay logic as the Worker. */
const {chromium}=require('playwright');
const {WebSocketServer}=require('ws');
const assert=require('node:assert/strict');
const URL='http://127.0.0.1:8765/arcanum_tarot_browsergame_codex.html';
const wait=(page,fn,arg)=>page.waitForFunction(fn,arg,{timeout:60000,polling:150});
async function run(){
  const {Relay}=await import('../signaling/relay.mjs');
  const rooms=new Map();
  const wss=new WebSocketServer({host:'127.0.0.1',port:0,maxPayload:65536});
  await new Promise(resolve=>wss.once('listening',resolve));
  wss.on('connection',(ws,req)=>{
    const room=/^\/room\/([a-f0-9]{64})$/.exec(req.url)?.[1];
    if(!room){ws.close();return;}
    if(!rooms.has(room))rooms.set(room,new Set());
    const peers=rooms.get(room);peers.add(ws);let attachment={role:'pending'};
    ws.deserializeAttachment=()=>attachment;ws.serializeAttachment=a=>{attachment=a;};
    const relay=new Relay(room,()=>[...peers]);
    ws.on('message',(data,binary)=>void relay.receive(ws,binary?data:data.toString()).catch(()=>ws.close()));
    ws.on('close',()=>{peers.delete(ws);relay.drop(ws);if(!peers.size)rooms.delete(room);});
  });
  const server='ws://127.0.0.1:'+wss.address().port;
  let browser;
  try{
    browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--use-gl=angle','--use-angle=swiftshader']});
    for(const seats of [2,3,6]){
      const contexts=[],pages=[],errors=[];
      const newPage=async(i,url)=>{
        const ctx=await browser.newContext({viewport:i===0?{width:1280,height:800}:{width:390,height:844},serviceWorkers:'block'});
        contexts.push(ctx);const page=await ctx.newPage();pages.push(page);
        page.on('pageerror',e=>errors.push(e.message));
        await page.goto(url,{waitUntil:'domcontentloaded'});
        await wait(page,()=>window.ArcanumOnline&&window.ArcanumWorkspace.current()==='multiplayer');
        await page.locator('#online-stun').uncheck();
        await page.locator('#online-name').fill('Seat '+i);
        return page;
      };
      try{
        const host=await newPage(0,URL+'#tab-multiplayer');
        await host.locator('#online-mode').selectOption('standard');
        await host.locator('#online-seats').selectOption(String(seats));
        await host.locator('#online-link-server').fill(server);
        await host.locator('#online-link-create').click();
        await host.locator('#online-link-share').waitFor({state:'visible'});
        const link=await host.locator('#online-link-output').inputValue();
        assert.match(link,/#room=[a-f0-9]{64}&signal=/);
        // Guests arrive concurrently using the exact same link.
        const guests=await Promise.all(Array.from({length:seats-1},(_,i)=>newPage(i+1,link)));
        await Promise.all(guests.map(async guest=>{
          assert.equal(await guest.locator('#online-link-input').inputValue(),link);
          await guest.locator('#online-link-join').click();
          await wait(guest,()=>window.ArcanumOnline.getInfo()?.connectionState==='CONNECTED');
          await guest.locator('#online-ready').click();
        }));
        await wait(host,n=>{const s=window.ArcanumOnline.getInfo();return s?.roster.length===n&&s.roster.every(p=>p.connected&&p.ready);},seats);
        await host.locator('#online-start').click();
        await Promise.all(pages.map(p=>wait(p,()=>window.ArcanumOnline.getInfo()?.view?.phase==='bidding')));
        const states=await Promise.all(pages.map(p=>p.evaluate(()=>window.ArcanumOnline.getInfo())));
        assert.equal(new Set(states.map(s=>s.playerId)).size,seats);
        for(const s of states){assert.equal(s.mode,'standard');assert.equal(s.view.players.length,seats);assert.equal(s.view.players.filter(p=>Object.hasOwn(p,'hand')).length,1);}
        assert.deepEqual(errors,[]);
        console.log('Room link Chromium: '+seats+' seats connected, Standard match started with a single link');
      }finally{await Promise.all(contexts.map(c=>c.close()));}
    }
  }finally{if(browser)await browser.close();for(const ws of wss.clients)ws.terminate();await new Promise(r=>wss.close(r));}
}
run().catch(e=>{console.error(e);process.exitCode=1;});
