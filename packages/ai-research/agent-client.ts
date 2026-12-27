import type {ModelClient,ModelChunk,ModelRequest,Message} from '../../third-party/tradingagents/v103/contracts/model.ts';
import type {AgentRecord} from '../../shared/agent.ts';
import type {Settings} from '../../shared/types.ts';
import {assertModelDestination,modelApiKey,resolveModelSettings} from '../../server/model-config.ts';
import {governedModelCall,modelTokenUsage,studyTokenBudget,lastAgentCall,agentOutputLimit} from '../../server/model-governance.ts';
import {activeStudyRole,studyRates,type StudyOutput} from '../../server/study-models.ts';
import {modelRequestBody,modelRequestUrl,modelProtocol,type ModelMessage} from '../../server/model-protocol.ts';
import {readStudyStream} from '../../server/study-stream.ts';
import {responseText} from '../../server/http.ts';
import {endpointUrl} from '../../server/model.ts';
import {chosenRoute} from '../../server/model-routing.ts';
import {RuntimeError} from '../../server/runtime-error.ts';

// Provider-only replay fields stay inside this turn and never enter a saved message.
function messagesOf(messages:Message[],encrypted:Map<string,Record<string,unknown>[]>){
 return messages.flatMap<ModelMessage>(m=>{
   if(m.role==='user')return [{role:'user',content:m.text}];
   if(m.role==='tool')return m.results.map(r=>({role:'tool',tool_call_id:r.callId,content:r.output}));
   const text=m.parts.map(p=>p.type==='text'?p.text:'').join('');
   const reasoning=m.parts.map(p=>p.type==='reasoning'?p.text:'').join('');
   const calls=m.parts.flatMap(p=>p.type==='tool-call'?[{type:'function' as const,id:p.callId,function:{name:p.name,arguments:JSON.stringify(p.args)}}]:[]);
   return [{role:'assistant',content:text||null,...(calls.length?{tool_calls:calls,responseItems:encrypted.get(calls[0].id),...(reasoning?{reasoning_content:reasoning}:{})}:{})}];
 });
}
class HttpFailure extends Error { constructor(readonly status:number){super(`模型接口返回 HTTP ${status}`)} }
class ContextFailure extends Error {
 constructor(){super('模型上下文过长，请缩短问题或另开会话 / Context too long. Shorten the question or start another chat.')}
}
export function agentBudget(){
  return {left:studyTokenBudget(),last:lastAgentCall(),available:agentOutputLimit()};
}
export type AgentBudget=ReturnType<typeof agentBudget>;
export function outputLimit(budget:AgentBudget,final:boolean,requested:number,calls:number){
  const {left,last,available}=budget;
  if(!final&&last&&calls>0)throw new RuntimeError(429,'model_run_budget','保留最后一次回答额度 / Reserved final call');
  if(available<256)throw new RuntimeError(429,'model_budget_exhausted','可用输出额度不足 256 tokens，请在 UTC 零点后重试 / Output quota exhausted');
  return Math.min(available,final||left<=4096?left:left-4096,requested);
}
export function accountUsage(record:AgentRecord,id:string|undefined,baseUrl:string,u:ReturnType<typeof modelTokenUsage>,usage?:CacheStats){
  const model=record.model;
  if(u.inputTokens==null||u.outputTokens==null){record.input=record.output=null;delete record.cost;delete record.flashCeiling;}
  else if(record.input!=null&&record.output!=null){record.input+=u.inputTokens;record.output+=u.outputTokens;
    const route=chosenRoute(id),rates=route?route.price:studyRates(model,id);
    // Official Flash only. Use the published peak, no-cache ceiling,
    // never assume a reseller's price. Expire the estimate unless reviewed.
    if(route?.personal&&/^https:\/\/api\.deepseek\.com(?:\/v1)?\/?$/.test(baseUrl)&&['deepseek-flash','deepseek-v4-flash'].includes(model)&&Date.now()<Date.UTC(2027,0,1))record.flashCeiling=(record.input*2+record.output*8)/1e6;
    const observed=usage?.prompt_cache_hit_tokens??usage?.input_tokens_details?.cached_tokens??usage?.prompt_tokens_details?.cached_tokens;
    if(observed!=null&&Number.isSafeInteger(observed)&&observed>=0&&observed<=u.inputTokens&&(record.calls===1||record.cachedInput!=null))
      record.cachedInput=(record.cachedInput??0)+observed;
    else delete record.cachedInput;
    const cached=observed??(rates?.input===rates?.cached?0:undefined);
    if(rates&&cached!=null&&Number.isSafeInteger(cached)&&cached>=0&&cached<=u.inputTokens&&(record.calls===1||record.cost!=null))record.cost=(record.cost??0)+((u.inputTokens-cached)*rates.input+cached*rates.cached+u.outputTokens*rates.output)/1e6;
    else delete record.cost;}
}

type CacheStats={prompt_cache_hit_tokens?:number;input_tokens_details?:{cached_tokens?:number};prompt_tokens_details?:{cached_tokens?:number}};
type Dispatch=<T>(input:{body:string;maxOutputTokens:number;final:boolean;signal:AbortSignal},
  run:(response:Response,finish:(usage:unknown)=>void)=>Promise<T>)=>Promise<T>;
type WorkerClient={baseUrl:string;budget:()=>AgentBudget;dispatch:Dispatch;emit:NonNullable<StudyOutput['emit']>;effort?:StudyOutput['effort']};
export function agentClient(settings:Settings,record:AgentRecord,guard:()=>void,worker?:WorkerClient):ModelClient{
 const replay=new Map<string,Record<string,unknown>[]>();
 let plain=false,retries=0,rejectedBytes=0;
 return {model:record.model,keepsReasoning:'turn',async *stream(request:ModelRequest,signal= new AbortController().signal):AsyncGenerator<ModelChunk>{
   const role=activeStudyRole();
   const cfg=worker?{baseUrl:worker.baseUrl,model:record.model}:resolveModelSettings(settings),base=endpointUrl(cfg.baseUrl),protocol=modelProtocol(base,cfg.model);
   const send=worker?.emit??role!.emit!;
   const issue=async()=>{
     guard();signal.throwIfAborted();
     if(!worker)assertModelDestination(cfg.baseUrl);
     const final=request.toolChoice==='none';
     const limit=outputLimit(worker?.budget()??agentBudget(),final,request.maxOutputTokens??8192,record.calls);
     const tools=plain||request.toolChoice==='none'?[]:request.tools.map(t=>({type:'function',function:{name:t.name,description:t.description,parameters:t.inputSchema}}));
     const messages:ModelMessage[]=[{role:'system',content:request.system+(plain?'\n当前接口不支持工具。只能普通对话，无法核对实时数据，不得编造。':'')},...messagesOf(request.messages,replay)];
     const raw=modelRequestBody(protocol,cfg.model,messages,limit,tools,undefined,worker?worker.effort:role!.effort);
     Reflect.deleteProperty(raw,'response_format');Reflect.deleteProperty(raw,'parallel_tool_calls');
     const body=JSON.stringify({...raw,stream:true,...(new URL(base).hostname==='api.openai.com'?{prompt_cache_key:'ck:'+record.sessionId,...(protocol==='responses'&&(raw as any).reasoning?{reasoning:{...(raw as any).reasoning,summary:'auto'}}:{})}:{}),...(protocol==='responses'?{max_output_tokens:limit,include:['reasoning.encrypted_content']}:{stream_options:{include_usage:true}})});
     // Re-check the actual serialized request, including provider-specific replay items.
     if(rejectedBytes && Buffer.byteLength(body)>=rejectedBytes)throw new ContextFailure();
     const recovering=!!rejectedBytes;
     rejectedBytes=0;
     const local:Dispatch=async(_,run)=>governedModelCall({protocol,body,maxOutputTokens:limit,signal},async lease=>{
       guard();const live=resolveModelSettings(settings);
       if(live.baseUrl!==cfg.baseUrl||live.model!==cfg.model||live.model!==record.model||process.env.COINK_AI_ENABLED==='0')throw new Error('模型配置变化或已暂停');
       const key=modelApiKey(live);record.calls++;
       const response=await fetch(modelRequestUrl(base,protocol),{method:'POST',body,signal:lease.signal??signal,redirect:'manual',headers:{'Content-Type':'application/json',...(key?{Authorization:'Bearer '+key}:{})}});
       if(!response.ok)lease.finish('http-error',undefined,response.status);
       return run(response,usage=>lease.finish('completed',modelTokenUsage({usage},protocol),response.status));
     });
     return (worker?.dispatch??local)({body,maxOutputTokens:limit,final,signal},async(response,finish)=>{
       if(!response.ok){record.input=record.output=null;delete record.cost;delete record.flashCeiling;const err=await responseText(response,32000).catch(()=>'');
         if([400,413,422].includes(response.status)&&/context[_ -](?:length[_ -]exceeded|window[_ -]exceeded|limit[_ -]exceeded)|maximum context length|context (?:window|length).{0,60}(?:exceed|too (?:large|long))|input_too_long|too many input tokens/i.test(err)){
           if(!recovering)rejectedBytes=Buffer.byteLength(body);
           replay.clear();
           throw new ContextFailure();
         }
         if(tools.length&&[400,422].includes(response.status)&&/(?:tools?|function.call(?:ing)?).{0,80}(?:unsupported|not supported|not allowed|unavailable)|(?:unsupported|does not support).{0,80}(?:tools?|function.call)/i.test(err))throw new HttpFailure(422);
         throw new HttpFailure(response.status===422?400:response.status);
       }
       const sse=response.headers.get('content-type')?.includes('text/event-stream');
       const payload=sse?await readStudyStream(response,protocol,'lead',delta=>{guard();if(delta.channel==='summary'&&!record.external)record.publicSummary=((record.publicSummary??'')+delta.text).slice(0,12000);if(delta.channel==='answer')record.firstMs??=Date.now()-record.at;send(delta)},true):JSON.parse(await responseText(response,4000000));
       const u=modelTokenUsage(payload,protocol);finish(payload.usage);
       if(!worker) accountUsage(record,role!.id,cfg.baseUrl,u,payload.usage);
       return {payload,u,sse};
     });
   };
   try{
     const {payload,u,sse}=await issue().catch(err=>{
       if(err instanceof HttpFailure&&err.status===422&&!plain&&record.calls===1){plain=true;record.warnings.push('当前模型接口不支持原生工具，仅可对话 / Chat only');return issue()}
       throw err;
     });
     const chat=payload.choices?.[0],msg=chat?.message,output=Array.isArray(payload.output)?payload.output:[];
     const text=msg?.content??output.flatMap((i:any)=>i.type==='message'?i.content:[]).map((v:any)=>v.text??'').join('');
     const calls=msg?.tool_calls?.length?msg.tool_calls:msg?.function_call?[{function:msg.function_call}]:output.filter((i:any)=>i.type==='function_call').map((i:any)=>({id:i.call_id,function:i}));
     if(!chat&&!['completed','incomplete'].includes(payload.status)||typeof text!=='string'||text.length>256000||!Array.isArray(calls)||calls.length>64)throw Error();
     if(msg?.reasoning_content&&calls.length)yield {type:'reasoning',text:msg.reasoning_content};
     if(text){if(!sse){record.firstMs??=Date.now()-record.at;for(let i=0;i<text.length;i+=16000)send({role:'lead',channel:'answer',text:text.slice(i,i+16000)})}yield {type:'text',text};}
     const reason=chat?.finish_reason;
     const incomplete=payload.incomplete_details?.reason;
     const filtered=reason==='content_filter'||incomplete==='content_filter';
     const truncated=reason==='length'||(payload.status==='incomplete'&&(!incomplete||incomplete==='max_output_tokens'));
     const unexpected=(reason!=null&&!['length','stop','tool_calls','function_call'].includes(reason))
       ||(payload.status!=null&&!['completed','incomplete'].includes(payload.status))
       ||(payload.status==='incomplete'&&!truncated);
     if(filtered||unexpected){
       yield {type:'finish',reason:filtered?'content-filter':'error',usage:{inputTokens:u.inputTokens??0,outputTokens:u.outputTokens??0}};
       return;
     }
     if(!truncated){const ids=new Set<string>();for(const c of calls){
       const id=c.id||crypto.randomUUID();if(typeof id!=='string'||ids.has(id)||!c.function?.name)throw Error();ids.add(id);
       if(output.length)replay.set(id,output);
       let args;try{args=JSON.parse(c.function.arguments||'{}')}catch{args=null}
       yield {type:'tool-call',callId:id,name:c.function.name,args};
     }}
     yield {type:'finish',reason:truncated?'length':calls.length?'tool-calls':'stop',usage:{inputTokens:u.inputTokens??0,outputTokens:u.outputTokens??0}};
   }catch(e){if(signal.aborted)return;
     if(e instanceof ContextFailure){yield {type:'error',error:{kind:'context',retryable:false,message:e.message}};return}
     const http=e instanceof HttpFailure?e.status:0;
     yield {type:'error',error:{kind:http===429?'rate_limited':http===401||http===403?'auth':'provider',retryable:[429,503].includes(http)&&retries++<2,message:e instanceof HttpFailure||e instanceof RuntimeError?e.message:'模型响应未完整返回，未自动重复扣费 / Model response interrupted'}};
   }
 }};
}
