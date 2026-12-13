const {test}=require('node:test');
const assert=require('node:assert/strict');
const Link=require('../js/net/room-link.js');
function fake(sockets){
  const ws={a:{role:'pending'},messages:[],readyState:1,
    serializeAttachment(a){this.a=a;},deserializeAttachment(){return this.a;},
    send(data){this.messages.push(JSON.parse(data));},close(){this.readyState=3;}};
  sockets.push(ws);return ws;
}
const code=(kind,slot='a'.repeat(16))=>JSON.stringify({v:1,kind,roomId:'a'.repeat(24),slotId:slot,description:{type:kind,sdp:'v=0\r\n'}});
test('invitation uses URL fragment, preserves nested path and rejects unsafe endpoint',async()=>{
  const {secret,room}=await Link.identity();
  const url=Link.link('https://rg4all.github.io/arcanum/game.html?old=1','wss://signal.example',room);
  assert.equal(new URL(url).search,'');
  assert.ok(!url.includes(secret));
  assert.deepEqual(Link.parse(url,'https://rg4all.github.io/arcanum/game.html'),{server:'wss://signal.example',room});
  assert.throws(()=>Link.endpoint('ws://external.example'));
  assert.throws(()=>Link.endpoint('wss://user:pass@signal.example'));
  assert.throws(()=>Link.parse(url,'https://other.example/game.html'));
});
test('relay requires the host secret, limits capacity and routes only targeted SDP',async()=>{
  const {Relay,roomHash}=await import('../signaling/relay.mjs');
  const secret='a'.repeat(64),room=await roomHash(secret),sockets=[];
  const relay=new Relay(room,()=>sockets.filter(s=>s.readyState===1));
  const unknown=fake(sockets);await relay.receive(unknown,JSON.stringify({type:'join'}));
  assert.equal(unknown.messages.at(-1).code,'ROOM_UNAVAILABLE');
  const attacker=fake(sockets);await relay.receive(attacker,JSON.stringify({type:'host',secret:'b'.repeat(64),seats:3}));
  assert.equal(attacker.messages.at(-1).code,'ROOM_UNAVAILABLE');
  const host=fake(sockets);await relay.receive(host,JSON.stringify({type:'host',secret,seats:3}));
  assert.equal(host.messages.at(-1).type,'ready');
  const a=fake(sockets),b=fake(sockets);
  await relay.receive(a,'{"type":"join"}');const id1=host.messages.at(-1).id;
  await relay.receive(b,'{"type":"join"}');const id2=host.messages.at(-1).id;
  assert.notEqual(id1,id2);
  const extra=fake(sockets);await relay.receive(extra,'{"type":"join"}');assert.equal(extra.messages.at(-1).code,'ROOM_FULL');
  await relay.receive(host,JSON.stringify({type:'offer',id:id1,code:code('offer')}));
  assert.equal(a.messages.at(-1).type,'offer');assert.equal(b.messages.at(-1).type,'ready');
  await relay.receive(a,JSON.stringify({type:'answer',id:id2,code:code('answer')}));
  assert.equal(host.messages.at(-1).id,id1);assert.equal(host.messages.at(-1).type,'answer');
  await relay.receive(a,JSON.stringify({type:'answer',code:code('answer')}));
  assert.equal(a.messages.at(-1).code,'INVALID_MESSAGE');
  relay.drop(host);assert.equal(b.messages.at(-1).code,'ROOM_CLOSED');
});
test('six seats use five isolated invitation attempts; no game messages accepted',async()=>{
  const {Relay,roomHash}=await import('../signaling/relay.mjs');
  const secret='c'.repeat(64),sockets=[],relay=new Relay(await roomHash(secret),()=>sockets.filter(s=>s.readyState===1));
  const host=fake(sockets);await relay.receive(host,JSON.stringify({type:'host',secret,seats:6}));
  for(let i=0;i<5;i++){
    const guest=fake(sockets);await relay.receive(guest,'{"type":"join"}');
    const id=host.messages.at(-1).id;
    const slot=i.toString(16).repeat(16);
    await relay.receive(host,JSON.stringify({type:'offer',id,code:code('offer',slot)}));
    await relay.receive(guest,JSON.stringify({type:'answer',code:code('answer',slot)}));
    assert.equal(host.messages.at(-1).id,id);
    assert.equal(host.messages.at(-1).code,code('answer',slot));
  }
  const guest=fake(sockets);await relay.receive(guest,'{"type":"join"}');assert.equal(guest.messages.at(-1).code,'ROOM_FULL');
  await relay.receive(sockets[1],'{"type":"action","command":{"type":"PLAY_CARD"}}');
  assert.equal(sockets[1].messages.at(-1).code,'INVALID_MESSAGE');
});
