import {randomUUID} from 'node:crypto';
import {agentRecord,type AgentRecord} from '../../shared/agent.ts';
import type {Analysis,Session} from '../../shared/types.ts';
import type {StudyEffort,StudyWindow} from '../../shared/market-study.ts';
import type {Task,InspectionScope} from '../../shared/study-inspection.ts';
import type {ModelRequest,ModelChunk} from '../../third-party/tradingagents/v103/contracts/model.ts';
import {inStudyRole,type studyLimits} from '../../server/study-models.ts';
import {governedModelCall,lastAgentCall,modelTokenUsage} from '../../server/model-governance.ts';
import {modelProtocol} from '../../server/model-protocol.ts';
import {endpointUrl} from '../../server/model.ts';
import type {QuantInput} from '../contracts/edition.ts';
import type {ResearchRuntime} from '../contracts/edition.ts';
import type {Investigation} from './agent.ts';
import type {executionBudget} from './execution-budget.ts';
import {accountUsage,agentBudget,agentClient,outputLimit,type AgentBudget} from './agent-client.ts';

export type RuntimeResult={agent:AgentRecord;content:string;analysis?:Analysis};
export type Start=Pick<Investigation,'input'|'question'|'resume'|'session'|'runId'|'stepLimit'> & {
  model:string;limits:ReturnType<typeof studyLimits>;directory?:ReturnType<NonNullable<Investigation['directory']>>;
  paid:boolean;timeMs:number;
  fileTransfer?:boolean;
  archiveNews?:boolean;
  direct?:{baseUrl:string;effort?:StudyEffort;budget:AgentBudget};
};
export type Action =
  | {op:'dispatch';inputBytes:number;maxOutputTokens:number;final:boolean;external:boolean}
  | {op:'usage';id:string;status:number;usage?:ProviderCounts;interrupted?:boolean}
  | {op:'compute';input:QuantInput}
  | {op:'model';request:ModelRequest;correction:boolean;external:boolean}
  | {op:'freeze';range?:StudyWindow}
  | {op:'read';study:InspectionScope;task:Task}
  | {op:'around';asset:string;from:number;to:number}
  | {op:'archiveNews';asset:string;from:number;to:number}
  | {op:'detail';key:string}
  | {op:'source';id:string;params:Record<string,string>}
  | {op:'paid'}
  | {op:'purchasable';study:InspectionScope}
  | {op:'offer';study:InspectionScope;path:string};
export type Notice = {type:'progress';args:Parameters<Investigation['progress']>}
  | {type:'delta';data:Parameters<Investigation['send']>[0]} | {type:'checkpoint';items:string[]};
export type Reply={seq:number;data?:unknown;failed?:boolean};
export type Packet={id:string;turn:number;start?:Start;replies?:Reply[];cancel?:boolean};
export type Batch={id:string;turn:number;notices:Notice[];requests:{seq:number;action:Action}[];result?:RuntimeResult;failed?:boolean;preview?:unknown};
export type ModelReply={chunks:ModelChunk[];calls:number;last:boolean};
export type ProviderCounts={prompt_tokens?:number;completion_tokens?:number;input_tokens?:number;output_tokens?:number;
  total_tokens?:number;prompt_cache_hit_tokens?:number;cache_creation_input_tokens?:number;cache_write_tokens?:number};

// Only history consumed by the research tools crosses the runtime boundary. In particular,
// omit private attachments, unrelated chart context, profile settings and old paid answers.
function scopedSession(p:Investigation):Session {
  const {id,symbol,interval,method,createdAt,updatedAt,messages}=p.session;
  const prior=messages.findLast(m=>m.analysis?.chart?.symbol===symbol && m.analysis.chart.interval===interval)?.analysis;
  const selected=prior?.chart && prior.chart.runId===p.input.chart?.runId ? prior : undefined;
  if (selected) p.authorizeChart(selected);
  const history:Session['messages']=[];
  for (const [i,m] of messages.entries()) {
    if (m.role!=='assistant' || m.agent?.external) continue;
    const analysis=selected && m.analysis===selected ? selected : undefined;
    if (!analysis && !m.agent && !m.study) continue;
    const previous=messages[i-1];
    if (previous?.role==='user') history.push({id:previous.id,role:'user',content:previous.content,createdAt:previous.createdAt});
    // Historical previews suffice for the turn. Keep the full audit copy in the user's history.
    const agent=m.agent && {...m.agent,evidence:m.agent.evidence.map(({archive,...summary})=>summary)};
    history.push({id:m.id,role:'assistant',content:m.content,createdAt:m.createdAt,agent,study:m.study,analysis});
  }
  return {id,symbol,interval,method,createdAt,updatedAt,title:'',messages:history};
}

export async function remoteInvestigation(p:Investigation,runtime:ResearchRuntime,record:AgentRecord,
  plan:ReturnType<typeof executionBudget>,effort:StudyEffort|undefined,limits:ReturnType<typeof studyLimits>):Promise<RuntimeResult>{
  const client=agentClient(p.settings,record,p.guard);
  const id=randomUUID();
  const start:Start={input:p.input,question:p.question,resume:p.resume,session:scopedSession(p),runId:p.runId,
    archiveNews:!!p.archiveNews&&!p.input.freeOnly&&!p.input.reuse&&!p.input.receipt&&!p.resume,
    stepLimit:plan.steps,model:record.model,limits,timeMs:plan.timeMs,paid:!!p.paid,
    directory:p.querySource && !p.input.freeOnly && !p.input.reuse && !p.input.receipt ? p.directory?.() : undefined};
  return runtime(plan.timeMs/1000,p.signal,async(exchange,signal,endpoint)=>{
    const modelId=p.input.preferences.modelId;
    const lead=<T>(run:()=>T)=>inStudyRole('lead',modelId,record.model,run,{effort});
    const destination=()=>endpointUrl(endpoint!(modelId,record.model));
    if(endpoint) start.direct={baseUrl:destination(),effort,budget:lead(agentBudget)};
    const service=async(action:Action)=>{
      signal.throwIfAborted();
      p.guard();
      if('study' in action && (action.study.requestId!==p.runId || action.study.observed!==p.input.observed)){
        throw Error('Stale research scope');
      }
      switch (action.op) {
        case 'compute': {
          if (!p.input.preferences.quant || !p.compute || p.resume || p.input.receipt || p.input.reuse) throw Error('Quant unavailable');
          return p.compute(action.input,signal);
        }
        case 'model': {
          if(endpoint) throw Error('Worker dispatch required');
          record.external ||= action.external;
          record.transport=record.transport&&record.transport!=='relay'?'mixed':'relay';
          return inStudyRole('lead',p.input.preferences.modelId,record.model,async()=>{
            const chunks:ModelChunk[]=[];
            for await(const part of client.stream(action.request,signal)) chunks.push(part);
            return {chunks,calls:record.calls,last:lastAgentCall()} satisfies ModelReply;
          },{effort:action.correction?'off':effort,emit:action.correction?()=>{}:p.send});
        }
        case 'freeze': return p.freeze(action.range,signal);
        case 'read': return p.sources(action.study).read?.(action.task,signal);
        case 'archiveNews': {
          const {asset,from,to}=action;
          if(!start.archiveNews||!p.archiveNews||to>(p.input.range?.to??p.input.observed??record.at))throw Error('News archive unavailable');
          return p.archiveNews({asset,from,to});
        }
        case 'around': {
          let partial=false;
          const rows=await p.wire.around(action.asset,action.from,action.to,()=>{partial=true});
          return {rows,partial};
        }
        case 'detail': return p.wire.detail(action.key);
        case 'source': {
          if (!start.directory?.some(entry=>entry.id===action.id)) throw Error('Source unavailable');
          return p.querySource?.(action.id,action.params,signal);
        }
        case 'paid': return p.paid?.();
        case 'purchasable': return p.sources(action.study).purchasable??[];
        case 'offer': {
          const sources=p.sources(action.study);
          if (!sources.purchasable?.includes(action.path)) return;
          return sources.offerRoute?.(action.path);
        }
      }
    };
    let turn=0;
    const seen=new Set<number>();
    async function receive(replies:Reply[],stop:AbortSignal){
      p.guard();stop.throwIfAborted();
      const packet:Packet=turn===0?{id,turn,start}:{id,turn,replies};
      const batch=await exchange(packet,stop) as Batch;
      if(batch.id!==id || batch.turn!==turn || batch.failed) throw Error('远程研究中断，请核对本次请求记录');
      turn++;
      if(endpoint && batch.preview)record.firstMs??=Date.now()-record.at;
      for(const {seq} of batch.requests){
        if(!Number.isSafeInteger(seq)||seq<1||seen.has(seq)) throw Error('Duplicate research action');
        seen.add(seq);
      }
      for (const event of batch.notices) {
        if(event.type==='progress') p.progress(...event.args);
        else if(event.type==='delta') {
          if(endpoint && event.data.channel==='answer') record.firstMs??=Date.now()-record.at;
          if(endpoint && event.data.channel==='summary' && !record.external)
            record.publicSummary=((record.publicSummary??'')+event.data.text).slice(0,12000);
          p.send(event.data);
        } else p.checkpoint?.(event.items);
      }
      return batch;
    }
    // Keep the lease across the private exchange. Only the matching receipt can release it.
    async function dispatch(seq:number,action:Extract<Action,{op:'dispatch'}>):Promise<Reply>{
      const direct=start.direct;
      if(!direct || destination()!==direct.baseUrl || typeof action.final!=='boolean') throw Error('Invalid worker route');
      const ceiling=action.final?limits.finalOutputTokens:limits.maxOutputTokens;
      if(action.maxOutputTokens>outputLimit(agentBudget(),action.final,ceiling,record.calls)) throw Error('Invalid model limit');
      const protocol=modelProtocol(direct.baseUrl,record.model);
      record.external ||= !!action.external;
      const receiptSeq=await governedModelCall({protocol,inputBytes:action.inputBytes,maxOutputTokens:action.maxOutputTokens,signal},async lease=>{
        if(destination()!==direct.baseUrl) throw Error('Model route changed');
        record.calls++;
        record.transport=record.transport&&record.transport!=='direct'?'mixed':'direct';
        const stop=lease.signal??signal;
        let batch=await receive([{seq,data:{id:lease.receipt.id}}],stop);
        while(!batch.requests.length && !batch.result && (batch.notices.length || batch.preview)) batch=await receive([],stop);
        const reply=batch.requests[0],receipt=reply?.action;
        if(batch.result || batch.requests.length!==1 || receipt?.op!=='usage' || receipt.id!==lease.receipt.id || receipt.interrupted ||
          !Number.isInteger(receipt.status) || receipt.status<100 || receipt.status>599) throw Error('Missing worker receipt');
        const ok=receipt.status>=200 && receipt.status<300;
        const usage=modelTokenUsage({usage:ok?receipt.usage:undefined},protocol);
        lease.finish(ok?'completed':'http-error',usage,receipt.status);
        accountUsage(record,modelId,direct.baseUrl,usage,receipt.usage);
        return reply.seq;
      });
      let budget:AgentBudget;
      try { budget=agentBudget(); }
      catch { budget={last:true,left:0,available:0}; }
      return {seq:receiptSeq,data:{budget,calls:record.calls}};
    }
    let replies:Reply[]=[];
    try {
      for (;;) {
        const batch=await receive(replies,signal);
        if(batch.requests.some(({action})=>action.op==='usage'||action.op==='dispatch')){
          const {seq,action}=batch.requests[0];
          if(batch.result || batch.requests.length!==1 || action.op!=='dispatch') throw Error('Unexpected model action');
          replies=[await lead(()=>dispatch(seq,action))];
          continue;
        }
        if (batch.result) {
          const agent=agentRecord.parse(batch.result.agent);
          if (agent.requestId!==p.runId || agent.sessionId!==p.session.id || agent.model!==record.model || agent.calls!==record.calls) throw Error('Research identity mismatch');
          Object.assign(agent,{input:record.input,output:record.output,cost:record.cost,firstMs:record.firstMs,flashCeiling:record.flashCeiling,
            cachedInput:record.input==null?undefined:record.cachedInput,transport:record.transport});
          if (!agent.external) agent.publicSummary=record.publicSummary;
          agent.warnings.push(...record.warnings);
          return {agent,content:batch.result.content,analysis:batch.result.analysis};
        }
        replies=await Promise.all(batch.requests.map(async({seq,action}):Promise<Reply>=>{
          try { return {seq,data:await service(action)}; }
          catch(error) {
            if (action.op==='model' || signal.aborted) throw error;
            p.guard();
            return {seq,failed:true};
          }
        }));
      }
    } catch(error) {
      await exchange({id,turn,cancel:true},AbortSignal.timeout(2000)).catch(()=>{});
      throw error;
    }
  },{id:p.input.preferences.modelId,model:record.model});
}
