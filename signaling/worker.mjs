import {Relay} from './relay.mjs';
const ROOM=/^\/room\/([a-f0-9]{64})$/;
function allowed(request,env){
  const origin=request.headers.get('Origin');
  return !!origin&&String(env.ALLOWED_ORIGINS||'').split(',').map(s=>s.trim()).includes(origin);
}
export default {
  async fetch(request,env){
    const url=new URL(request.url),match=ROOM.exec(url.pathname);
    if(request.method!=='GET'||url.search||!match||!allowed(request,env)||
      request.headers.get('Upgrade')?.toLowerCase()!=='websocket')
      return new Response('Not found',{status:404});
    return env.ROOMS.get(env.ROOMS.idFromName(match[1])).fetch(request);
  }
};
export class SignalRoom {
  constructor(ctx,env){this.ctx=ctx;this.env=env;}
  async fetch(request){
    const match=ROOM.exec(new URL(request.url).pathname);
    if(!match||!allowed(request,this.env)||this.ctx.getWebSockets().length>=8)
      return new Response('Unavailable',{status:429});
    const pair=new WebSocketPair(),client=pair[0],server=pair[1];
    this.ctx.acceptWebSocket(server,[match[1]]);
    server.serializeAttachment({role:'pending'});
    // Bound lifetime even if a tab never closes; no SDP or tokens in storage.
    if(await this.ctx.storage.getAlarm()===null)await this.ctx.storage.setAlarm(Date.now()+2*60*60*1000);
    return new Response(null,{status:101,webSocket:client});
  }
  relay(ws){return new Relay(this.ctx.getTags(ws)[0],()=>this.ctx.getWebSockets());}
  async webSocketMessage(ws,message){await this.relay(ws).receive(ws,message);}
  webSocketClose(ws){this.relay(ws).drop(ws);}
  webSocketError(ws){this.relay(ws).drop(ws);try{ws.close(1011,'SIGNAL_ERROR');}catch{}}
  async alarm(){for(const ws of this.ctx.getWebSockets())try{ws.close(1000,'ROOM_EXPIRED');}catch{}}
}
