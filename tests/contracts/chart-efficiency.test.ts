import assert from 'node:assert/strict';
import {test} from 'node:test';
import {HistoryBatch} from '../../third-party/liquidity-mapper-fast/src/app/history-batch.ts';
import {ViewportHistory} from '../../third-party/liquidity-mapper-fast/src/app/viewport-history.ts';
import {createStatePolling} from '../../src/state-polling.ts';

const minute=60000;
test('batch display reads share transport, renew once, and cancel before dispatch',async context=>{
  let requests=0;
  const display=new AbortController();
  const batch=new HistoryBatch('BTC','https://example.test/layers',async expired=>({
    uid:'alice',ticket:expired?'new':'old',origin:'https://example.test',ticketExpires:Date.now()+60000,
  }),display.signal);
  context.mock.method(globalThis,'fetch',async (_url:string,init:RequestInit)=>{
    requests++;
    assert.equal(init.credentials,'omit');
    assert.equal(init.method,'POST');
    if(requests===1)return new Response(null,{status:401});
    assert.equal(new Headers(init.headers).get('authorization'),'Bearer new');
    const {pages}=JSON.parse(String(init.body));
    return Response.json(pages.map(({kind}:{kind:string})=>({version:'v1',rows:[kind]})));
  });
  const kinds=['prints','flow','absorption','liquidations'];
  const read=(kind:string)=>batch.read({kind,from:minute,to:2*minute});
  assert.deepEqual(await Promise.all(kinds.map(read)),kinds.map(k=>[k]));
  assert.equal(requests,2);
  display.abort();
  await assert.rejects(read('depth'),{name:'AbortError'});
  assert.equal(requests,2);
});

test('only missing markets are requested, every second and live price survives stitching',async()=>{
  const view=new ViewportHistory('BTC');
  const end=Math.floor(Date.now()/minute)*minute;
  const from=end-minute;
  const local={id:'live',t0:from,buy:new Float32Array(120),sell:new Float32Array(120)};
  const tail={id:'both',t0:end,buy:new Float32Array([3000000]),sell:new Float32Array([42]),px:new Float32Array([50400])};
  Object.assign(view,{range:async(kind:string,start:number,stop:number,filter:unknown)=>{
    assert.deepEqual([kind,start,stop,filter],['flow',from,end,{ids:['both']}]);
    const seconds=Array.from({length:60},(_,i)=>[i,i+1,i+2,50000+i]);
    return [[from,{data:[{id:'both',seconds}]}]];
  }});
  const frame=await view.flow({from,to:end+minute,instruments:[local,tail]},['live','both']);
  assert.equal(frame.instruments[0],local);
  const item=frame.instruments[1]!;
  for(let i=0;i<60;i++)assert.deepEqual([item.buy[i],item.sell[i],item.px![i]],[i+1,i+2,50000+i]);
  assert.deepEqual([item.buy[60],item.sell[60],item.px![60]],[3000000,42,50400]);
});

test('healthy state stream suppresses activity reads, disconnect resumes reconciliation',async t=>{
  t.mock.timers.enable({apis:['Date','setTimeout'],now:1800000000000});
  let reads=0;
  const poll=createStatePolling({intervalMs:30000,visible:()=>true,online:()=>true,identity:()=>1,read:async()=>++reads,accept(){}});
  await poll.start();poll.listening(true);
  for(let i=0;i<18;i++){poll.activity();t.mock.timers.tick(30000);await Promise.resolve();}
  assert.equal(reads,1);
  await poll.refresh();assert.equal(reads,2);
  poll.listening(false);await new Promise(resolve=>setImmediate(resolve));
  assert.equal(reads,3);poll.stop();
});
