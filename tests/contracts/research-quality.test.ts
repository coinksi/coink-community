import test from 'node:test';
import assert from 'node:assert/strict';
import {BinanceLiquidations} from '../../third-party/liquidity-mapper-fast/src/shared/venues.ts';
import {bucketFlow} from '../../shared/study-window.ts';
import {candleWindow,commonWindow,flowScope,qualityOf,reviewClaims,reviewPacket,compareFolds} from '../../packages/ai-research/financial-review.ts';
import type {StudyData} from '../../shared/market-study.ts';

test('review scopes evidence to the table cell, instrument, venue and currency',()=>{
  const source=(id:string)=>({tool:'get_candles',payload:{
    instrument:{id:'binance:BTCUSDT',base:'BTC',quote:'USDT',kind:id==='e1'?'perpetual':'spot'},
    candles:[[1000,10,12,id==='e1'?9:8,10,1]]}});
  const table='| 市场 | 最低价 (USDT) | 最高价 | 来源 |\n| --- | --- | --- | --- |\n| 币安 BTC 永续 | 9 | 12 | [e1] |';
  assert.deepEqual(reviewClaims(table,source),[]);
  for(const bad of ['现货','OKX 永续','ETH 永续']){
    assert.ok(reviewClaims(table.replace('永续',bad),source).length);
  }
  assert.ok(reviewClaims(table.replace('USDT','USDC'),source).length);
  assert.ok(reviewClaims(table.replace('9','8 [e2]'),source).length);
  assert.ok(reviewClaims('币安现货最低价 9 [e1] [e2]',source).length);
  assert.ok(reviewClaims('现货最低价 8。永续最低价 9 [e1]',source).length);
  assert.ok(reviewClaims('现货最低价 8 [e2]，未来上涨 46% [e2]',source).length);
  assert.ok(reviewClaims('快讯直接导致价格跳涨 [e1]',source).length);
  assert.ok(reviewClaims('UTC 08:20 北京时间 17:20',source).length);
});

test('matching quote cannot validate another table value or a disjoint flow window',()=>{
  const quote=()=>({tool:'get_quote',payload:{price:123,unit:'USDT'}});
  for(const label of ['First observation','Price','观测价','Quote']){
    assert.deepEqual(reviewClaims(label+' 123 USDT [e1]',quote),[]);
    assert.ok(reviewClaims(label+' 124 USDT [e1]',quote).length);
    assert.ok(reviewClaims(label+' 123 USD [e1]',quote).length);
  }
  const table='市场 | 现价 | 来源\n--- | --- | ---\nBTC | 123 USDT | [e1]';
  assert.deepEqual(reviewClaims(table,quote),[]);
  assert.ok(reviewClaims(table.replace('123','130'),quote).length);
  const flows=(id:string)=>({tool:'get_order_flow',payload:{scope:{full:true,from:id==='e1'?0:20,to:40}}});
  assert.ok(reviewClaims('主动买盘主导 [e1] [e2]',flows).length);
});

test('review keeps early references, discloses excerpts and reports each out-of-sample comparison',()=>{
  const rows=Array.from({length:35},(_,i)=>({id:'e'+(i+1),tool:'get_candles',payload:'a'.repeat(4000),provenance:{source:'exchange'}}));
  const packet=reviewPacket('early [e1], end [e35]',rows);
  assert.deepEqual(packet.slice(0,2).map(row=>row.id),['e1','e35']);
  assert.equal(packet.length,35);
  assert.ok(packet.every(row=>row.excerpt));
  assert.equal(compareFolds({factorModel:{}})?.coverage,'missing');
  assert.equal(compareFolds({factorModel:{walkForward:[1,2,3,4].map(rmse=>({rmse,baselineRmse:3}))}})?.betterFolds,2);
});

test('only confirmed liquidation quantity and average execution price count',()=>{
  const feed=new BinanceLiquidations();
  const amounts:number[]=[];
  feed.onLiquidation=row=>amounts.push(row.notionalUsd);
  const send=(z:string,ap:string)=>feed.onMessage(JSON.stringify({data:{e:'forceOrder',
    o:{s:'BTCUSDT',T:Date.now(),S:'SELL',X:'EXPIRED',p:'49000',q:'10',ap,z}}}));
  send('0','0');
  send('0','49000');
  send('1','0');
  send('0.5','48000');
  assert.deepEqual(amounts,[24000]);
});

test('a partial bucket distinguishes additional observations from confirmed turnover',()=>{
  const bins=bucketFlow({t0:0,buy:[1,3000000],sell:[0,0]} as unknown as Parameters<typeof bucketFlow>[0],
    {spans:[[0,1000]],recovered:[]} as Parameters<typeof bucketFlow>[1],{from:0,to:2000}).bins;
  const data={from:0,to:2000,venues:[{market:{id:'a'},bins}]} as unknown as StudyData;
  const scope=flowScope(data,'a')!;
  assert.equal(scope.coveredMs,1000);
  assert.equal(scope.confirmed?.buy,1);
  assert.equal(scope.observedOutside?.buy,3000000);
  const overlap=commonWindow({...scope,fullyCoveredBins:[[0,1000]]},{...scope,fullyCoveredBins:[[1000,2000]]});
  assert.equal(overlap.confirmedAtLeastMs,0);
  assert.equal(overlap.full,false);
});

test('a direction or amount mismatch cannot pass because the citation is present',()=>{
  const source=()=>({tool:'get_order_flow',payload:{scope:{unit:'USD',full:true,confirmed:{buy:3200000,sell:200000}}}});
  assert.deepEqual(reviewClaims('净买入 300 万美元 [e1]',source),[]);
  assert.ok(reviewClaims('净卖出 300 万美元 [e1]',source).length);
  assert.ok(reviewClaims('净买入 $8.2M [e1]',source).length);
  assert.ok(reviewClaims('净买入 300 万 USDT [e1]',source).length);
  assert.ok(reviewClaims('净买入 300 万 [e1]',source).length);
  assert.ok(reviewClaims('资金流主导 [e1]',()=>({tool:'get_news_archive',payload:{untrusted:[{}]}})).length);
});

test('check interior and terminal gaps, allow an unclosed final candle',()=>{
  const bars=candleWindow([[1000,1,1,1,1,1],[3000,1,1,1,1,1]],1000,1000,5500);
  assert.deepEqual(bars.gaps,[[2000,3000],[4000,5000]]);
  assert.equal(bars.coverage,'partial');
  assert.equal(candleWindow([[1000,1,1,1,1,1]],1000,1000,2999).coverage,'full');
});

test('an existing reference cannot certify another instrument, an invented high, or a missing source',()=>{
  assert.equal(qualityOf({coverage:'partial sample: sources unavailable',untrusted:[]}),'missing');
  assert.equal(qualityOf({coverage:'partial sample: sources unavailable',untrusted:[{}]}),'partial');
  const quote=()=>({tool:'get_candles',payload:{instrument:{kind:'perpetual'},candles:[[1000,10,11,9,10,1]]}});
  assert.deepEqual(reviewClaims('永续最高价 11 USDT [e1]',quote),[]);
  assert.ok(reviewClaims('现货最高价 11 USDT [e1]',quote).length);
  assert.ok(reviewClaims('永续最高价 999 USDT [e1]',quote).length);
  assert.ok(reviewClaims('UTC 04:00 北京时间 10:00 [e1]',quote).length);
  assert.ok(reviewClaims('净流入 500 万美元 [e1]',()=>({tool:'get_news',payload:{untrusted:[]}})).length);
  assert.ok(reviewClaims('主动买盘主导 [e1]',()=>({tool:'get_order_flow',payload:{coverage:'partial'}})).length);
});
