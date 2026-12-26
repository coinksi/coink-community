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
export class HistoryBatch<T>{
  private queue:Pending<T>[]=[];
  constructor(private coin:string,private url:string,private ticket:(expired?:DisplayGrant)=>Promise<DisplayGrant>,private signal:AbortSignal){}
  read(slice:Slice){
    return new Promise<T[]>((resolve,reject)=>{
      if(!this.queue.length)setTimeout(()=>this.flush(),12);
      this.queue.push({slice,resolve,reject});
    });
  }
  private flush(){
    while(this.queue.length){
      const group=this.queue.splice(0,24);
      void this.send(group,true).catch(reason=>group.forEach(item=>item.reject(reason)));
    }
  }
  private async send(group:Pending<T>[],renew:boolean,expired?:DisplayGrant):Promise<void>{
    this.signal.throwIfAborted();
    const grant=await this.ticket(expired);
    if(expired && expired.uid!==grant.uid)throw Error('Account changed');
    if(expired && expired.ticket===grant.ticket)throw Error('Display authorization unavailable');
    const keys=group.map(({slice})=>{
      const days=['depth','footprint','flow','sizes'].includes(slice.kind)?1:7;
      return (slice.from+days*86400000)+':'+JSON.stringify([grant.uid,this.coin,slice]);
    });
    const local=await Promise.race([lookup(keys).catch(()=>[]),new Promise<[]>(resolve=>setTimeout(()=>resolve([]),150))]);
    const pages=group.map(({slice},i)=>({...slice,version:local[i]?.version}));
    const response=await fetch(this.url,{method:'POST',credentials:'omit',redirect:'error',
      signal:AbortSignal.any([this.signal,AbortSignal.timeout(10000)]),
      headers:{Authorization:'Bearer '+grant.ticket,'Content-Type':'application/json'},body:JSON.stringify({coin:this.coin,pages})});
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
    const writes:Stored[]=[];
    for(const [i,{version,rows}] of values.entries()){
      const cached=local[i];
      const data=rows===null && cached && cached.version===version ? JSON.parse(cached.json):rows;
      if(!Array.isArray(data)||typeof version!=='string')throw Error('Invalid history page');
      group[i]!.resolve(data);
      if(rows!==null){
        const json=JSON.stringify(rows),key=keys[i]!;
        if(json.length<=512*1024)writes.push({key,version,json,expires:Number(key.split(':',1)[0])});
      }
    }
    void save(writes).catch(()=>{});
  }
}
