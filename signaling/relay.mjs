// Ephemeral signaling only. Shared by the Worker and local integration tests.
const HEX=/^[a-f0-9]{64}$/;
const ID=/^[a-f0-9-]{36}$/;
const LIMIT=65536;
export async function roomHash(secret) {
  const b=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));
  return Array.from(new Uint8Array(b),v=>v.toString(16).padStart(2,'0')).join('');
}
function send(ws,msg){try{ws.send(JSON.stringify(msg));return true;}catch{return false;}}
function reject(ws,code){send(ws,{type:'error',code});try{ws.close(1008,code);}catch{}}
function signal(value,kind){
  if(typeof value!=='string'||value.length>60000)return false;
  try{
    const x=JSON.parse(value);
    return x.v===1&&x.kind===kind&&/^[a-f0-9]{24}$/.test(x.roomId)&&
      /^[a-f0-9]{16}$/.test(x.slotId)&&x.description?.type===kind&&
      typeof x.description.sdp==='string'&&x.description.sdp.length>0&&x.description.sdp.length<=50000&&
      !x.rejoin;
  }catch{return false;}
}
export class Relay {
  constructor(room,sockets){this.room=room;this.sockets=sockets;}
  records(){return this.sockets().map(ws=>[ws,ws.deserializeAttachment()]).filter(([ws,a])=>a&&ws.readyState===1);}
  host(){return this.records().find(([,a])=>a.role==='host');}
  async receive(ws,raw){
    const a=ws.deserializeAttachment();
    if(!a||typeof raw!=='string'||raw.length>LIMIT)return reject(ws,'INVALID_MESSAGE');
    let m;try{m=JSON.parse(raw);}catch{return reject(ws,'INVALID_MESSAGE');}
    if(!m||typeof m!=='object'||Array.isArray(m))return reject(ws,'INVALID_MESSAGE');
    if(a.role==='pending'){
      if(m.type==='host'&&typeof m.secret==='string'&&HEX.test(m.secret)&&
        Number.isInteger(m.seats)&&m.seats>=2&&m.seats<=6){
        const hash=await roomHash(m.secret);
        if(hash!==this.room||this.host()||ws.deserializeAttachment()?.role!=='pending')
          return reject(ws,'ROOM_UNAVAILABLE');
        ws.serializeAttachment({role:'host',seats:m.seats});
        return send(ws,{type:'ready'});
      }
      const host=this.host();
      if(m.type!=='join'||!host)return reject(ws,'ROOM_UNAVAILABLE');
      const guests=this.records().filter(([,r])=>r.role==='guest');
      if(guests.length>=host[1].seats-1)return reject(ws,'ROOM_FULL');
      const id=crypto.randomUUID();
      ws.serializeAttachment({role:'guest',id,stage:'waiting'});
      send(ws,{type:'ready'});if(!send(host[0],{type:'join',id}))reject(ws,'ROOM_UNAVAILABLE');
      return;
    }
    if(a.role==='host'){
      if(!ID.test(m.id||''))return reject(ws,'INVALID_MESSAGE');
      const guest=this.records().find(([,r])=>r.role==='guest'&&r.id===m.id);
      if(!guest)return; // A guest may have closed while ICE gathering.
      const [target,g]=guest;
      if(m.type==='reject')return reject(target,'ROOM_UNAVAILABLE');
      if(m.type!=='offer'||g.stage!=='waiting'||!signal(m.code,'offer'))return reject(ws,'INVALID_MESSAGE');
      target.serializeAttachment({...g,stage:'offered'});
      if(!send(target,{type:'offer',code:m.code}))reject(target,'ROOM_UNAVAILABLE');
      return;
    }
    if(a.role==='guest'&&a.stage==='offered'&&m.type==='answer'&&signal(m.code,'answer')){
      const host=this.host();if(!host)return reject(ws,'ROOM_UNAVAILABLE');
      ws.serializeAttachment({...a,stage:'answered'});
      if(!send(host[0],{type:'answer',id:a.id,code:m.code}))reject(ws,'ROOM_UNAVAILABLE');
      return;
    }
    reject(ws,'INVALID_MESSAGE');
  }
  drop(ws){
    const a=ws.deserializeAttachment();
    if(a?.role==='host'){
      for(const [other] of this.records())if(other!==ws)reject(other,'ROOM_CLOSED');
    }else if(a?.role==='guest'){
      const h=this.host();if(h)send(h[0],{type:'left',id:a.id});
    }
  }
}
