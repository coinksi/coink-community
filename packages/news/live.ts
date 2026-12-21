import {useEffect,useState} from 'react';
import {compareStories,sameEquationStory,type Story,type WireResult,type WireFeed,type WireSort} from './wire';

type Status={latest:boolean;equation:boolean};
type Frame={states?:Status;feed?:WireFeed;rows?:Story[];received?:number;update?:string;sources?:number;title?:string;snapshot?:boolean};
const readers=new Set<(frame:Frame)=>void>();
const disconnected={latest:false,equation:false};
let source:EventSource|undefined, states=disconnected, watch:number|undefined;
function broadcast(frame:Frame){
  if(frame.states)states=frame.states;
  for(const listener of readers)listener(frame);
}
function connect(){
  source?.close();clearTimeout(watch);broadcast({states:disconnected});
  if(!readers.size || document.hidden || !navigator.onLine)return;
  source=new EventSource('/api/news/live');
  const arm=()=>{clearTimeout(watch);watch=window.setTimeout(connect,55000)};
  arm();
  source.onmessage=event=>{
    try {const message=JSON.parse(event.data);arm();broadcast(message)} catch { /* reconnect if no valid heartbeat */ }
  };
  source.onerror=()=>broadcast({states:disconnected});
}
function subscribe(fn:(frame:Frame)=>void){
  readers.add(fn);
  if(readers.size===1){
    document.addEventListener('visibilitychange',connect);
    window.addEventListener('online',connect);window.addEventListener('offline',connect);connect();
  } else fn({states});
  return ()=>{
    readers.delete(fn);
    if(!readers.size){
      document.removeEventListener('visibilitychange',connect);
      window.removeEventListener('online',connect);window.removeEventListener('offline',connect);connect();
    }
  };
}
export function mergeLive(rows:Story[],packet:Frame,feed:WireFeed,sort:WireSort,now:number){
  const items=new Map(rows.map(s=>[s.key,s]));
  if(packet.update){
    const prev=items.get(packet.update);
    if(prev)items.set(prev.key,{...prev,sources:packet.sources??prev.sources,eventTitle:packet.title||prev.eventTitle});
  }
  for(const row of packet.rows??[]){
    const prev=items.get(row.key);
    if(prev && prev.time>row.time)continue;
    if(feed==='equation'){
      const match=[...items.values()].find(s=>sameEquationStory(s,row));
      if(match && row.key.startsWith('push-'))continue;
      if(match?.key.startsWith('push-'))items.delete(match.key);
    }
    items.set(row.key,{...row,sources:Math.max(prev?.sources??0,row.sources)});
  }
  return [...items.values()].filter(s=>feed!=='important'||((s.importance??0)>=2 && s.time>=now-86400000 && s.time<=now))
    .sort(compareStories(sort)).slice(0,256);
}
export function useLive(feed:WireFeed,active:boolean,rest:WireResult<Story[]>|undefined,sort:WireSort,retry:(fn:(n:number)=>number)=>void,enabled=true){
  const [value,set]=useState<WireResult<Story[]>>(),[live,status]=useState(false),[online,network]=useState(navigator.onLine);
  useEffect(()=>{
    const change=()=>network(navigator.onLine);
    change();window.addEventListener('online',change);window.addEventListener('offline',change);
    return ()=>{window.removeEventListener('online',change);window.removeEventListener('offline',change)};
  },[]);
  useEffect(()=>{
    set(undefined);status(false);
    if(!active||!enabled)return;
    let connected=false,seen=false;
    return subscribe(packet=>{
      if(packet.states){
        const on=packet.states[feed==='equation'?'equation':'latest'];
        if(on!==connected){if(seen)retry(n=>n+1);seen=true;connected=on;status(on)}
        return;
      }
      if(packet.feed!==feed && !(packet.update && feed!=='equation'))return;
      if(packet.snapshot && feed==='important' && sort==='time')return;
      set(old=>({checked:packet.received??Date.now(),stale:false,data:mergeLive(old?.data??[],packet,feed,sort,Date.now())}));
    });
  },[feed,active,sort,enabled,retry]);
  useEffect(()=>{
    if(!active||!rest)return;
    set(old=>({...rest,checked:Math.max(old?.checked??0,rest.checked),data:mergeLive(old?.data??[],{rows:rest.data},feed,sort,Date.now())}));
  },[rest,active,feed,sort,enabled]);
  useEffect(()=>{
    if(!active||live||!online)return;
    const timer=setInterval(()=>{if(!document.hidden)retry(n=>n+1)},30000);
    return ()=>clearInterval(timer);
  },[active,live,online,retry]);
  return {value:value??rest,state:!online?'offline':live?'live':'poll'};
}
