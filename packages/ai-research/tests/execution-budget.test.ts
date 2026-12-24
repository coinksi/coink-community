import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {investigate} from '../agent.ts';
import type {ResearchRuntime} from '../../contracts/edition.ts';
import {createResearchWorker} from '../runtime-server.ts';
import {withModelTenant} from '../../../server/model-governance.ts';
import {withRouting,type ModelRoute} from '../../../server/model-routing.ts';
import {reviewTurn} from '../../../server/model.ts';
import {agentInput,type AgentRecord} from '../../../shared/agent.ts';
import {executionBudget, type ResearchProfile} from '../execution-budget.ts';

const root = mkdtempSync(join(tmpdir(),'coink-budget-'));
process.env.DATA_DIR = root;
process.env.COINK_STUDY_LIMITS = JSON.stringify({synthetic:{contextWindow:128000}});
delete process.env.COINK_AGENT_STEPS;
after(()=>rmSync(root,{recursive:true,force:true}));

test('legacy requests use standard settings and lower server ceilings always win',()=>{
  assert.equal(executionBudget().modelCalls,25);
  assert.equal(executionBudget('deep',12,'45').modelCalls,13);
  assert.equal(executionBudget('deep',30,'9').steps,9);
  assert.deepEqual(executionBudget('quick',60,'120'),{
    steps:12,toolLimit:40,parallelism:4,timeMs:300000,reserveMs:60000,modelCalls:13,
  });
  assert.equal(executionBudget('deep').timeMs,900000);
  assert.equal(executionBudget('deep').toolLimit,200);
});

async function run(profile: ResearchProfile | undefined, batch: number, stepLimit?:number, runtime?:ResearchRuntime, prior?:AgentRecord) {
  const now = Date.now();
  const saved = globalThis.fetch;
  let asked = 0;
  globalThis.fetch = async (_,options) => {
    const body = JSON.parse(String(options?.body));
    if (prior) {
      assert.match(String(options?.body),/retained-first-observation/);
      assert.doesNotMatch(String(options?.body),/restricted-observation/);
    }
    const collecting = Boolean(body.tools?.length);
    const message = collecting ? {tool_calls:Array.from({length:batch},()=>({
      type:'function', id:randomUUID(), function:{name:'get_candles',arguments:JSON.stringify({tf:'1h',limit:++asked})}
    }))} : {content:'Final answer'};
    return Response.json({choices:[{finish_reason:collecting?'tool_calls':'stop',message}],
      usage:{prompt_tokens:150,completion_tokens:20,total_tokens:170}});
  };
  const noop = ()=>{};
  try {
    return await investigate({
      runtime,stepLimit, input:agentInput.parse({version:4,language:'zh',market:'BTCUSDT',tf:'1h',zone:'UTC',
        selectedMethod:false,freeOnly:true,observed:now,preferences:{profile}}),
      question:'Compare candles',runId:randomUUID(),signal:new AbortController().signal,
      session:{id:prior?.sessionId??randomUUID(),title:'test',method:'订单流',symbol:'BTCUSDT',interval:'1h',createdAt:now,updatedAt:now,
        messages:prior?[
          {id:randomUUID(),role:'user',content:'Original question',createdAt:now},
          {id:randomUUID(),role:'assistant',content:'retained-first-observation',agent:prior,createdAt:now},
          {id:randomUUID(),role:'user',content:'Private question',createdAt:now},
          {id:randomUUID(),role:'assistant',content:'restricted-observation',agent:{...prior,requestId:randomUUID(),external:true},createdAt:now},
        ]:[]},
      settings:{provider:'openai-compatible',model:'synthetic',baseUrl:'http://127.0.0.1:12345/v1',apiKey:'synthetic',riskPercent:1,accountBalance:100,theme:'dark'},
      wire:{},guard:noop,authorizeChart:noop,send:noop,progress:noop,directory:()=>[],querySource:async()=>({}),sources:()=>({}),
      freeze:async()=>({data:{market:{id:'BTCUSDT',quote:'USDT'},price:128,series:[{tf:'1h',bars:[[now-7200000,128,130,120,125,1]]}],observed:now,received:now}}),
    } as unknown as Parameters<typeof investigate>[0]);
  } finally {
    globalThis.fetch = saved;
  }
}

test('standard reaches step 24, including successful tool 41, and keeps a final answer call',async()=>{
  const {agent,content} = await run(undefined,2);
  assert.equal(agent.calls,25);
  assert.equal(agent.tools.length,48);
  assert.equal(agent.tools[40].state,'ok');
  assert.equal(content,'Final answer');
});

test('tool and edition limits stop execution and preserve the answer',async()=>{
  const capped = await run('quick',2);
  assert.equal(capped.agent.calls,13);
  assert.equal(capped.agent.tools.length,24);
  assert.equal(capped.content,'Final answer');
  const quick = await run('quick',4);
  assert.equal(quick.agent.stopReason,'tool-limit');
  assert.equal(quick.agent.tools.length,40);
  assert.equal(quick.agent.calls,11);
  const limited = await run('deep',1,12);
  assert.equal(limited.agent.calls,13);
  assert.equal(limited.content,'Final answer');
});

test('remote transport runs the real tool loop, keeps credentials local and reuses an idle worker', async()=>{
  let worker=createResearchWorker();
  const runtime:ResearchRuntime=async(seconds,signal,work)=>{
    assert.equal(seconds,300);
    return work(async message=>{
      const wire=JSON.stringify(message);
      assert.doesNotMatch(wire,/apiKey|127[.]0[.]0[.]1|accountBalance|restricted-observation|Private question/);
      const result=await worker(JSON.parse(wire));
      return result && JSON.parse(JSON.stringify(result));
    },signal);
  };
  let first:AgentRecord|undefined;
  for (const batch of [2,4]) {
    const {agent,content}=await run('quick',batch,3,runtime);
    first??=agent;
    assert.equal(agent.calls,4);
    assert.equal(agent.tools.filter(t=>t.state==='ok').length,batch*3);
    assert.equal(agent.output,80);
    assert.equal(content,'Final answer');
  }
  worker=createResearchWorker();
  const followup=await run('quick',1,2,runtime,first);
  assert.equal(followup.agent.sessionId,first?.sessionId);
  assert.equal(followup.content,'Final answer');
});

test('worker dispatch keeps prompts and tool replay local across 60 steps and the final answer',async()=>{
  let permits=0,received=0,bytes=0;
  const worker=createResearchWorker(undefined,async(url,body,signal)=>{
    assert.equal(url,'https://model.example/v1/chat/completions');
    assert.equal(Buffer.byteLength(body),bytes);
    assert.equal(permits,received+1);
    return fetch(url,{body,signal});
  });
  const runtime:ResearchRuntime=async(_,signal,work)=>work(async packet=>{
    const batch=await worker(structuredClone(packet) as Parameters<typeof worker>[0]);
    if(!batch)return;
    assert.doesNotMatch(JSON.stringify(batch.requests),/"messages"|"system"|"tool_calls"|"chunks"/);
    for(const {action} of batch.requests){
      if(action.op==='dispatch'){permits++;bytes=action.inputBytes}
      if(action.op==='usage')received++;
    }
    return structuredClone(batch);
  },signal,()=> 'https://model.example/v1');
  const result=await withModelTenant(randomUUID(),()=>run('deep',1,60,runtime));
  assert.equal(result.content,'Final answer');
  assert.equal(result.agent.calls,61);
  assert.equal(result.agent.output,1220);
  assert.equal(permits,61);
  assert.equal(received,61);
});

test('an invalid worker receipt or interrupted stream never causes a second dispatch',async()=>{
  for(const failure of ['receipt','network','unsupported','size']){
    let sent=0;
    const worker=createResearchWorker(undefined,failure==='unsupported'?undefined:async()=>{
      sent++;
      if(failure==='network')throw Error('disconnected');
      return Response.json({choices:[{message:{content:'Ok'}}]});
    });
    const runtime:ResearchRuntime=async(_,signal,work)=>work(async packet=>{
      const batch=await worker(packet as Parameters<typeof worker>[0]);
      for(const {action} of batch?.requests??[]){
        if(action.op==='usage')action.id=randomUUID();
        if(action.op==='dispatch'&&failure==='size')action.inputBytes=-1;
      }
      return batch;
    },signal,()=> 'https://model.example/v1');
    await assert.rejects(withModelTenant(randomUUID(),()=>run('quick',1,2,runtime)));
    assert.equal(sent,failure==='network'||failure==='receipt'?1:0);
  }
});

test('structured model requests use the selected transport inside the original admission',async()=>{
  const userId=randomUUID(),events:string[]=[];
  const route:ModelRoute={id:'default',model:'synthetic',baseUrl:'https://model.example/v1',personal:false,key:()=>'',
    transport:async(_,execute)=>execute(async(url,body)=>{
      events.push('sent');
      assert.equal(url,'https://model.example/v1/chat/completions');
      assert.equal(JSON.parse(body).model,route.model);
      return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'checked'}}],
        usage:{prompt_tokens:17,completion_tokens:3,total_tokens:20}});
    })};
  const value=await withModelTenant(userId,()=>withRouting({userId,selected:()=>route,choices:()=>[route],
    limits:()=>({daily:10,monthly:30}),start:()=>events.push('reserved'),finish:r=>events.push(r.outcome)},
    ()=>reviewTurn({provider:'openai-compatible',baseUrl:route.baseUrl,model:route.model,apiKey:'',accountBalance:1,riskPercent:1,theme:'dark'},
      'review','synthetic example',AbortSignal.timeout(5000),()=>{},total=>assert.equal(total,20))));
  assert.equal(value,'checked');
  assert.deepEqual(events,['reserved','sent','completed']);
});

test('a structured worker uses one supplied permit and reports the exact UTF-8 size',async()=>{
  const userId=randomUUID(),events:string[]=[];
  const route:ModelRoute={id:'default',model:'synthetic',baseUrl:'https://model.example/v1',personal:false,key:()=>'',
    transport:async(signal,execute,size)=>{
      assert.equal(size?.protocol,'chat-completions');
      return execute(async(_url,body)=>{
        assert.equal(size?.inputBytes,Buffer.byteLength(body));
        assert.equal(size?.maxOutputTokens,JSON.parse(body).max_tokens);
        events.push('sent');
        return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'checked'}}],
          usage:{prompt_tokens:15,completion_tokens:3,total_tokens:18}});
      },{signal,receipt:{id:randomUUID()},finish(outcome,usage){events.push(outcome);assert.equal(usage?.totalTokens,18)}});
    }};
  await withModelTenant(userId,()=>withRouting({userId,selected:()=>route,choices:()=>[route],
    limits:()=>({daily:10,monthly:30}),start:()=>assert.fail('duplicate admission'),finish:()=>assert.fail('duplicate receipt')},
    ()=>reviewTurn({provider:'openai-compatible',baseUrl:route.baseUrl,model:route.model,apiKey:'',accountBalance:1,riskPercent:1,theme:'dark'},
      'review','中文',AbortSignal.timeout(5000),()=>{},total=>assert.equal(total,18))));
  assert.deepEqual(events,['sent','completed']);
});
