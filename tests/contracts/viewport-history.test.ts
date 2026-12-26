import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {chartPages} from '../../third-party/liquidity-mapper-fast/src/app/candle-pages.ts';
import {topPrints} from '../../third-party/liquidity-mapper-fast/src/app/prints.ts';

const end=Date.UTC(2026,11,25,12);
const address='https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1m&endTime='+end+'&limit=120';
const mirror='https://chart.example/klines';
const rows=[[end,1,2,1,1,4,end+59999,4,1,1,1,0]];

test('coalesce exact-market chart pages, strip credentials and respect access refusals',async context=>{
  context.mock.timers.enable({apis:['Date'],now:end});
  const calls:string[]=[];
  const read=chartPages(async(url,init)=>{
    calls.push(url);
    assert.equal(init?.headers,undefined);
    return rows;
  },mirror);
  await Promise.all([read(address,{headers:{authorization:'private'}}),read(address)]);
  assert.deepEqual(calls,[mirror+'?'+address.split('?')[1]]);
  const other=address.replace('BTCUSDT','SOLUSDT');
  await read(other);
  assert.equal(calls[1],other);
  const refused=chartPages(async url=>{assert.ok(url.startsWith(mirror));throw Object.assign(Error(),{status:451});},mirror);
  await assert.rejects(refused(address),{status:451});
});

for (const first of [true,false]) test('cancel only the '+(first?'initial':'joining')+' chart reader',async context=>{
  context.mock.timers.enable({apis:['Date'],now:end});
  const request=Promise.withResolvers<typeof rows>();
  const calls:string[]=[];
  const read=chartPages(async (url,init)=>{
    calls.push(url);
    if (url===address) return [];
    init?.signal?.addEventListener('abort',()=>request.reject(init.signal?.reason),{once:true});
    return request.promise;
  },mirror);
  const controller=new AbortController();
  const initial=read(address,first ? {signal:controller.signal} : undefined);
  const joining=read(address,first ? undefined : {signal:controller.signal});
  const reason=Error('viewport closed');
  const canceled=first ? initial : joining;
  const active=first ? joining : initial;
  const rejected=assert.rejects(canceled,error=>error===reason);
  await nextTurn();
  controller.abort(reason);
  const detached=await Promise.race([rejected.then(()=>true),nextTurn(false)]);
  request.resolve(rows);
  assert.equal(detached,true);
  assert.deepEqual(await active,rows);
  assert.deepEqual(calls,[mirror+'?'+address.split('?')[1]]);
});

test('last reader cancels transport and a later read starts a fresh page',async context=>{
  context.mock.timers.enable({apis:['Date'],now:end});
  const signals:AbortSignal[]=[];
  const read=chartPages(async (_url,init)=>{
    const signal=init!.signal!;
    signals.push(signal);
    if (signals.length>1) return rows;
    return new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}));
  },mirror);
  const a=new AbortController(), b=new AbortController();
  const canceled=[a,b].map(c=>assert.rejects(read(address,{signal:c.signal}),{name:'AbortError'}));
  await nextTurn();
  a.abort();
  assert.equal(signals[0].aborted,false);
  b.abort();
  await Promise.all(canceled);
  assert.equal(signals[0].aborted,true);
  assert.deepEqual(await read(address),rows);
  assert.equal(signals.length,2);
});

test('screen density preserves separated price/time cells and the largest order',()=>{
  const items=Array.from({length:101},(_,t)=>({t,price:t===0?95:10,usd:t+1}));
  const drawn=topPrints(items,0,100,0,100,40);
  assert.equal(drawn.length,40);
  assert.equal(drawn[0],items[0]);
  assert.equal(drawn.at(-1),items[100]);
});
