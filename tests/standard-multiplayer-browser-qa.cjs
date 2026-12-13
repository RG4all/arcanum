/* Real local WebRTC, independent contexts; app-message fault injection only. */
const {chromium}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs/promises');
const path=require('node:path');
const seats=Number(process.argv[2]);
assert.ok([2,3,6].includes(seats));
const URL='http://127.0.0.1:8765/arcanum_tarot_browsergame_codex.html';
const OUT=path.resolve('qa-artifacts');
const get=p=>p.evaluate(()=>window.ArcanumOnline.getInfo());
const wait=(p,fn,arg)=>p.waitForFunction(fn,arg,{timeout:45000,polling:150});
const click=async(p,selector)=>{
  await p.locator(selector).first().waitFor({state:'attached',timeout:20000});
  await p.locator(selector).first().evaluate(el=>{if(el.disabled||el.closest('[hidden]'))throw Error('Control disabled/hidden');el.click();});
};
async function open(p){
  await p.goto(URL+'#tab-multiplayer',{waitUntil:'domcontentloaded'});
  await wait(p,()=>window.ArcanumOnline&&window.ArcanumWorkspace);
  // A hash-only navigation must not accidentally replace a real reload.
  await p.locator('#tab-multiplayer').waitFor({state:'visible'});
  await p.locator('#online-stun').uncheck();
}
async function signal(p,kind,rejoin=false,old=''){
  await wait(p,({kind,rejoin,old})=>{
    const v=document.getElementById('online-output').value;
    if(v===old)return false;
    try{const x=JSON.parse(v);return x.kind===kind&&(!rejoin||x.rejoin===true);}catch(_){return false;}
  },{kind,rejoin,old});
  return p.locator('#online-output').inputValue();
}
async function connect(host,guest,rejoinId=null){
  const old=await host.locator('#online-output').inputValue();
  if(rejoinId){
    await host.locator('#online-rejoin-seat').selectOption(rejoinId);
    await click(host,'#online-rejoin-offer');
  }else await click(host,'#online-invite');
  const offer=await signal(host,'offer',!!rejoinId,old);
  const oldAnswer=await guest.locator('#online-output').inputValue();
  await guest.locator('#online-input').fill(offer);
  await click(guest,'#online-join');
  const answer=await signal(guest,'answer',false,oldAnswer);
  await host.locator('#online-input').fill(answer);
  await click(host,rejoinId?'#online-rejoin-accept':'#online-accept');
  await wait(guest,()=>window.ArcanumOnline.getInfo()?.connectionState==='CONNECTED');
  if(!rejoinId)await click(guest,'#online-ready');
}
function publicView(v){return {...v,players:v.players.map(({hand,...p})=>p)};}
async function synchronized(pages,seq){
  await Promise.all(pages.map(p=>wait(p,seq=>{
    const s=window.ArcanumOnline.getInfo();
    return s?.view?.sequence===seq&&!s.paused&&!s.pendingAction;
  },seq)));
  const states=await Promise.all(pages.map(get));
  const canonical=publicView(states[0].view),history=states[0].history;
  const keys=history.map(e=>e.sequence+':'+e.eventIndex);
  assert.equal(new Set(keys).size,keys.length);
  for(const s of states){
    assert.deepEqual(publicView(s.view),canonical);
    assert.deepEqual(s.history,history);
    assert.equal(s.view.players.filter(p=>Object.hasOwn(p,'hand')).length,1);
    assert.ok(s.view.players.find(p=>p.id===s.playerId).hand);
    assert.ok(!('seed'in s.view)&&!('rngState'in s.view));
    assert.ok(s.view.currentTrick.every(c=>!c.hidden||!('uid'in c)));
    assert.ok(s.history.every(e=>!(e.type==='CardPlayed'&&e.hidden&&'uid'in e)));
    assert.ok(!JSON.stringify(s).includes('"nextToken"')&&!JSON.stringify(s).includes('"token"'));
  }
  const dom=await Promise.all(pages.map(p=>p.evaluate(()=>({
    scores:[...document.querySelectorAll('#online-players .online-scorecard-stats')].map(e=>e.innerText),
    log:[...document.querySelectorAll('#online-log .online-log-entry')].map(e=>e.innerText),
    hand:document.querySelectorAll('#online-hand .online-hand-card').length
  }))));
  for(let i=0;i<dom.length;i++){
    assert.deepEqual(dom[i].scores,dom[0].scores);
    assert.deepEqual(dom[i].log,dom[0].log);
    assert.equal(dom[i].hand,states[i].view.players.find(p=>p.id===states[i].playerId).hand.length);
    assert.equal(dom[i].scores.length,seats);
    assert.equal(dom[i].log.length,history.length);
  }
  return states;
}
async function run(){
  await fs.mkdir(OUT,{recursive:true});
  const browser=await chromium.launch({headless:true,args:['--no-sandbox','--disable-dev-shm-usage','--disable-gpu']});
  const contexts=[],pages=[],errors=[];
  const report={status:'FAIL',seats,mode:'standard',chromium:browser.version(),network:'local host candidates; STUN/TURN off; application message faults only',checks:[],actions:0};
  try{
    for(let i=0;i<seats;i++){
      const context=await browser.newContext({viewport:i%2?{width:390,height:844}:{width:1280,height:800}});
      contexts.push(context);
      await context.route('**/*',route=>route.request().url().startsWith('http://127.0.0.1:8765/')?route.continue():route.abort());
      await context.addInitScript(()=>{
        const original=RTCDataChannel.prototype.send;
        window.__qaFault={dropNext:false,dropped:0,delayed:0,delayMs:0};
        RTCDataChannel.prototype.send=function(data){
          let type;try{type=JSON.parse(data).type;}catch(_){}
          const f=window.__qaFault;
          if(type==='action'&&f.dropNext){f.dropNext=false;f.dropped++;return;}
          if(type==='action'&&f.delayMs){f.delayed++;setTimeout(()=>{if(this.readyState==='open')original.call(this,data);},f.delayMs);return;}
          return original.call(this,data);
        };
      });
      const p=await context.newPage();pages.push(p);
      p.on('pageerror',()=>errors.push('uncaught browser error at seat '+i));
      await open(p);await p.locator('#online-name').fill('QA '+(i+1));
    }
    const host=pages[0];
    await host.locator('#online-mode').selectOption('standard');
    await host.locator('#online-seats').selectOption(String(seats));
    await click(host,'#online-create');
    for(let i=1;i<seats;i++){
      await connect(host,pages[i]);
      await wait(host,i=>{const s=window.ArcanumOnline.getInfo();return s.roster.length===i+1&&s.roster.every(p=>p.connected&&p.ready);},i);
    }
    await click(host,'#online-start');
    await wait(host,()=>!!window.ArcanumOnline.getInfo()?.view);
    let states=await synchronized(pages,(await get(host)).view.sequence);
    const byId=new Map(states.map((s,i)=>[s.playerId,pages[i]]));
    const guest=pages[1],guestId=states[1].playerId;
    await guest.evaluate(()=>{window.__qaFault.delayMs=150;});
    let faultDone=false,delayChecked=false;
    while(states[0].view.phase!=='roundOver'&&states[0].view.phase!=='gameOver'&&report.actions<150){
      const v=states[0].view;
      const actor=v.phase==='priestess'?v.pendingPriestess.playerId:v.players[v.activePlayerIdx].id;
      const page=byId.get(actor);assert.ok(page);
      const selector=v.phase==='bidding'?'#online-bids [data-online-bid="0"]:not([disabled])':
        v.phase==='priestess'?'#online-priestess button:not([disabled])':'#online-hand [data-online-play]:not([disabled])';
      await page.locator(selector).first().waitFor({state:'visible',timeout:20000});
      if(actor===guestId&&v.phase==='playing'&&!faultDone){
        await guest.evaluate(()=>{window.__qaFault.dropNext=true;});
        await click(guest,selector);
        assert.equal(await guest.evaluate(()=>window.__qaFault.dropped),1);
        assert.equal((await get(host)).view.sequence,v.sequence);
        assert.equal((await get(guest)).pendingAction,true);
        const before=(await get(guest)).view;
        await guest.reload({waitUntil:'domcontentloaded'});
        await wait(guest,()=>window.ArcanumOnline&&window.ArcanumWorkspace);
        await guest.locator('#tab-multiplayer').waitFor({state:'visible'});
        await guest.locator('#online-stun').uncheck();
        await wait(host,()=>window.ArcanumOnline.getInfo()?.paused===true);
        assert.equal((await get(host)).view.sequence,v.sequence);
        const survivors=pages.filter(p=>p!==guest);
        for(const p of survivors){
          await wait(p,()=>window.ArcanumOnline.getInfo()?.paused===true);
          assert.equal(await p.locator('#online-bids button:not([disabled]):visible, #online-hand [data-online-play]:not([disabled]):visible, #online-priestess:not([hidden]) button:not([disabled]):visible').count(),0);
        }
        await connect(host,guest,guestId);
        await wait(host,seq=>window.ArcanumOnline.getInfo()?.view?.sequence===seq+1,v.sequence);
        states=await synchronized(pages,v.sequence+1);
        assert.equal(states[1].playerId,guestId);
        assert.equal(states[1].view.players.find(p=>p.id===guestId).hand.length,before.players.find(p=>p.id===guestId).hand.length-1);
        faultDone=true;report.checks.push('dropped action, paused UI, same-seat reload/rejoin, original action applied once');
      }else{
        await click(page,selector);
        await wait(host,seq=>window.ArcanumOnline.getInfo()?.view?.sequence===seq+1,v.sequence);
        states=await synchronized(pages,v.sequence+1);
        if(actor===guestId&&!faultDone){
          assert.ok(await guest.evaluate(()=>window.__qaFault.delayed)>0);
          delayChecked=true;
        }
      }
      report.actions++;
    }
    assert.equal(states[0].view.phase,'roundOver');assert.ok(faultDone&&delayChecked);
    assert.ok(states[0].history.some(e=>e.type==='RoundScored'));
    assert.ok(states[0].history.some(e=>e.type==='TrickResolved'));
    report.checks.push('full Standard round','public snapshot/history/HUD parity after every command','private hands and concealed Moon projection','150ms outgoing action delay');
    report.finalSequence=states[0].view.sequence;
    report.scores=states[0].view.players.map((p,i)=>({seat:i+1,won:p.won,score:p.score,bid:p.bid}));
    report.publicEventCount=states[0].history.length;
    for(let i=0;i<pages.length;i++)await pages[i].locator('#online-players').screenshot({path:path.join(OUT,'hud-seat-'+(i+1)+'.png'),animations:'disabled'});
    await click(host,'#online-reset');
    for(const p of pages.slice(1))await wait(p,()=>window.ArcanumOnline.getInfo()?.ended===true);
    report.checks.push('explicit host abort delivered to all guests');
    assert.deepEqual(errors,[]);
    report.status='PASS';
    console.log('Standard Chromium QA: '+seats+' seats, '+report.actions+' actions, full round + delayed/drop/rejoin + HUD parity');
  }finally{
    await fs.writeFile(path.join(OUT,'report.json'),JSON.stringify(report,null,2)+'\n');
    for(const c of contexts)await c.close();
    await browser.close();
  }
}
run().catch(e=>{console.error(e.message);process.exitCode=1;});
