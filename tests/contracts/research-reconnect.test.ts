import {test} from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {once} from 'node:events';
import {mountInspection} from '../../server/study-bridge.ts';
import {pendingInspections,activeInspections} from '../../packages/ai-research/reconnect.ts';
import type {MarketStudy} from '../../shared/market-study.ts';

test('reopened page only answers live inspection jobs for its own market and workspace once',async()=>{
  const app=express();
  app.use(express.json());
  let owner='first';
  const inspect=mountInspection(app,()=>owner);
  const server=app.listen(0,'127.0.0.1');
  await once(server,'listening');
  const address=server.address();
  const controller=new AbortController();
  try{
    assert.ok(address && typeof address!=='string');
    const requestId=crypto.randomUUID();
    const study={requestId,snapshotId:crypto.randomUUID(),market:{base:'BTC'},observed:500} as MarketStudy;
    const task={from:100,to:400,tool:'inspect' as const,market:'BTCUSDT',tf:'1h',offset:0,take:1};
    const run=()=>inspect(study,task,controller.signal,()=>{});
    const pending=run();
    const jobs=inspect.waiting(requestId);
    const page={rows:[{from:150,to:250,v:[10]}],more:false,total:1,gaps:[]};
    const send=async()=>fetch('http://127.0.0.1:'+address.port+'/api/study/'+requestId+'/read',{
      method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({challenge:jobs[0],page}),
    });
    assert.deepEqual(pendingInspections(jobs,'BTC/USDT'),jobs);
    assert.deepEqual(pendingInspections(jobs,'BTCCUSDT'),[]);
    assert.deepEqual(pendingInspections([{...jobs[0],cut:399}],'BTCUSDT'),[]);
    assert.deepEqual(activeInspections(jobs,[{...jobs[0],cut:499}]),[]);
    assert.deepEqual(inspect.waiting(crypto.randomUUID()),[]);
    owner='second';
    assert.deepEqual(inspect.waiting(requestId),[]);
    assert.equal((await send()).status,409);
    owner='first';
    assert.deepEqual(activeInspections(jobs,inspect.waiting(requestId)),jobs);
    assert.equal((await send()).status,200);
    assert.deepEqual(await pending,page);
    assert.deepEqual(inspect.waiting(requestId),[]);
    assert.equal((await send()).status,409);
    const cancelled=run();
    controller.abort();
    await cancelled;
    assert.deepEqual(inspect.waiting(requestId),[]);
  }finally{controller.abort();server.close();}
});
