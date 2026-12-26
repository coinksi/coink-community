import type { Fetcher } from '../shared/history.ts';
import { resolveConfiguredUrl } from './env-url.ts';

export const mirror = resolveConfiguredUrl(import.meta.env?.VITE_CHART_KLINES_URL, '');
const week = 7 * 86400000;
const futures = 'https://fapi.binance.com/fapi/v1/klines?';
const minutes = new Map(Object.entries({'1m':1,'3m':3,'5m':5,'15m':15,'30m':30,'1h':60,'2h':120,'4h':240,'6h':360,'8h':480,'12h':720,'1d':1440}));
type Row = [number,...unknown[]];
let database: Promise<IDBDatabase | null> | undefined;
function open() {
  return database ??= new Promise<IDBDatabase | null>(resolve => {
    if (typeof indexedDB === 'undefined') return resolve(null);
    const request = indexedDB.open('chart-closed-bars-v1',1);
    request.onupgradeneeded = () => request.result.createObjectStore('bars').createIndex('time','time');
    request.onsuccess = () => resolve(request.result);
    request.onerror = request.onblocked = () => resolve(null);
  }).catch(() => null);
}
async function cached(series:string, start:number, end:number): Promise<Row[]> {
  const db = await open();
  if (!db) return [];
  return new Promise((resolve,reject) => {
    const query = db.transaction('bars').objectStore('bars').getAll(IDBKeyRange.bound([series,start],[series,end]));
    query.onsuccess = () => resolve(query.result.map(item=>item.row));
    query.onerror = () => reject(query.error);
  });
}
let pruned = 0;
async function save(series:string, step:number, rows:Row[]) {
  const db = await open();
  if (!db) return;
  const store = db.transaction('bars','readwrite').objectStore('bars'), now=Date.now();
  for (const row of rows) if (row[0]+step+3000<=now && row[0]>=now-week) store.put({time:row[0],row},[series,row[0]]);
  if (now-pruned>3600000) {
    pruned=now;
    const old=store.index('time').openCursor(IDBKeyRange.upperBound(now-week));
    old.onsuccess=()=>{const item=old.result; if(item){item.delete();item.continue();}};
  }
}

export function chartPages(get:Fetcher, endpoint:string):Fetcher {
  if (!endpoint) return get;
  const pending=new Map<string,Promise<Row[]>>();
  return async (url,init)=>{
    if (!url.startsWith(futures) || init?.method && init.method!=='GET') return get(url,init);
    const query=new URL(url).searchParams, symbol=query.get('symbol')??'', interval=query.get('interval')??'';
    const step=(minutes.get(interval)??0)*60000, count=Number(query.get('limit'));
    const end=Math.floor(Number(query.get('endTime'))/step)*step;
    if (!['BTCUSDT','ETHUSDT'].includes(symbol) || !step || !Number.isInteger(count) || count<=0 || count>1500 || end<Date.now()-week) return get(url,init);
    const start=end-(count-1)*step, series=[endpoint,symbol,interval].join('|');
    const rows=new Map((await cached(series,start,end).catch(()=>[])).map(row=>[row[0],row]));
    const signal=init?.signal;
    signal?.throwIfAborted();
    let cursor=start, requests=0;
    while(cursor<=end){
      if(rows.has(cursor)){cursor+=step;continue;}
      const first=cursor;
      while(cursor<=end&&!rows.has(cursor))cursor+=step;
      // A fragmented local cache must never turn into a request per candle.
      if(++requests>=3)cursor=end+step;
      const last=cursor-step;
      const params=new URLSearchParams({symbol,interval,endTime:String(last),limit:String((last-first)/step+1)});
      const address=endpoint+'?'+params;
      let task=pending.get(address);
      if(!task){
        task=get(address,signal?{signal}:undefined).then(data=>{
          if(!Array.isArray(data)||!data.length||data.some(row=>!Array.isArray(row)||row.length!==12||!Number.isSafeInteger(row[0])||row[0]<first||row[0]>last||row[0]%step))throw Error('Invalid chart response');
          void save(series,step,data as Row[]).catch(()=>{});
          return data as Row[];
        }).finally(()=>pending.delete(address));
        pending.set(address,task);
      }
      try { for(const row of await task)rows.set(row[0],row); }
      catch(error){
        if(signal?.aborted || [401,403,451].includes((error as {status?:number}).status??0))throw error;
        return get(url,init);
      }
    }
    signal?.throwIfAborted();
    return [...rows.values()].sort((a,b)=>a[0]-b[0]);
  };
}
