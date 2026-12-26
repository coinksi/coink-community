import {test} from 'node:test';
import assert from 'node:assert/strict';
import {withChartBackup} from '../../third-party/liquidity-mapper-fast/src/app/coink-history-status.ts';
import {fetchCandles} from '../../third-party/liquidity-mapper-fast/src/shared/history.ts';

const backup = 'https://example.org/chart';
const primary = 'https://fapi.binance.com/fapi/v1/klines';
const url = primary+'?symbol=BTCUSDT&interval=1m&endTime=1798245409270&limit=502';

test('limited native futures history fills the chart with the same market and keeps volume', async () => {
  const calls:string[] = [];
  const end = 1798245360000;
  const data = Array.from({length:502}, (_,i) => {
    const t = end-(501-i)*60000;
    return [t,'50000','50100','49900','50050','12',t+59999,'600000',20,'8','400000','0'];
  });
  const get = withChartBackup(async address => {
    calls.push(address);
    if (address.startsWith(primary)) throw Object.assign(Error(),{status:429});
    return data;
  },backup);
  const bars = await fetchCandles('binance:BTCUSDT',60000,end-500*60000,end,get,undefined,12,{pageSize:1500,buy:true});
  assert.ok(bars.length>=500);
  assert.deepEqual(bars[0]?.slice(1),[50000,50100,49900,50050,12,1,8,20,600000,400000]);
  assert.equal(calls[1],calls[0]?.replace(primary,backup));
  await get(url);
  assert.deepEqual(calls.map(u=>new URL(u).hostname),['fapi.binance.com','example.org','example.org']);
});

test('preserve refusals, caller cancellation and other markets',async()=>{
  for (const status of [403,451,418,429,503]) {
    const calls:string[]=[];
    const original=Object.assign(Error('primary'),{status});
    const get=withChartBackup(async address=>{
      calls.push(address);
      throw address.startsWith(primary)?original:Error('backup');
    },backup);
    await assert.rejects(get(url),e=>e===original);
    assert.equal(calls.length,[403,451].includes(status)?1:2);
    await assert.rejects(get(url,{signal:AbortSignal.abort()}),{name:'AbortError'});
    await assert.rejects(get(url.replace('BTCUSDT','SOLUSDT')));
    assert.equal(calls.at(-1),url.replace('BTCUSDT','SOLUSDT'));
  }
});
