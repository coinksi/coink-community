import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createLocalRuntime} from '../../server/deep-runtime.ts';
import type {Store} from '../../server/store.ts';
import {conditionMet,reportConditionSchema} from '../../shared/automation-policy.ts';
import type {AutomationJob} from '../../shared/runtime.ts';
import {inspectionScope} from '../../shared/study-inspection.ts';

test('remote market callbacks transmit only the inspection identity and cutoff',()=>{
  const required={requestId:crypto.randomUUID(),snapshotId:crypto.randomUUID(),observed:3000,to:2000,event:true,market:{base:'BTC'}};
  const full={...required,market:{...required.market,quote:'USDT'},question:'private',facts:['x'.repeat(60000)]};
  const scoped=inspectionScope(full);
  assert.deepEqual(scoped,required);
  assert.ok(JSON.stringify(scoped).length*100<JSON.stringify(full).length);
});

test('scheduled observations miss without calling the model and resume at the next occurrence',async()=>{
  const now=Math.floor(Date.now()/1000);
  for(const metric of reportConditionSchema.shape.metric.options){
    const condition={metric,comparison:'gte' as const,threshold:1};
    assert.equal(conditionMet(condition,1),true);
    assert.equal(conditionMet({...condition,comparison:'lte'},2),false);
    const job:AutomationJob={id:crypto.randomUUID(),name:'test',action:'market_report',symbol:'BTCUSDT',prompt:'',interval:'1h',
      condition,hostedConfirmedAt:now,enabled:true,schedule:{type:'interval',value:'PT15M',timezone:'UTC'},
      createdAt:now,updatedAt:now,nextRunAt:now,lastRunAt:null,revision:1};
    const store={path:crypto.randomUUID(),data:{automations:[job],automationRuns:[],notifications:[],settings:{provider:'local'}},save(){}} as unknown as Store;
    let value=0;
    const runtime=createLocalRuntime(store,undefined,{reports:{enabled:()=>true,market:async()=>assert.fail(),
      observe:async(symbol,field)=>{assert.equal(symbol,job.symbol);assert.equal(field,metric);return {value,at:Date.now()}}}});
    const missed=await runtime.executeJob(job,'schedule',now);
    assert.equal(missed.status,'skipped');
    assert.equal(missed.observation?.value,0);
    assert.ok(job.nextRunAt!>now);
    assert.equal(store.data.notifications.length,0);
    value=2;
    const matched=await runtime.executeJob(job,'manual');
    assert.equal(matched.observation?.value,2);
    assert.equal(matched.errorCode,'research_model_required');
    job.condition={...condition,oncePerMatch:true};
    job.conditionLatched=true;
    const duplicate=await runtime.executeJob(job,'schedule',now);
    assert.equal(duplicate.status,'skipped');
    assert.match(duplicate.error!,/条件持续满足/);
    assert.equal((await runtime.executeJob(job,'manual')).errorCode,'research_model_required');
    assert.ok(job.conditionLatched);
    value=0;
    assert.equal((await runtime.executeJob(job,'schedule',now)).status,'skipped');
    assert.equal(job.conditionLatched,undefined);
    value=2;
    assert.equal((await runtime.executeJob(job,'schedule',now)).errorCode,'research_model_required');
    assert.equal(job.conditionLatched,undefined);
  }
});
