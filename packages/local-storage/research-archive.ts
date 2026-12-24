import {z} from 'zod';
import type {AgentRecord} from '../../shared/agent';
import {getScopedItem,isGuestWorkspace,scopedStorageKey,setScopedItem,storageScopeVersion} from './storage';

const preference='coink:archive-research';
const storeName='reports';
const archive=z.object({
  version:z.literal(1),requestId:z.string().uuid(),sessionId:z.string().uuid(),at:z.number().int().positive().max(8640000000000000),
  symbol:z.string().max(96),interval:z.string().max(12),model:z.string().max(200),
  content:z.string().min(1).max(160000),
  evidence:z.array(z.object({id:z.string().regex(/^e[0-9]+$/),name:z.string().max(80),source:z.string().max(200),at:z.number().int().positive()}).strict()).max(200),
}).strict();
export type ResearchCopy=z.infer<typeof archive>;
export const automaticCopies=()=>!isGuestWorkspace() && getScopedItem(preference)==='1';
export const setAutomaticCopies=(value:boolean)=>setScopedItem(preference,value?'1':'0');

export function projectResearch(agent:AgentRecord,content:string) {
  if (agent.external || agent.offer || agent.tools.some(t=>/paid|data_source/.test(t.name))) return;
  const {requestId,sessionId,symbol,interval,model,at}=agent;
  const evidence=agent.evidence.map(({id,name,source,at})=>({id,name,source,at}));
  const parsed=archive.safeParse({version:1,requestId,sessionId,symbol,interval,model,at,content,evidence});
  return parsed.success ? parsed.data : undefined;
}

// A single transaction serializes insert, de-duplication and retention across tabs.
async function copies(change?:ResearchCopy|string, importing=false) {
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
      if (typeof change==='string') store.delete(change);
      else if (change && importing) store.add(archive.parse(change));
      else if (change) store.put(archive.parse(change));
      const request=store.getAll();
      let rows:ResearchCopy[]=[];
      request.onsuccess=()=>{
        try {
          rows=archive.array().parse(request.result).sort((a,b)=>b.at-a.at);
          if (importing && rows.length>50) return tx.abort();
          if (change) for (const row of rows.splice(50)) store.delete(row.requestId);
        } catch {tx.abort()}
      };
      tx.onabort=()=>reject(tx.error??Error('Archive unavailable'));
      tx.oncomplete=()=>resolve(rows);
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
