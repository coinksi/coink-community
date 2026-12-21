import type {Application,Response,Request} from 'express';
import {homedir} from 'node:os';
import {join,resolve} from 'node:path';
import {mkdirSync,readFileSync,writeFileSync,renameSync,rmSync} from 'node:fs';
import {createHash,randomUUID} from 'node:crypto';
import {equationStream,readEvents} from '../packages/news/live-transport.ts';
import type {Story} from '../packages/news/wire.ts';
import type {WireService} from './wire.ts';

const valid=(s:unknown):s is string=>typeof s==='string' && /^ck_news_[a-zA-Z0-9_-]{43}$/.test(s);
const endpoint='https://coink.si/api/v1/news/';
const problem=(n:number)=>n===401?'expired':n===403?'denied':n===429?'limit':n===503?'disabled':'offline';
export function mountLocalNews(app:Application,wire:WireService,workspace:string,direct:boolean){
  const dir=join(homedir(),'.coink');
  const file=join(dir,'news-'+createHash('sha256').update(resolve(workspace)).digest('hex').slice(0,24));
  const local=(q:Request)=>direct&&!q.get('forwarded')&&!q.get('x-forwarded-for')&&['127.0.0.1','::1','::ffff:127.0.0.1'].includes(q.socket.remoteAddress??'');
  const listeners=new Set<Response>();
  let token='',reason='',job:AbortController|undefined,editing=false;
  try{const saved=readFileSync(file,'utf8');if(valid(saved)&&direct)token=saved}catch{ /* First run. */ }
  const states={latest:false,equation:false};
  const status=()=>({states,configured:!!token,reason});
  app.locals.newsEnabled=()=>!!token;
  const emit=(packet:unknown)=>{
    const frame='data: '+JSON.stringify(packet)+'\n\n';
    for(const res of listeners)if(res.writableLength>1500000)res.end();else res.write(frame);
  };
  const stop=()=>{wire.connected(false);job?.abort();job=undefined;states.latest=states.equation=false};
  function start(){
    if(!token||job||!listeners.size)return;
    job=new AbortController();const signal=job.signal;
    const run=async()=>{
      const attempt=new AbortController(),scope=AbortSignal.any([signal,attempt.signal]);
      let eq:AbortController|undefined;
      const disable=()=>{eq?.abort();eq=undefined;states.equation=false};
      const equation=()=>{
        if(eq||scope.aborted||!states.latest)return;
        const self=eq=new AbortController();
        void equationStream(AbortSignal.any([scope,self.signal]),wire,()=>{states.equation=true;emit(status())},rows=>{
          wire.ingest(rows);emit({feed:'equation',rows,received:Date.now()});
        }).catch(()=>{}).finally(()=>{
          if(scope.aborted||self.signal.aborted)return;
          eq=undefined;states.equation=false;emit(status());setTimeout(equation,10000).unref();
        });
      };
      const timeout=setTimeout(()=>attempt.abort(),12000);
      let delay=10000;
      try{
        const response=await fetch(endpoint+'live',{headers:{Authorization:'Bearer '+token},redirect:'manual',signal:scope});
        clearTimeout(timeout);
        if(!response.ok){reason=problem(response.status);delay=response.status===429?30000:60000;await response.body?.cancel();return}
        await readEvents(response,scope,(_name,_id,p)=>{
          if(p.states){
            states.latest=p.states.latest===true;reason=states.latest?'':'offline';
            wire.connected(states.latest);
            if(states.latest)equation();else disable();emit(status());return;
          }
          if(!states.latest)return;
          if(p.update){wire.revise(p.update,p.sources,p.title);emit(p);return}
          if(p.feed!=='latest'||!Array.isArray(p.rows))return;
          const rows:Story[]=p.rows;wire.ingest(rows);emit(p);
          const important=rows.filter(r=>(r.importance??0)>=2);
          if(important.length)emit({...p,feed:'important',rows:important});
        });
      }catch{reason='offline'}finally{
        clearTimeout(timeout);attempt.abort();disable();
        if(!signal.aborted){wire.connected(false);states.latest=false;emit(status());setTimeout(()=>{if(!signal.aborted)void run()},delay).unref()}
      }
    };
    void run();
  }
  app.get('/api/news/live',(q,r)=>{
    if(!local(q)||!token)return void r.sendStatus(403);
    r.set({'Content-Type':'text/event-stream','Cache-Control':'no-store, no-transform'});r.flushHeaders();
    listeners.add(r);r.write('data: '+JSON.stringify(status())+'\n\n');start();
    const pulse=setInterval(()=>r.write('data: '+JSON.stringify(status())+'\n\n'),15000);
    r.once('close',()=>{clearInterval(pulse);listeners.delete(r);if(!listeners.size)stop()});
  });
  app.get('/api/news/settings',(q,r)=>{if(!local(q))return void r.sendStatus(403);r.json(status())});
  app.post('/api/news/settings',async(q,r)=>{
    if(!local(q)||!q.is('application/json'))return void r.sendStatus(403);
    if(editing)return void r.sendStatus(409);
    const next=q.body?.key;
    if(next!==''&&!valid(next))return void r.status(400).json({code:'invalid'});
    editing=true;
    try{
      if(next){
        const response=await fetch(endpoint+'check',{headers:{Authorization:'Bearer '+next},redirect:'manual',signal:AbortSignal.timeout(9000)});
        if(!response.ok || (await response.json() as any).scope!=='news:stream')return void r.status(400).json({code:problem(response.status)});
        mkdirSync(dir,{recursive:true,mode:0o700});const tmp=file+'.'+randomUUID();
        try{writeFileSync(tmp,next,{mode:0o600,flag:'wx',flush:true});renameSync(tmp,file)}finally{rmSync(tmp,{force:true})}
      }else rmSync(file,{force:true});
      stop();token=next;reason='';emit(status());
      if(!token)for(const res of listeners)res.end();else start();
      r.json(status());
    }catch{r.status(503).json({code:'unavailable'})}finally{editing=false}
  });
}
