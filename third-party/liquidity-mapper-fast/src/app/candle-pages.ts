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

type PendingPage = { controller: AbortController; result: Promise<Row[]>; readers: number };

// Each viewport owns its wait. Only the last cancellation can stop the shared fetch.
function joinPage(page: PendingPage, signal?: AbortSignal): Promise<Row[]> {
  page.readers++;
  if (!signal) return page.result;
  return new Promise((resolve, reject) => {
    const cancel = () => {
      reject(signal.reason);
      if (--page.readers === 0) page.controller.abort(signal.reason);
    };
    page.result.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, { once: true });
  });
}

export function chartPages(get:Fetcher, endpoint:string):Fetcher {
  if (!endpoint) return get;
  let limitedUntil = 0;
  async function readPage(params:URLSearchParams, signal:AbortSignal) {
    if (performance.now() >= limitedUntil) {
      try { return await get(futures + params, {signal}); }
      catch (error) {
        signal.throwIfAborted();
        const {status,body} = error as {status?:number;body?:string};
        if (/restricted location/i.test(body ?? '')) throw error;
        if (status === 429 || status === 418) {
          limitedUntil = performance.now() + (status === 418 ? 120000 : 60000);
        } else if (!status || status < 500) throw error;
      }
    }
    return get(endpoint+'?'+params,{signal});
  }
  const pending=new Map<string,PendingPage>();
  return async (url,init)=>{
    if (!url.startsWith(futures) || init?.method && init.method!=='GET') return get(url,init);
    const query=new URL(url).searchParams, symbol=query.get('symbol')??'', interval=query.get('interval')??'';
    const step=(minutes.get(interval)??0)*60000, count=Number(query.get('limit'));
    if (!['BTCUSDT','ETHUSDT'].includes(symbol) || !step || !Number.isInteger(count) || count<=0 || count>1500) return get(url,init);
    const end=Math.floor(Number(query.get('endTime'))/step)*step;
    // At unsafe magnitudes adding one interval may leave the cursor unchanged.
    if (!Number.isSafeInteger(end) || end<Date.now()-week) return get(url,init);
    const signal=init?.signal;
    signal?.throwIfAborted();
    const start=end-(count-1)*step, series=[endpoint,symbol,interval].join('|');
    const rows=new Map((await cached(series,start,end).catch(()=>[])).map(row=>[row[0],row]));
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
      let page=pending.get(address);
      if(!page || page.controller.signal.aborted){
        const controller=new AbortController();
        const result=readPage(params,controller.signal).then(data=>{
          controller.signal.throwIfAborted();
          if(!Array.isArray(data)||!data.length||data.some(row=>!Array.isArray(row)||row.length!==12||!Number.isSafeInteger(row[0])||row[0]<first||row[0]>last||row[0]%step))throw Error('Invalid chart response');
          void save(series,step,data as Row[]).catch(()=>{});
          return data as Row[];
        }).finally(()=>{
          if (pending.get(address)?.controller === controller) pending.delete(address);
        });
        page={controller,result,readers:0};
        pending.set(address,page);
      }
      for(const row of await joinPage(page,signal))rows.set(row[0],row);
      signal?.throwIfAborted();
    }
    return [...rows.values()].sort((a,b)=>a[0]-b[0]);
  };
}
