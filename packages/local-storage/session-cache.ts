import type {Session} from '../../shared/types';
import {getScopedItem,isGuestWorkspace,scopedStorageKey,setScopedItem,storageScopeVersion} from './storage';

const preference='coink:local-conversations';
const table='sessions';
export function cacheEnabled(){
  try{return !isGuestWorkspace() && getScopedItem(preference)==='1'}catch{return false}
}

// Separate from user-kept research copies. The cache is disposable, scoped to
// this account, and must be revalidated before any text reaches the workspace.
async function access(id:string,action:'read'|'remove'|'clear'|'save',body?:string){
  const version=storageScopeVersion();
  const db=await new Promise<IDBDatabase>((resolve,reject)=>{
    const open=indexedDB.open(scopedStorageKey('coink:conversations'),1);
    open.onupgradeneeded=()=>open.result.createObjectStore(table,{keyPath:'id'}).createIndex('saved','saved');
    open.onsuccess=()=>resolve(open.result);
    open.onerror=()=>reject(open.error);
  });
  try{
    if(version!==storageScopeVersion() || action==='save'&&!cacheEnabled())return;
    return await new Promise<string|undefined>((resolve,reject)=>{
      const tx=db.transaction(table,action==='read'?'readonly':'readwrite');
      const store=tx.objectStore(table);
      let result:string|undefined;
      tx.oncomplete=()=>resolve(version===storageScopeVersion()?result:undefined);
      tx.onabort=()=>reject(tx.error);
      if(action==='clear')store.clear();
      else if(action==='remove')store.delete(id);
      else if(action==='read'){
        const request=store.get(id);
        request.onsuccess=()=>{result=request.result?.body};
      }else{
        store.put({id,body,saved:Date.now()});
        const ids=store.index('saved').getAllKeys();
        ids.onsuccess=()=>{for(const key of ids.result.slice(0,-10))store.delete(key)};
      }
    });
  }finally{db.close()}
}
export async function setCacheEnabled(enable:boolean){
  if(isGuestWorkspace())throw Error('No workspace');
  setScopedItem(preference,enable?'1':'0');
  if(!enable)await access('','clear');
}
async function readSession(id:string){
  const version=storageScopeVersion();
  const body=await access(id,'read');
  if(typeof body!=='string' || body.length>2000000 || !cacheEnabled())return;
  const hash=await crypto.subtle.digest('SHA-256',new TextEncoder().encode(body));
  const digest=Array.from(new Uint8Array(hash),value=>value.toString(16).padStart(2,'0')).join('');
  if(version!==storageScopeVersion() || !cacheEnabled())return;
  const session=JSON.parse(body);
  if(session?.id===id)return {session,digest};
}
export async function localSession(id:string){
  // Blocked browser storage must not delay the primary session request.
  let timer:ReturnType<typeof setTimeout>|undefined;
  try{
    return await Promise.race([readSession(id),new Promise<undefined>(resolve=>{
      timer=setTimeout(()=>resolve(undefined),300);
    })]);
  }finally{clearTimeout(timer)}
}
export async function cacheSession(id:string,session?:Session){
  if(!cacheEnabled())return;
  if(session?.id===id && !session.instructionState && session.messages.length && session.messages.every(message=>{
    if(message.attachment || message.analysis || message.study || message.teaching || message.review)return false;
    if(message.role==='user')return !message.agent;
    const agent=message.agent;
    return agent?.status==='completed' && agent.sessionId===id && !agent.external && !agent.offer &&
      !agent.tools.some(tool=>/paid|data_source/.test(tool.name));
  })){
    const body=JSON.stringify(session);
    if(body.length<=2000000)return access(id,'save',body);
  }
  return access(id,'remove');
}
