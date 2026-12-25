import {archive,projectResearch,type ResearchCopy} from '../../shared/research-copy';
export {projectResearch,type ResearchCopy} from '../../shared/research-copy';
import type {AgentRecord} from '../../shared/agent';
import {getScopedItem,isGuestWorkspace,scopedStorageKey,setScopedItem,storageScopeVersion} from './storage';

const preference='coink:archive-research';
const storeName='reports';
export const automaticCopies=()=>!isGuestWorkspace() && getScopedItem(preference)==='1';
export const setAutomaticCopies=(value:boolean)=>setScopedItem(preference,value?'1':'0');

// A single transaction serializes insert, de-duplication and retention across tabs.
async function copies(change?:ResearchCopy|ResearchCopy[]|string, importing=false) {
  if (isGuestWorkspace()) throw Error('Workspace unavailable');
  const version=storageScopeVersion();
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open(scopedStorageKey('coink:research-copies'),1);
    open.onupgradeneeded=()=>open.result.createObjectStore(storeName,{keyPath:'requestId'});
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try {
    if (version!==storageScopeVersion()) throw Error('Workspace changed');
    const results=await new Promise<ResearchCopy[]>((resolve,reject)=>{
      const tx=db.transaction(storeName,change?'readwrite':'readonly');
      const store=tx.objectStore(storeName);
      let rows:ResearchCopy[]=[];
      tx.onabort=()=>reject(tx.error??Error('Archive unavailable'));
      tx.oncomplete=()=>resolve(rows);
      function read(){
        const request=store.getAll();
        request.onsuccess=()=>{
          try {
            rows=archive.array().parse(request.result).sort((a,b)=>b.at-a.at);
            if(importing && rows.length>50)return tx.abort();
            if(change)for(const row of rows.splice(50))store.delete(row.requestId);
          }catch{tx.abort()}
        };
      }
      if (typeof change==='string') store.delete(change);
      else if (Array.isArray(change)){
        const keys=store.getAllKeys();
        keys.onsuccess=()=>{
          const ids=new Set(keys.result);
          for(const row of change){
            if(ids.has(row.requestId)||ids.size>=50)continue;
            ids.add(row.requestId);
            store.add(row);
          }
          // Resolve the read after the enqueued writes, in the same transaction.
          read();
        };
        return;
      }
      else if (change && importing) store.add(archive.parse(change));
      else if (change) store.put(archive.parse(change));
      read();
    });
    if (version!==storageScopeVersion()) throw Error('Workspace changed');
    return results;
  } finally {db.close()}
}
export const listCopies=()=>copies();
export const deleteCopy=(id:string)=>copies(id);
export async function saveCopy(agent:AgentRecord,content:string) {
  const row=projectResearch(agent,content);
  if (!row) throw Error('Archive unavailable');
  const rows=await copies(row);
  if (!rows.some(r=>r.requestId===row.requestId)) throw Error('Outside retention window');
}
export async function importCopy(file:File) {
  if (file.size>800000) throw Error('File too large');
  const version=storageScopeVersion();
  const row=archive.parse(JSON.parse(await file.text()));
  if (version!==storageScopeVersion()) throw Error('Workspace changed');
  // Imported text stays in the local reader and cannot become a verified model or chart input.
  return copies(row,true);
}

export async function syncCopies(fetchMissing:(known:string[])=>Promise<unknown>){
  const version=storageScopeVersion();
  const local=await listCopies();
  if(version!==storageScopeVersion())throw Error('Workspace changed');
  if(local.length===50)return local;
  const missing=archive.array().max(50-local.length).parse(await fetchMissing(local.map(row=>row.requestId)));
  if(version!==storageScopeVersion())throw Error('Workspace changed');
  return missing.length?copies(missing,true):local;
}
