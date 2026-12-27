export type DisplayGrant={uid:string;origin:string;ticket:string;ticketExpires:number};
export type Slice={kind:string;from:number;to:number;ids?:string[];min?:number;price?:[number,number]};
type Stored={key:string;version:string;expires:number;json:string};
type Pending<T>={slice:Slice;resolve:(rows:T[])=>void;reject:(reason:unknown)=>void};
let database:Promise<IDBDatabase|undefined>|undefined;
function openCache(){
  return database??=new Promise<IDBDatabase|undefined>(resolve=>{
    if(typeof indexedDB==='undefined')return resolve(undefined);
    const open=indexedDB.open('coink-chart-history',1);
    open.onupgradeneeded=()=>open.result.createObjectStore('pages',{keyPath:'key'});
    open.onerror=open.onblocked=()=>resolve(undefined);
    open.onsuccess=()=>{
      open.result.onversionchange=()=>{open.result.close();database=undefined;};
      resolve(open.result);
    };
  }).catch(()=>undefined);
}

// Only cache versioned display data. A new document must validate every version
// against the authorized server before using any local rows.
async function verified(row:Stored|undefined){
  if(!row || row.expires<=Date.now() || typeof row.json!=='string')return;
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(row.json));
  const version=btoa(String.fromCharCode(...new Uint8Array(hash))).replaceAll('+','-').replaceAll('/','_').replace(/=+$/,'');
  return row.version===version?row:undefined;
}
async function lookup(keys:string[]){
  const db=await openCache();
  if(!db)return [];
  const store=db.transaction('pages').objectStore('pages');
  return Promise.all(keys.map(key=>new Promise<Stored|undefined>(resolve=>{
    const read=store.get(key);
    read.onerror=()=>resolve(undefined);
    read.onsuccess=()=>resolve(verified(read.result).catch(()=>undefined));
  })));
}
async function save(entries:Stored[]){
  const db=await openCache();
  if(!db || !entries.length)return;
  const store=db.transaction('pages','readwrite').objectStore('pages');
  for(const row of entries)store.put(row);
  const scan=store.getAllKeys();
  scan.onsuccess=()=>{
    // Keys start with the minute timestamp. Evict oldest first without reading payloads.
    const keys=scan.result;
    let summaries=0,others=0;
    for(let i=keys.length-1;i>=0;i--){
      const key=String(keys[i]);
      const excess=key.includes('"kind":"sizes"') ? ++summaries>97 : ++others>96;
      if(excess || Number(key.split(':',1)[0])<=Date.now())store.delete(keys[i]!);
    }
  };
}
// Stop waiting when the viewport changes, even if a shared renewal or a transport
// is still pending. The next viewport may need that same renewal.
export function waitForViewport<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise((resolve, reject) => {
    const cancel = () => reject(signal.reason);
    work.then(resolve, reject).finally(() => signal.removeEventListener('abort', cancel));
    if (signal.aborted) cancel();
    else signal.addEventListener('abort', cancel, {once:true});
  });
}

export class HistoryBatch<T>{
  private queue:Pending<T>[]=[];
  private timer?: ReturnType<typeof setTimeout>;
  constructor(private coin:string,private url:string,private ticket:(expired?:DisplayGrant)=>Promise<DisplayGrant>,private signal:AbortSignal){
    signal.addEventListener('abort', () => {
      clearTimeout(this.timer);
      for (const item of this.queue) item.reject(signal.reason);
      this.queue.length = 0;
    }, {once:true});
  }
  read(slice:Slice){
    return new Promise<T[]>((resolve,reject)=>{
      this.signal.throwIfAborted();
      if(!this.queue.length)this.timer=setTimeout(()=>this.flush(),12);
      this.queue.push({slice,resolve,reject});
    });
  }
  private flush(){
    this.timer=undefined;
    while(this.queue.length){
      const group=this.queue.splice(0,24);
      void waitForViewport(this.send(group,true),this.signal).catch(reason=>group.forEach(item=>item.reject(reason)));
    }
  }
  private async send(group:Pending<T>[],renew:boolean,expired?:DisplayGrant):Promise<void>{
    this.signal.throwIfAborted();
    const grant=await this.ticket(expired);
    this.signal.throwIfAborted();
    if(expired && expired.uid!==grant.uid)throw Error('Account changed');
    if(expired && expired.ticket===grant.ticket)throw Error('Display authorization unavailable');
    const keys=group.map(({slice})=>{
      const days=['depth','footprint','flow','sizes'].includes(slice.kind)?1:7;
      return (slice.from+days*86400000)+':'+JSON.stringify([grant.uid,this.coin,slice]);
    });
    let cacheTimer: ReturnType<typeof setTimeout>;
    const timeout=new Promise<[]>(resolve=>{cacheTimer=setTimeout(()=>resolve([]),150);});
    const local=await Promise.race([lookup(keys).catch(()=>[]),timeout]).finally(()=>clearTimeout(cacheTimer));
    this.signal.throwIfAborted();
    const pages=group.map(({slice},i)=>({...slice,version:local[i]?.version}));
    const response=await fetch(this.url,{method:'POST',credentials:'omit',redirect:'error',
      signal:AbortSignal.any([this.signal,AbortSignal.timeout(10000)]),
      headers:{Authorization:'Bearer '+grant.ticket,'Content-Type':'application/json'},body:JSON.stringify({coin:this.coin,pages})});
    this.signal.throwIfAborted();
    if(response.status===401 && renew)return this.send(group,false,grant);
    if(response.status===413 && group.length>1){
      const mid=Math.ceil(group.length/2);
      await this.send(group.slice(0,mid),renew);
      return this.send(group.slice(mid),renew);
    }
    if(!response.ok)throw Object.assign(Error('History unavailable'),{status:response.status});
    const values=await response.json();
    this.signal.throwIfAborted();
    if(!Array.isArray(values)||values.length!==pages.length || grant.ticketExpires<=Date.now())throw Error('Invalid history response');
    // Validate the whole response before publishing any page to the viewport cache.
    const writes:Stored[]=[];
    const results=values.map((value,i)=>{
      const version=value?.version, rows=value?.rows;
      const cached=local[i];
      const data=rows===null && cached && cached.version===version ? JSON.parse(cached.json):rows;
      if(!Array.isArray(data)||typeof version!=='string')throw Error('Invalid history page');
      if(rows!==null){
        const json=JSON.stringify(rows),key=keys[i]!;
        if(json.length<=512*1024)writes.push({key,version,json,expires:Number(key.split(':',1)[0])});
      }
      return data;
    });
    results.forEach((data,i)=>group[i]!.resolve(data));
    void save(writes).catch(()=>{});
  }
}
