import {newsList, type WireService} from './service.ts';
import {temporaryStoryKey, type Story} from './wire.ts';

// Only Equation's main feed is available by socket. Join official IDs and fetch
// the remaining channels at the server once, independent of browser count.
export async function equationStream(signal:AbortSignal,wire:WireService,connected:()=>void,send:(rows:Story[])=>void){
  const edge='WebSocketPair' in globalThis;
  let ws:WebSocket & {accept?:()=>void};
  if(edge){
    const res=await fetch('https://api.eqn.news/public/ws',{headers:{Upgrade:'websocket'},redirect:'manual',signal});
    ws=(res as Response & {webSocket:WebSocket}).webSocket;
    if(!ws)throw Error('No upgrade');
  } else ws=new WebSocket('wss://api.eqn.news/public/ws');
  await new Promise<void>(resolve=>{
    let seen=Date.now(),stopped=false;
    const finish=()=>{
      if(stopped)return;
      stopped=true;clearInterval(pulse);clearInterval(sync);signal.removeEventListener('abort',finish);
      try{ws.close()}catch{} resolve();
    };
    const update=async()=>{
      try {const rows=await wire.equationChanges();if(!stopped&&rows.length)send(rows)}catch{ /* Retry the secondary channels independently. */ }
    };
    const sync=setInterval(update,30000);
    const pulse=setInterval(()=>{
      if(Date.now()-seen>70000)return finish();
      try{ws.send('ping')}catch{finish()}
    },30000);
    const ready=()=>{if(!stopped){connected();void update()}};
    signal.addEventListener('abort',finish,{once:true});
    ws.addEventListener('close',finish);ws.addEventListener('error',finish);
    ws.addEventListener('message',e=>{
      if(stopped || typeof e.data!=='string'||e.data.length>1500000)return;
      seen=Date.now();if(e.data==='pong')return;
      try{
        const m=JSON.parse(e.data);
        if(!m.news_title || !Number.isFinite(+m.timestamp))return;
        const rows=newsList({items:[{no:+m.no||+m.timestamp,time:new Date(+m.timestamp*1000).toISOString(),
          source:m.source_name,en:m.news_title,coins:m.coins_included,source_url:m.url}]},'equation',seen);
        if(!m.no)for(const s of rows)s.key=temporaryStoryKey(s);
        send(rows);
      }catch{ /* Incomplete frame: REST reconciliation supplies the canonical item. */ }
    });
    if(signal.aborted)return finish();
    if(edge){ws.accept!();ready()}else ws.addEventListener('open',ready);
  });
}

export async function readEvents(response:Response,signal:AbortSignal,onFrame:(name:string,id:string,data:any)=>void){
  if(!response.ok||!response.body||!response.headers.get('content-type')?.includes('text/event-stream'))throw Error('Stream unavailable');
  const stream=response.body.getReader(), decoder=new TextDecoder();
  let buffer='';
  const stop=()=>{void stream.cancel().catch(()=>{})};
  signal.addEventListener('abort',stop,{once:true});
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    while(!signal.aborted){
      timer=setTimeout(stop,90000);
      const part=await stream.read();clearTimeout(timer);
      if(part.done||signal.aborted)return;
      buffer+=decoder.decode(part.value,{stream:true});
      if(buffer.length>1500000)throw Error('Oversize frame');
      const blocks=buffer.split(/\r?\n\r?\n/);buffer=blocks.pop()!;
      for(const block of blocks){
        const data=block.split(/\r?\n/).filter(s=>s.startsWith('data:')).map(s=>s.slice(5)).join('\n');
        if(!data)continue;
        const value=JSON.parse(data);
        onFrame(block.match(/^event:\s*(\S+)/m)?.[1]||value.type,block.match(/^id:\s*(\d+)/m)?.[1]||'',value);
      }
    }
  }finally{clearTimeout(timer);signal.removeEventListener('abort',stop);stop()}
}
