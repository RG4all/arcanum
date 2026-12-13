/* Optional signaling adapter. No game state, credentials or runtime caching. */
(function(root,factory){
  const api=factory(root);
  if(typeof module==='object'&&module.exports)module.exports=api;
  root.ArcanumRoomLink=api;
})(globalThis,function(root){
  'use strict';
  const ROOM=/^[a-f0-9]{64}$/;
  function endpoint(value){
    const u=new URL(String(value).trim());
    if(!((u.protocol==='wss:')||(u.protocol==='ws:'&&['localhost','127.0.0.1','[::1]'].includes(u.hostname)))||
      u.username||u.password||u.search||u.hash||u.pathname!=='/')throw Error('Signaling-Adresse: wss://server (lokal ws://localhost)');
    return u.origin;
  }
  async function identity(){
    const b=new Uint8Array(32);root.crypto.getRandomValues(b);
    const secret=Array.from(b,v=>v.toString(16).padStart(2,'0')).join('');
    const digest=await root.crypto.subtle.digest('SHA-256',new TextEncoder().encode(secret));
    return {secret,room:Array.from(new Uint8Array(digest),v=>v.toString(16).padStart(2,'0')).join('')};
  }
  function link(page,server,room){
    if(!ROOM.test(room))throw Error('Ungültiger Raum');
    const u=new URL(page);u.search='';u.hash=new URLSearchParams({room,signal:endpoint(server)}).toString();return u.href;
  }
  function parse(value,page){
    const u=new URL(value,page),local=new URL(page);
    if(u.origin!==local.origin||u.pathname!==local.pathname)throw Error('Einladung gehört zu einer anderen ARCANUM-Adresse');
    const params=new URLSearchParams(u.hash.slice(1)),room=params.get('room');
    if(!ROOM.test(room||''))throw Error('Ungültiger Raumlink');
    return {room,server:endpoint(params.get('signal'))};
  }
  function connect({server,room,hello,onMessage,onClose,WebSocketCtor=root.WebSocket}){
    if(!ROOM.test(room))return Promise.reject(Error('Ungültiger Raum'));
    return new Promise((resolve,reject)=>{
      const ws=new WebSocketCtor(endpoint(server)+'/room/'+room);
      let ready=false,closed=false;
      const timer=setTimeout(()=>{if(!ready){ws.close();reject(Error('Signaling-Zeitlimit'));}},12000);
      const send=m=>{if(ws.readyState!==1)throw Error('Signaling nicht verbunden');ws.send(JSON.stringify(m));};
      const close=()=>{closed=true;clearTimeout(timer);ws.close();};
      ws.onopen=()=>{try{send(hello);}catch(e){reject(e);close();}};
      ws.onmessage=e=>{
        let m;try{m=JSON.parse(e.data);}catch{return;}
        if(!ready){
          if(m.type==='ready'){ready=true;clearTimeout(timer);resolve({send,close});}
          else if(m.type==='error'){reject(Error('Signaling: '+m.code));close();}
          return;
        }
        if(onMessage)onMessage(m);
      };
      ws.onerror=()=>{if(!ready){clearTimeout(timer);reject(Error('Signaling nicht erreichbar'));close();}};
      ws.onclose=()=>{clearTimeout(timer);if(!ready)reject(Error('Signaling nicht erreichbar oder Raum geschlossen'));else if(!closed&&onClose)onClose();};
    });
  }
  return Object.freeze({endpoint,identity,link,parse,connect});
});
