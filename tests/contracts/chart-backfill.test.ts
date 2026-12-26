import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chartPages} from '../../third-party/liquidity-mapper-fast/src/app/candle-pages.ts';
import {fetchCandles} from '../../third-party/liquidity-mapper-fast/src/shared/history.ts';

const mirror = 'https://example.org/chart';
const native = 'https://fapi.binance.com/fapi/v1/klines';
const end = Date.UTC(2026, 11, 25, 12);
const query = '?symbol=BTCUSDT&interval=1m&endTime='+end+'&limit=502';
const url = native+query;

test('recent futures pages prefer the exchange and keep trading volume', async context => {
  context.mock.timers.enable({apis:['Date'], now:end+60000});
  const calls:string[] = [];
  const data = Array.from({length:502}, (_,i) => {
    const t = end-(501-i)*60000;
    return [t,'50000','50100','49900','50050','12',t+59999,'600000',20,'8','400000','0'];
  });
  const get = chartPages(async address => {
    calls.push(address);
    return data;
  },mirror);
  const bars = await fetchCandles('binance:BTCUSDT',60000,end-500*60000,end,get,undefined,12,{pageSize:1500,buy:true});
  assert.ok(bars.length>=500);
  assert.deepEqual(bars[0]?.slice(1),[50000,50100,49900,50050,12,1,8,20,600000,400000]);
  assert.deepEqual(calls,[url]);
});

test('exchange refusals stop the read, transient failures fall back to the same market',async context=>{
  context.mock.timers.enable({apis:['Date'], now:end+60000});
  for (const status of [401,403,451,418,429,503]) {
    const calls:string[]=[];
    const failure=Object.assign(Error('exchange'),{status});
    const get=chartPages(async address=>{
      calls.push(address);
      if (address===url) throw failure;
      return [[end,1,2,1,1,4,end+59999,4,1,1,1,0]];
    },mirror);
    if ([401,403,451].includes(status)) {
      await assert.rejects(get(url),e=>e===failure);
      assert.deepEqual(calls,[url]);
    } else {
      assert.equal((await get(url) as unknown[]).length,1);
      assert.deepEqual(calls,[url,mirror+query]);
    }
  }
});

test('only recent pages with a usable time range enter the page cache',async context=>{
  const week = 7*86400000;
  context.mock.timers.enable({apis:['Date'], now:end+week});
  const calls:string[]=[];
  const read = chartPages(async address=>{
    calls.push(address);
    return [[end,1,2,1,1,4,end+59999,4,1,1,1,0]];
  },mirror);
  await assert.rejects(read(url,{signal:AbortSignal.abort()}),{name:'AbortError'});
  await read(url);
  assert.deepEqual(calls,[url]);
  context.mock.timers.tick(1);
  await read(url);
  assert.equal(calls.at(-1),url);
  for (const value of ['NaN','not-a-time',String(Number.MAX_SAFE_INTEGER+60000)]) {
    const invalid = url.replace(String(end),value);
    await read(invalid);
    assert.equal(calls.at(-1),invalid);
  }
});
