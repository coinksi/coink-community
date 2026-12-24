import test, {after} from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdtempSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {investigate} from '../agent.ts';
import type {ResearchRuntime} from '../../contracts/edition.ts';
import {createResearchWorker} from '../runtime-server.ts';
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
