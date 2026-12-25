import {test} from 'node:test';
import assert from 'node:assert/strict';
import {missingCopies,projectTranscript} from '../../shared/research-copy.ts';
import type {Session} from '../../shared/types.ts';

test('history projects plain text only and excludes entire mixed or scoped conversations',()=>{
  const id=crypto.randomUUID();
  const agent={status:'completed',sessionId:id,tools:[],evidence:[{data:'private'}]};
  const source={id,title:'Example',updatedAt:2,messages:[{role:'user',content:'question',createdAt:1},
    {role:'assistant',content:'answer',createdAt:2,agent}]} as unknown as Session;
  const row=projectTranscript(source)!;
  assert.equal(row.messages.length,2);
  assert.deepEqual(row.messages[1],{role:'assistant',content:'answer',createdAt:2});
  for(const patch of [{tools:[{name:'query_data_source'}]},{external:true},{offer:{}},{sessionId:crypto.randomUUID()},{status:'partial'}]){
    const other=structuredClone(source);
    Object.assign(other.messages[1].agent!,patch);
    assert.equal(projectTranscript(other),undefined);
  }
  source.messages[0].contextBoundary='scoped-instructions-v1';
  assert.equal(projectTranscript(source),undefined);
});

test('copy sync returns only missing standard answers in the current session scope',()=>{
  const id=crypto.randomUUID();
  function answer(at:number,patch:Record<string,unknown>={}){
    return {role:'assistant',content:'standard',agent:{at,status:'completed',requestId:crypto.randomUUID(),
      sessionId:id,symbol:'BTCUSDT',interval:'1h',model:'test',tools:[],evidence:[],...patch}};
  }
  const first=answer(1),second=answer(2);
  const rows=[{id,messages:[first,second,answer(3,{sessionId:crypto.randomUUID()}),answer(4,{external:true}),
    answer(5,{tools:[{name:'query_data_source'}]}),answer(6,{status:'partial'}),second]}] as unknown as Session[];
  assert.deepEqual(missingCopies(rows,[]).map(x=>x.at),[2,1]);
  assert.deepEqual(missingCopies(rows,[second.agent.requestId]).map(x=>x.at),[1]);
  assert.deepEqual(missingCopies(rows,Array.from({length:50},()=>crypto.randomUUID())),[]);
});
