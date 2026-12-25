import {test} from 'node:test';
import assert from 'node:assert/strict';
import {missingCopies} from '../../shared/research-copy.ts';
import type {Session} from '../../shared/types.ts';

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
