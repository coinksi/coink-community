import {directGet,feedTarget,readBars} from '../../src/feeds/mapper';
import type {FeedTarget, WorkerUpdate, Pulse} from '../../src/feeds/types';
import { merge, sample, type Recording } from './interval-study';

export const marketId = (t:FeedTarget) => `${t.source}${t.type==='spot'?'spot':''}:${t.exchangeSymbol}`;
export const recordId = (t:FeedTarget) => `${marketId(t)}|${t.interval}`;
export type Archive = Recording & {target:FeedTarget};
function open(){
  return new Promise<IDBDatabase>((resolve,reject)=>{
    const r=indexedDB.open('coink-local-chart-history',1);
    r.onupgradeneeded=()=>r.result.createObjectStore('recordings');
    r.onerror=()=>reject(r.error);
    r.onsuccess=()=>resolve(r.result);
  });
}
// Cross-tab updates merge inside a single transaction, scoped by account and exact market.
async function transact<T>(write:boolean,run:(store:IDBObjectStore,done:(result:T)=>void)=>void):Promise<T>{
  const db=await open();
  try{return await new Promise<T>((resolve,reject)=>{
    const tx=db.transaction('recordings',write?'readwrite':'readonly');
    let value:T;
    tx.oncomplete=()=>resolve(value);tx.onabort=()=>reject(tx.error);
    run(tx.objectStore('recordings'),result=>{value=result});
  })}finally{db.close()}
}
export function recordings(scope:string){
  return transact<Archive[]>(false,(store,done)=>{
    const get=store.getAll(IDBKeyRange.bound([scope,''],[scope,'\uffff']));
    get.onsuccess=()=>done(get.result);
  });
}
export function forget(scope:string,key:string){
  return transact<void>(true,(store,done)=>{store.delete([scope,key]);done()});
}
export function capture(scope:string,t:FeedTarget,report:(state:'initial'|'partial'|'live'|'offline'|'storage',value?:Archive)=>void){
  const target=feedTarget(t.symbol,t.interval,t.source,t.type);
  const controller=new AbortController(),signal=controller.signal;
  let latest:Pulse|undefined,received=0,timer:number|undefined,worker:Worker|undefined;
  report('initial');
  try{
    worker=new Worker(new URL('../../src/feeds/market.worker.ts',import.meta.url),{type:'module'});
    worker.onmessage=(e:MessageEvent<WorkerUpdate>)=>{
      if(e.data.kind==='pulse'){latest=e.data.pulse;received=Date.now()}
    };
    worker.postMessage({target,secondary:false});
  }catch{worker?.terminate()}
  async function collect(){
    if(signal.aborted)return;
    const rows=await readBars(target,directGet(signal,8500),120).then(({candles})=>candles.map(c=>[c.time*1000,c.open,c.high,c.low,c.close,c.volume])).catch(()=>[]);
    if(signal.aborted)return;
    const now=Date.now(),point=now-received<5000?sample(latest,now):undefined;
    if(!point&&!rows.length)report('offline');
    else try{
      const next=await transact<Archive>(true,(store,done)=>{
        const key=[scope,recordId(target)],request=store.get(key);
        request.onsuccess=()=>{
          if(signal.aborted){store.transaction.abort();return}
          const result={...merge(request.result,marketId(target),target.interval,rows,point,now),target};
          store.put(result,key);done(result);
        };
      });
      if(!signal.aborted)report(point&&rows.length?'live':'partial',next);
    }catch{if(!signal.aborted)report('storage')}
    if(!signal.aborted)timer=window.setTimeout(()=>void collect(),60000);
  }
  void collect();
  return ()=>{controller.abort();clearTimeout(timer);worker?.terminate()};
}
