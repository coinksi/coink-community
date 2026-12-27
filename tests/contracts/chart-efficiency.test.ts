import assert from 'node:assert/strict';
import {test} from 'node:test';
import {setImmediate as nextTurn} from 'node:timers/promises';
import {HistoryBatch} from '../../third-party/liquidity-mapper-fast/src/app/history-batch.ts';
import {ViewportHistory} from '../../third-party/liquidity-mapper-fast/src/app/viewport-history.ts';
import {createStatePolling} from '../../src/state-polling.ts';

import {FootprintRecorder, type FootprintMinuteRow} from '../../third-party/liquidity-mapper-fast/src/shared/footprint.ts';
import {flowRows} from '../../third-party/liquidity-mapper-fast/src/app/measures/model.ts';
import {stripBars} from '../../third-party/liquidity-mapper-fast/src/app/measures/volume-strip.ts';

const minute=60000;
test('size panel joins 59 closed minutes with the live minute even with footprint cells hidden',async context=>{
  const end=1800000000000, inst='binance:BTCUSDT';
  context.mock.timers.enable({apis:['Date'],now:end+15000});
  const view=new ViewportHistory('BTC');
  const row=(t:number):FootprintMinuteRow=>({inst,t,step:1,bins:[],
    stats:{buyN:1,sellN:0,buy:[10,0,0,0,0,0,0,0],sell:Array(8).fill(0),v:2,big:[]},
    sum:{buy:10,sell:0,buyCoin:0.0002,sellCoin:0,lo:50000,hi:50000,counted:true}});
  const start=end-59*minute;
  Object.assign(view,{range:async(kind:string,from:number)=>{
    assert.equal(kind,'sizes');assert.equal(from,start);
    return Array.from({length:59},(_,i)=>[start+i*minute,{data:[row(start+i*minute)]}]);
  }});
  const live=new FootprintRecorder({load:()=>[{...row(end),bins:[[50000,10,0,1,0]]}],save(){},close(){}});
  const history=await view.sizeHistory([inst],[1,60]);
  const sizes=live.sizes([inst],[1,60],[],[...history,row(end),row(start)]);
  assert.deepEqual(sizes.windows.map(w=>[w.seen,w.stats,w.buy[0]]),[[1,1,10],[60,60,600]]);
  assert.equal(live.sizes([inst],[60]).windows[0]!.seen,1);
  const local=live.queryMany([inst],start,end+minute,minute,1,[],undefined,false,true);
  const bars=await view.footprints(local,inst,minute,start,end+minute,1,[],undefined,false,true);
  assert.equal(bars.bars.length,60);
});

test('only completed bars can use exchange volume to cover a display gap',()=>{
  const start=1800000000000, now=start+90000;
  const rows=flowRows([],start,now,minute,now);
  const bars=stripBars([[start,10,10,10,10,5],[start+minute,10,10,10,10,4]],minute,rows,start,now,start,now,
    ()=>({x:1,w:1}),()=>undefined,false,false,true);
  assert.deepEqual(bars.map(bar=>bar.source),['candle','gap']);
  assert.equal(bars[0]!.buy+bars[0]!.sell,50);
});

test('batch display reads share transport and renew once',async context=>{
  context.mock.timers.enable({apis:['Date','setTimeout'],now:1800000000000});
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
  const result=Promise.all(kinds.map(read));
  context.mock.timers.tick(12);
  assert.deepEqual(await result,kinds.map(k=>[k]));
  assert.equal(requests,2);
});

const grant={uid:'alice',ticket:'sample',origin:'https://example.test',ticketExpires:1800000060000};
const slice={kind:'prints',from:minute,to:2*minute};

test('leaving a viewport detaches from a pending grant without waiting for renewal',async context=>{
  context.mock.timers.enable({apis:['Date'],now:1800000000000});
  const renewal=Promise.withResolvers<typeof grant>();
  const view=new ViewportHistory('BTC');
  Object.assign(view,{ticket:()=>renewal.promise});
  const result=view.prints([],Date.now()-minute,Date.now());
  const canceled=assert.rejects(result,{name:'AbortError'});
  view.cancel();
  const detached=await Promise.race([canceled.then(()=>true),nextTurn(false)]);
  renewal.resolve(grant);
  assert.equal(detached,true);
});

for (const stage of ['queued','renewing','downloading']) test('cancel history while '+stage,async context=>{
  context.mock.timers.enable({apis:['Date','setTimeout'],now:1800000000000});
  const display=new AbortController();
  const ticket=Promise.withResolvers<typeof grant>();
  const response=Promise.withResolvers<Response>();
  const fetch=context.mock.method(globalThis,'fetch',()=>response.promise);
  const batch=new HistoryBatch('BTC','https://example.test/layers',()=>ticket.promise,display.signal);
  const reads=Array.from({length:25},()=>batch.read(slice));
  if(stage!=='queued')context.mock.timers.tick(12);
  if(stage==='downloading')ticket.resolve(grant);
  await nextTurn();
  display.abort();
  reads.push(batch.read(slice));
  const canceled=Promise.all(reads.map(read=>assert.rejects(read,{name:'AbortError'})));
  const detached=await Promise.race([canceled.then(()=>true),nextTurn(false)]);
  ticket.resolve(grant);
  response.resolve(new Response(null,{status:204}));
  context.mock.timers.tick(200);
  await nextTurn();
  assert.equal(fetch.mock.callCount(),stage==='downloading'?2:0);
  assert.equal(detached,true);
});

test('a malformed page cannot publish a prefix of a display response',async context=>{
  context.mock.timers.enable({apis:['Date','setTimeout'],now:1800000000000});
  context.mock.method(globalThis,'fetch',async()=>Response.json([
    {version:'v1',rows:[1]}, {version:'v2',rows:null},
  ]));
  const batch=new HistoryBatch('BTC','https://example.test/layers',async()=>grant,new AbortController().signal);
  const results=Promise.allSettled([batch.read(slice),batch.read({...slice,kind:'depth'})]);
  context.mock.timers.tick(12);
  assert.deepEqual((await results).map(r=>r.status),['rejected','rejected']);
});

test('only missing markets are requested, every second and live price survives stitching',async context=>{
  context.mock.timers.enable({apis:['Date'],now:1800000000000});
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
