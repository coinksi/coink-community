import assert from 'node:assert/strict';
import {test} from 'node:test';
import {chartPages} from '../../third-party/liquidity-mapper-fast/src/app/candle-pages.ts';
import {topPrints} from '../../third-party/liquidity-mapper-fast/src/app/prints.ts';

test('coalesce exact-market chart pages, strip credentials and respect access refusals',async()=>{
  const end=Math.floor(Date.now()/60000)*60000;
  const address='https://fapi.binance.com/fapi/v1/klines?symbol=BTCUSDT&interval=1m&endTime='+end+'&limit=120';
  const mirror='https://chart.example/klines';
  const calls:string[]=[];
  const read=chartPages(async(url,init)=>{
    calls.push(url);
    assert.equal(init?.headers,undefined);
    return [[end,1,2,1,1,4,end+59999,4,1,1,1,0]];
  },mirror);
  await Promise.all([read(address,{headers:{authorization:'private'}}),read(address)]);
  assert.deepEqual(calls,[mirror+'?'+address.split('?')[1]]);
  const other=address.replace('BTCUSDT','SOLUSDT');
  await read(other);
  assert.equal(calls[1],other);
  const refused=chartPages(async url=>{assert.ok(url.startsWith(mirror));throw Object.assign(Error(),{status:451});},mirror);
  await assert.rejects(refused(address),{status:451});
});

test('screen density preserves separated price/time cells and the largest order',()=>{
  const items=Array.from({length:101},(_,t)=>({t,price:t===0?95:10,usd:t+1}));
  const drawn=topPrints(items,0,100,0,100,40);
  assert.equal(drawn.length,40);
  assert.equal(drawn[0],items[0]);
  assert.equal(drawn.at(-1),items[100]);
});
