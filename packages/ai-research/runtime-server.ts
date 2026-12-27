import express, {type Application} from 'express';
import {inspectionScope} from '../../shared/study-inspection.ts';
import {investigate,type Investigation,type ReviewGraph} from './agent.ts';
import type {Action,Batch,ModelReply,Notice,Packet,RuntimeResult,Start,ProviderCounts} from './remote-investigation.ts';
import {agentClient,type AgentBudget} from './agent-client.ts';
import {modelProtocol,modelRequestUrl} from '../../server/model-protocol.ts';

type WorkerNews=(signal:AbortSignal,legacy:Investigation['wire'])=>Investigation['wire'];
export type WorkerSend=(url:string,body:string,signal:AbortSignal)=>Promise<Response>;

// Forward only metering fields, including incompatible totals for reconciliation.
function counts(raw:unknown):ProviderCounts|undefined {
  if(!raw || typeof raw!=='object')return;
  const usage=raw as ProviderCounts & {prompt_tokens_details?:{cached_tokens?:number};input_tokens_details?:{cached_tokens?:number}};
  const result:ProviderCounts={};
  for(const key of ['input_tokens','output_tokens','prompt_tokens','completion_tokens','total_tokens','cache_creation_input_tokens','cache_write_tokens'] as const){
    const value=usage[key];
    if(value==null)continue;
    if(!Number.isSafeInteger(value)||value<0)return;
    result[key]=value;
  }
  const hit=usage.prompt_tokens_details?.cached_tokens??usage.input_tokens_details?.cached_tokens??usage.prompt_cache_hit_tokens;
  if(hit!=null && Number.isSafeInteger(hit) && hit>=0)result.prompt_cache_hit_tokens=hit;
  return result;
}

function deferred<T>() {
  let resolve!:(value:T)=>void;
  let reject!:(error:Error)=>void;
  const promise=new Promise<T>((ok,fail)=>{resolve=ok;reject=fail});
  return {promise,resolve,reject};
}

// One private worker per active research tenant. No account store or model key.
function begin(start:Start,discard:()=>void,reviewGraph?:ReviewGraph,send?:WorkerSend,news?:WorkerNews) {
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
    clearTimeout(flush);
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
  const settings:Investigation['settings']={provider:'local',baseUrl:'',apiKey:'',model,riskPercent:1,accountBalance:1,theme:'dark'};
  const direct=start.direct?{...start.direct}:undefined;
  let flush:ReturnType<typeof setTimeout>|undefined;
  const directClient:NonNullable<Investigation['delegated']>['client']=(record,correction)=>{
    if(!direct||!send)throw Error('Missing model transport');
    const url=modelRequestUrl(direct.baseUrl,modelProtocol(direct.baseUrl,model));
    return agentClient(settings,record,guard,{
      baseUrl:direct.baseUrl,effort:correction?'off':direct.effort,budget:()=>direct.budget,
      emit(data){
        if(correction)return;
        notices.push({type:'delta',data});
        flush??=setTimeout(()=>{flush=undefined;if(notices.length)wake.resolve()},start.fileTransfer?750:120);
      },
      async dispatch({body,maxOutputTokens,final,signal:callSignal},consume){
        const inputBytes=Buffer.byteLength(body);
        const {id}=await request<{id:string}>({op:'dispatch',inputBytes,maxOutputTokens,final,external:!!record.external});
        if(!id)throw Error('Missing model permit');
        record.calls++;
        let status=0,interrupted=true,usage:ProviderCounts|undefined;
        try {
          const stop=AbortSignal.any([signal,callSignal]);
          stop.throwIfAborted();
          const response=await send(url,body,stop);
          status=response.status;
          interrupted=response.ok;
          return await consume(response,raw=>{usage=counts(raw);interrupted=false});
        } finally {
          clearTimeout(flush);flush=undefined;
          const ack=await request<{budget:AgentBudget;calls:number}>({op:'usage',id,status,usage,interrupted});
          if(ack.calls!==record.calls)throw Error('Unexpected model receipt');
          direct.budget=ack.budget;
          last=ack.budget.last;
        }
      },
    });
  };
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
    archiveNews:start.archiveNews?({asset,from,to})=>request({op:'archiveNews',asset,from,to}):undefined,
    question,session,runId,resume,stepLimit,signal,guard,wire:news?.(signal,wire)??wire,
    settings,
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
    sources:source=>{
      const study=inspectionScope(source);
      return {read:task=>request({op:'read',study,task}),offerRoute:path=>request({op:'offer',study,path})};
    },
    delegated:{
      limits:start.limits,lastCall:()=>last,
      purchasable:study=>request({op:'purchasable',study:inspectionScope(study)}),
      client:direct?directClient:(record,correction)=>({model,keepsReasoning:'turn',async *stream(modelRequest,stop){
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

export function createResearchWorker(reviewGraph?:ReviewGraph,send?:WorkerSend,news?:WorkerNews) {
  let active:{id:string;job:ReturnType<typeof begin>}|undefined;
  return async function exchange(packet:Packet) {
    if(packet.cancel) {
      if(active?.id===packet.id){ active.job.stop(); active=undefined; }
      return;
    }
    if(packet.start) {
      if(active || packet.turn!==0) throw Error('Research already active');
      if(packet.start.input.preferences.team && !reviewGraph) throw Error('Review graph unavailable');
      if(packet.start.direct && !send)throw Error('Model transport unavailable');
      active={id:packet.id,job:begin(packet.start,()=>{active=undefined},reviewGraph,send,news)};
    }
    if(!active || active.id!==packet.id) throw Error('Unknown research');
    return active.job.exchange(packet);
  };
}

/** Mount only behind an authenticated, tenant-isolated transport. */
export function attachResearchWorker(app:Application,reviewGraph?:ReviewGraph,send?:WorkerSend,news?:WorkerNews,
  wrap?:(worker:ReturnType<typeof createResearchWorker>)=>ReturnType<typeof createResearchWorker>) {
  const worker=createResearchWorker(reviewGraph,send,news);
  const exchange=wrap?wrap(worker):worker;
  app.post('/runtime/exchange',express.json({limit:'12mb'}),async(req,res)=>{
    try {
      const batch=await exchange(req.body);
      res.set('Cache-Control','no-store').json(batch??{cancelled:true});
    } catch {
      res.status(409).json({error:'research_exchange_rejected'});
    }
  });
}
