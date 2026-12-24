import express, {type Application} from 'express';
import {investigate,type Investigation,type ReviewGraph} from './agent.ts';
import type {Action,Batch,ModelReply,Notice,Packet,RuntimeResult,Start} from './remote-investigation.ts';

function deferred<T>() {
  let resolve!:(value:T)=>void;
  let reject!:(error:Error)=>void;
  const promise=new Promise<T>((ok,fail)=>{resolve=ok;reject=fail});
  return {promise,resolve,reject};
}

// One private worker per active research tenant. No account store, model key or URL in the worker.
function begin(start:Start,discard:()=>void,reviewGraph?:ReviewGraph) {
  const controller=new AbortController();
  const {signal}=controller;
  const notices:Notice[]=[];
  const requests:Batch['requests']=[];
  const pending=new Map<number,{resolve:(result:unknown)=>void;reject:(error:Error)=>void}>();
  let seq=0;
  let turn=0;
  let wake=deferred<void>();
  let last=false;
  let result:RuntimeResult|undefined;
  let failed=false;
  const timer=setTimeout(()=>{stop();discard()},start.timeMs+15_000);
  function stop() {
    clearTimeout(timer);
    controller.abort();
    for (const task of pending.values()) task.reject(Error('Research ended'));
    pending.clear();
    wake.resolve();
  }
  function request<T>(action:Action):Promise<T> {
    signal.throwIfAborted();
    const task=deferred<unknown>();
    pending.set(++seq,task);
    requests.push({seq,action});
    wake.resolve();
    return task.promise as Promise<T>;
  }
  const guard=()=>signal.throwIfAborted();
  const {input,question,session,runId,model,resume,stepLimit}=start;
  const wire:Investigation['wire']={
    async around(asset,from,to,incomplete){
      const data=await request<{partial:boolean;rows:Awaited<ReturnType<Investigation['wire']['around']>>}>({op:'around',asset,from,to});
      if(data.partial) incomplete?.();
      return data.rows;
    },
    detail:key=>request({op:'detail',key}),
  };
  void investigate({
    input:{...input,preferences:{effort:input.preferences.effort,profile:input.preferences.profile,team:input.preferences.team,quant:input.preferences.quant}},
    compute:input.preferences.quant ? data=>request({op:'compute',input:data}) : undefined,
    reviewGraph,
    question,session,runId,resume,stepLimit,signal,guard,wire,
    settings:{provider:'local',baseUrl:'',apiKey:'',model,riskPercent:1,accountBalance:1,theme:'dark'},
    send:data=>notices.push({type:'delta',data}),
    checkpoint:items=>notices.push({type:'checkpoint',items}),
    progress:(...args)=>notices.push({type:'progress',args}),
    directory:start.directory?()=>start.directory!:undefined,
    querySource:(id,params)=>request({op:'source',id,params}),
    paid:start.paid?()=>request({op:'paid'}):undefined,
    authorizeChart(source){
      if (!input.chart || source.chart?.runId!==input.chart.runId) throw Error('Chart scope changed');
    },
    freeze:range=>request({op:'freeze',range}),
    sources:study=>({read:task=>request({op:'read',study,task}),offerRoute:path=>request({op:'offer',study,path})}),
    delegated:{
      limits:start.limits,lastCall:()=>last,
      purchasable:study=>request({op:'purchasable',study}),
      client:(record,correction)=>({model,keepsReasoning:'turn',async *stream(modelRequest,stop){
        stop?.throwIfAborted();
        const reply=await request<ModelReply>({op:'model',request:modelRequest,correction,external:!!record.external});
        record.calls=reply.calls;
        last=reply.last;
        stop?.throwIfAborted();
        yield* reply.chunks;
      }}),
    },
  }).then(value=>{result=value},()=>{failed=true}).finally(()=>wake.resolve());
  async function exchange(packet:Packet):Promise<Batch> {
    if(packet.turn!==turn) throw Error('Stale exchange');
    turn++;
    for (const reply of packet.replies??[]) {
      const task=pending.get(reply.seq);
      if(!task) throw Error('Unknown callback');
      pending.delete(reply.seq);
      if(reply.failed) task.reject(Error('Research tool failed'));
      else task.resolve(reply.data);
    }
    await wake.promise;
    guard();
    wake=deferred<void>();
    if(result || failed) {stop();discard()}
    return {id:packet.id,turn:packet.turn,notices:notices.splice(0),requests:requests.splice(0),result,failed};
  }
  return {exchange,stop};
}

export function createResearchWorker(reviewGraph?:ReviewGraph) {
  let active:{id:string;job:ReturnType<typeof begin>}|undefined;
  return async function exchange(packet:Packet) {
    if(packet.cancel) {
      if(active?.id===packet.id){ active.job.stop(); active=undefined; }
      return;
    }
    if(packet.start) {
      if(active || packet.turn!==0) throw Error('Research already active');
      if(packet.start.input.preferences.team && !reviewGraph) throw Error('Review graph unavailable');
      active={id:packet.id,job:begin(packet.start,()=>{active=undefined},reviewGraph)};
    }
    if(!active || active.id!==packet.id) throw Error('Unknown research');
    return active.job.exchange(packet);
  };
}

/** Mount only behind an authenticated, tenant-isolated transport. */
export function attachResearchWorker(app:Application,reviewGraph?:ReviewGraph) {
  const exchange=createResearchWorker(reviewGraph);
  app.post('/runtime/exchange',express.json({limit:'12mb'}),async(req,res)=>{
    try {
      const batch=await exchange(req.body);
      res.set('Cache-Control','no-store').json(batch??{cancelled:true});
    } catch {
      res.status(409).json({error:'research_exchange_rejected'});
    }
  });
}
