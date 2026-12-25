import {randomUUID} from 'node:crypto';
import type {Express} from 'express';
import {challenge,blank,pageSchema,type Challenge,type Page,type Task} from '../shared/study-inspection.ts';
import type {InspectionScope} from '../shared/study-inspection.ts';
export function parseInspection(raw:unknown,job:Challenge){
  const page=pageSchema.safeParse(raw);
  if(!page.success||page.data.rows.some(r=>r.from<job.task.from||r.to<=r.from||r.to>job.task.to||r.known!=null&&(r.known<r.from||r.known>job.cut)))return;
  return page.data;
}
export function mountInspection(app:Express,owner:()=>string){
 const pending=new Map<string,{scope:string;request:string;job:Challenge;finish:(page:Page)=>void}>();
 app.post('/api/study/:requestId/read',(req,res)=>{
   const parsed=challenge.safeParse(req.body?.challenge),entry=parsed.success&&pending.get(parsed.data.id);
   if(!entry||entry.scope!==owner()||entry.request!==req.params.requestId||!parsed.success||JSON.stringify(parsed.data)!==JSON.stringify(entry.job))return void res.status(409).json({error:'Expired lookup'});
   const page=parseInspection(req.body.page,entry.job);
   if(!page)return void res.status(400).json({error:'Invalid data range'});
   entry.finish(page);res.json({accepted:true});
 });
 const read=(s:InspectionScope,task:Task,signal:AbortSignal,emit:(c:Challenge)=>void)=>new Promise<Page>(resolve=>{
   const job=challenge.parse({id:randomUUID(),snapshot:s.snapshotId,base:s.market.base,observed:s.observed,cut:s.event?s.to:s.observed,task});
   const finish=(p:Page)=>{pending.delete(job.id);clearTimeout(deadline);signal.removeEventListener('abort',stop);resolve(p);};
   const stop=()=>finish(blank('cancelled')),deadline=setTimeout(()=>finish(blank('timeout')),30000);
   if(signal.aborted)return stop();
   pending.set(job.id,{scope:owner(),request:s.requestId,job,finish});signal.addEventListener('abort',stop,{once:true});emit(job);
 });
 // A reopened page may only answer jobs that are still waiting. Replaying
 // the stream would include completed requests and stale chart snapshots.
 read.waiting=(request:string)=>{
   const scope=owner();
   return [...pending.values()].filter(entry=>entry.scope===scope && entry.request===request).map(entry=>entry.job);
 };
 return read;
}
