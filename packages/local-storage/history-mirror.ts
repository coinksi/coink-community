import {historyIndex,transcript,type Transcript} from '../../shared/research-copy';
import {isGuestWorkspace,scopedStorageKey,storageScopeVersion} from './storage';

// This read-only mirror follows source edits and deletions. User-kept copies
// use a separate database and are never part of this reconciliation.
type Key={id:string;digest:string};
type Read=(items?:Key[])=>Promise<unknown>;
function scope(){
  if(isGuestWorkspace())throw Error('Missing account');
  const version=storageScopeVersion();
  return ()=>{
    if(version!==storageScopeVersion())throw Error('Workspace changed');
  };
}
async function access(change?:{remove:string[];put:Transcript[]}|'clear'){
  const check=scope();
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open(scopedStorageKey('coink:history-mirror'),1);
    open.onupgradeneeded=()=>open.result.createObjectStore('chats',{keyPath:'id'});
    open.onerror=()=>reject(open.error);
    open.onsuccess=()=>resolve(open.result);
  });
  try{
    check();
    const rows=await new Promise<Transcript[]>((resolve,reject)=>{
      const tx=db.transaction('chats',change?'readwrite':'readonly');
      const table=tx.objectStore('chats');
      tx.onabort=()=>reject(tx.error);
      if(change==='clear')table.clear();
      else if(change){
        for(const id of change.remove)table.delete(id);
        for(const row of change.put)table.put(row);
      }
      const request=table.getAll();
      tx.oncomplete=()=>resolve(request.result);
    });
    check();
    return transcript.array().parse(rows).sort((a,b)=>b.updatedAt-a.updatedAt);
  }finally{db.close()}
}
async function digest(row:Transcript){
  const bytes=new TextEncoder().encode(JSON.stringify(row));
  const hash=await crypto.subtle.digest('SHA-256',bytes);
  return Array.from(new Uint8Array(hash),n=>n.toString(16).padStart(2,'0')).join('');
}
export function listHistory(){return access()}
export function updateHistory(read?:Read){
  const check=scope();
  return navigator.locks.request(scopedStorageKey('coink:history-mirror'),async()=>{
    check();
    if(!read)return {rows:await access('clear'),changed:0,removed:0,excluded:0};
    const old=await access();
    check();
    const index=historyIndex.parse(await read());
    const remote=new Set(index.items.map(item=>item.id));
    if(remote.size!==index.items.length)throw Error('Duplicate session');
    const remove=old.filter(row=>!remote.has(row.id)).map(row=>row.id);
    const local=new Map<string,string>();
    for(const row of old)local.set(row.id,await digest(row));
    const changed=index.items.filter(item=>item.digest!==local.get(item.id));
    const put:Transcript[]=[];
    while(put.length<changed.length){
      check();
      const batch=changed.slice(put.length,put.length+25);
      const page=transcript.array().min(1).max(batch.length).parse(await read(batch));
      for(const [i,row] of page.entries()){
        if(row.id!==batch[i].id || await digest(row)!==batch[i].digest)throw Error('Stale history');
        put.push(row);
      }
    }
    check();
    if(put.length || remove.length){
      // A deletion or edit during a multi-page transfer invalidates the whole batch.
      if(put.length && JSON.stringify(historyIndex.parse(await read()))!==JSON.stringify(index))throw Error('History changed');
      check();
      const rows=await access({remove,put});
      return {rows,changed:put.length,removed:remove.length,excluded:index.excluded};
    }
    return {rows:old,changed:0,removed:0,excluded:index.excluded};
  });
}
