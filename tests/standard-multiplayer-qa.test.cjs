const {test}=require('node:test');
const assert=require('node:assert/strict');
require('../js/cards.js');require('../js/rules.js');
const cards=global.ArcanumCards,rules=global.ArcanumRules;
const {createGame,snapshotFor}=require('../js/core/game-state.js');
const {apply,publicEvents}=require('../js/core/game-reducer.js');
const {TYPES}=require('../js/core/game-commands.js');
const ids=n=>Array.from({length:n},(_,i)=>'seat-'+i);
const env={cards,rules};
function execute(s,c){
  const before=structuredClone(s);
  const result=apply(s,{...c,sequence:s.sequence+1},env);
  assert.deepEqual(s,before,'reducer does not mutate prior state');
  assert.equal(result.state.sequence,s.sequence+1);
  result.events.forEach((e,i)=>{assert.equal(e.sequence,result.state.sequence);assert.equal(e.eventIndex,i);});
  return result;
}
function privacy(s,events){
  const projections=s.players.map(p=>snapshotFor(s,p.id));
  const common=v=>({...v,players:v.players.map(({hand,...p})=>p)});
  for(let i=0;i<projections.length;i++){
    const v=projections[i];
    assert.deepEqual(common(v),common(projections[0]));
    assert.deepEqual(v.players[i].hand,s.players[i].hand);
    assert.equal(v.players.filter(p=>Object.hasOwn(p,'hand')).length,1);
    assert.ok(!('seed'in v)&&!('rngState'in v));
    assert.ok(v.currentTrick.every(c=>!c.hidden||!('uid'in c)));
  }
  for(const e of publicEvents(events))if(e.type==='CardPlayed'&&e.hidden)assert.ok(!('uid'in e));
}
function fixture(uids,oracle=null){
  let s=execute(createGame({...env,mode:'standard',playerIds:ids(uids.length),seed:123}),{type:TYPES.START_ROUND}).state;
  s.phase='playing';s.oracleUid=oracle;s.activePlayerIdx=0;
  s.players.forEach((p,i)=>{p.hand=[uids[i]];p.bid=1;});
  let all=[];
  for(const uid of uids){
    const r=execute(s,{type:TYPES.PLAY_CARD,actorId:s.players[s.activePlayerIdx].id,cardUid:uid});
    s=r.state;all.push(...publicEvents(r.events));privacy(s,r.events);
  }
  return {state:s,events:all,trick:all.find(e=>e.type==='TrickResolved')};
}
test('Standard QA: Hierophant + Lovers keeps trick allocation and cancels Strength',()=>{
  const {state,trick}=fixture(['major-20','major-5','major-11'],'major-6');
  assert.equal(trick.cancelled,true);assert.equal(trick.winnerIdx,0);assert.equal(trick.loversPartner,1);
  assert.deepEqual(state.players.map(p=>p.won),[1,1,0]);assert.equal(state.trumpBan,null);
});
test('Standard QA: Strength, Tower and Death have distinct reducer effects',()=>{
  const strength=fixture(['major-11','major-20']);
  assert.equal(strength.trick.winnerIdx,0);assert.equal(strength.state.trumpBan,0);
  const tower=fixture(['major-16','major-20']);
  assert.equal(tower.trick.destroyed,true);assert.deepEqual(tower.state.players.map(p=>p.won),[0,0]);
  const death=fixture(['major-13','major-20']);
  assert.equal(death.trick.deathHalf,true);assert.deepEqual(death.state.players.map(p=>p.won),[0,0.5]);
});
test('Standard QA: Moon never appears before reveal; court karma belongs to each Lovers partner',()=>{
  const moon=fixture(['major-18','major-20']);
  const hidden=moon.events.find(e=>e.type==='CardPlayed'&&e.hidden);
  assert.ok(hidden&&!('uid'in hidden));assert.ok(moon.trick.moonRevealed);
  assert.ok(moon.trick.cards.some(c=>c.uid==='major-18'));
  const court=fixture(['minor-Stäbe-14','minor-Kelche-13'],'major-6');
  assert.deepEqual(court.state.players.map(p=>p.courtKarma),[4,3]);
  assert.equal(court.trick.courtKarma,4);assert.equal(court.trick.partnerCourtKarma,3);
});
for(const n of [2,3,6])for(const seed of [1,17,42,123,777,1729,65535,0xffffffff]){
  test('Standard QA full match: '+n+' seats, seed '+seed,()=>{
    let s=createGame({...env,mode:'standard',playerIds:ids(n),seed});
    let commands=0,rounds=0,tricks=0,played=0,dealt=0;
    while(s.phase!=='gameOver'&&commands<1000){
      const old=s;let cmd;
      if(s.sequence===0||s.phase==='roundOver'){
        if(s.sequence)assert.equal(s.players.reduce((sum,p)=>sum+p.hand.length,0),0);
        cmd={type:s.sequence===0?TYPES.START_ROUND:TYPES.NEXT_ROUND};
      }else if(s.phase==='bidding'){
        cmd={type:TYPES.SUBMIT_BID,actorId:s.players[s.activePlayerIdx].id,bid:(seed+s.activePlayerIdx+s.round)%3};
      }else if(s.phase==='priestess'){
        const p=s.players[s.pendingPriestess.playerIdx];
        cmd={type:TYPES.CHOOSE_PRIESTESS,actorId:p.id,delta:p.bid===0?1:-1};
      }else{
        const i=s.activePlayerIdx,p=s.players[i];
        const legal=rules.legalCardIndices(p.hand.map(uid=>cards.DECK_BY_UID[uid]),{
          mode:s.mode,leadSuit:s.leadSuit,freeLead:s.oracleUid==='major-4',
          trumpBan:s.trumpBan===i,mustPlayHighest:s.forcedPlayer===i});
        assert.ok(legal.length);
        cmd={type:TYPES.PLAY_CARD,actorId:p.id,cardUid:p.hand[legal[(seed+commands)%legal.length]]};
      }
      const result=execute(s,cmd);s=result.state;commands++;privacy(s,result.events);
      if(result.events.some(e=>e.type==='RoundStarted')){
        const uids=s.players.flatMap(p=>p.hand);assert.equal(new Set(uids).size,uids.length);
        dealt+=uids.length;rounds++;
      }
      if(cmd.type===TYPES.PLAY_CARD)played++;
      for(const event of result.events){
        if(event.type==='TrickResolved'){tricks++;assert.equal(event.cards.length,n);assert.equal(new Set(event.cards.map(c=>c.uid)).size,n);}
        if(event.type==='RoundScored'){
          assert.equal(s.players.every(p=>p.hand.length===0),true);
          assert.equal(event.summary.length,n);
          for(const row of event.summary){
            const p=s.players.find(p=>p.id===row.playerId);
            assert.equal(row.score,p.score);
            assert.equal(row.points,rules.scoreRound({mode:'standard',bid:p.bid,won:p.won,oracleUid:s.oracleUid,courtKarma:p.courtKarma}).points);
            assert.ok(Number.isFinite(row.score));
          }
        }
      }
      assert.equal(s.sequence,old.sequence+1);
    }
    assert.equal(s.phase,'gameOver');assert.equal(rounds,rules.maxRounds('standard'));
    assert.equal(played,dealt);assert.equal(tricks*n,played);
    assert.equal(s.sequence,commands);
  });
}
