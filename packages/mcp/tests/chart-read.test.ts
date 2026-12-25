import {test} from 'node:test';
import assert from 'node:assert/strict';
import {chartRead} from '../chart-read.ts';

test('chart snapshot grants are bounded, scoped, single-use and contain public bars only',async()=>{
  const scope={view:'current' as const,source:'binance',marketType:'Spot',symbol:'BTCUSDT',exchangeSymbol:'BTCUSDT',interval:'1h',capturedAt:100,secret:true};
  const bars=Array.from({length:150},(_,time)=>({time,open:1,high:2,low:1,close:2,volume:1,premium:true}));
  let valid=true,clock=0;
  const read=()=>chartRead(scope,bars,()=>valid,()=>clock);
  const tool=read();
  bars[30].open=3;
  const result=JSON.parse((await tool.execute()).content[0].text);
  assert.equal(result.secret,undefined);
  assert.equal(result.rows.length,120);
  assert.deepEqual(result.rows[0],[30,1,2,1,2,1]);
  await assert.rejects(tool.execute());
  const expired=read();clock=60000;
  await assert.rejects(expired.execute());
  const revoked=read();valid=false;
  await assert.rejects(revoked.execute());
});
