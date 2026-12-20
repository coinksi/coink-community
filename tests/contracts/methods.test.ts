import assert from 'node:assert/strict';
import test from 'node:test';
import { researchMethod } from '../../shared/method-calculation.ts';
import { valueArea } from '../../shared/profile-methods.ts';
import { summarizeChartTrades } from '../../shared/order-flow-sample.ts';
import { computeIndicators } from '../../shared/indicators.ts';
import type {MarketData} from '../../shared/types.ts';

function fixture(): MarketData {
  const start=1735689600;
  const candles=Array.from({length:96},(_,i)=>{
    const price=i<72?100:115;
    return {time:start+i*3600,open:price,high:price+2,low:price-1,close:price+1,volume:1};
  });
  return {symbol:'BTCUSDT',source:'binance',isDemo:false,interval:'1h',updatedAt:start+96*3600,
    ticker:{price:116,high:117,low:99,volume:96,change:15},indicators:computeIndicators(candles),candles};
}

test('TPO compares aligned periods; an open candle cannot change acceptance',()=>{
  const market=fixture();
  const initial=researchMethod(market,'拍卖市场理论');
  assert.equal(initial.values.state,'上方接受候选');
  assert.equal(initial.values.migration,'上移');
  market.candles.push({time:market.updatedAt,open:120,high:500,low:10,close:15,volume:100});
  assert.deepEqual(researchMethod(market,'拍卖市场理论'),initial);
  market.candles.splice(-21,1);
  assert.equal(researchMethod(market,'市场轮廓').status,'unavailable');
});
test('value area includes both equal neighbors; volume never inferred from OHLC',()=>{
  assert.deepEqual(valueArea([2,3,2],1,1),{val:1,vah:4,poc:2.5,total:7,covered:1});
  const m=fixture(),ms=m.updatedAt*1000;
  assert.equal(researchMethod(m,'成交量分布').status,'unavailable');
  m.orderFlow=summarizeChartTrades([101,102,103].map((price,i)=>({price,quantity:i===2?8:1,timeMs:ms-1000+i,id:String(i+1),side:'buy'})),m.symbol,'BTC','binance',ms,ms);
  const v=researchMethod(m,'成交量分布');
  assert.equal(v.values.total,10);
  assert.ok(Number(v.values.poc)>102.9);
  m.symbol='ETHUSDT';
  assert.equal(researchMethod(m,'成交量分布').status,'unavailable');
});
test('AVWAP uses exact anchor, HLC3 and actual volume; zero weighting remains unknown',()=>{
  const m=fixture(),last=m.candles.at(-1)!;
  last.volume=3; last.close=112; last.low=111;
  const anchorTime=m.candles.at(-2)!.time;
  assert.equal(researchMethod(m,'锚定VWAP',{anchorTime}).values.avwap,((117+114+116)/3+117+111+112)/4);
  assert.equal(researchMethod(m,'锚定VWAP',{anchorTime:anchorTime+1}).status,'unavailable');
  last.volume=0;
  assert.equal(researchMethod(m,'锚定VWAP',{anchorTime:last.time}).status,'unavailable');
  assert.equal(researchMethod(fixture(),'波动率与市场状态').values.currentPct,0);
});
test('Ichimoku cloud is displaced; Donchian channels exclude the observation bar',()=>{
  const m=fixture();
  const cloud=researchMethod(m,'一目均衡表');
  assert.equal(cloud.values.spanB,100.5);
  assert.equal(cloud.values.tenkan,115.5);
  const last=m.candles.at(-1)!;
  last.close=last.high=180;
  const channel=researchMethod(m,'海龟与唐奇安');
  assert.equal(channel.values.high55,117);
  assert.equal(channel.values.state55,'上破');
  m.candles=m.candles.slice(-77);
  assert.equal(researchMethod(m,'一目均衡表').status,'unavailable');
});
test('comparison validates the full aligned sample and distinguishes partial evidence from sector ranking',()=>{
  const m=fixture(),method='相对强弱与板块轮动';
  const sample=(symbol:string,slope:number)=>({source:'fixture',symbol,quote:'USDT',interval:m.interval,
    closes:m.candles.slice(-21).map((b,i):[number,number]=>[b.time,100+i*slope])});
  const benchmark=sample('ETHUSDT',1),peer=sample('SOLUSDT',-1);
  assert.equal(researchMethod(m,method,{benchmark}).status,'partial');
  assert.equal(researchMethod(m,method,{benchmark,peers:[peer]}).values.rank,1);
  peer.closes[15][0]++;
  assert.equal(researchMethod(m,method,{benchmark,peers:[peer]}).status,'unavailable');
  assert.equal(researchMethod(m,method,{benchmark:sample('BTC/USDT',1)}).status,'unavailable');
});
test('option skew uses signed matched delta and refuses duplicated or expired points',()=>{
  const m=fixture(),method='期权波动率与偏度',t=m.updatedAt*1000;
  const options={source:'fixture',base:'BTC',observedAtMs:t,expiryMs:t+86400000,points:[
    {type:'call' as const,strike:125,delta:.26,iv:.55},{type:'put' as const,strike:99,delta:-.24,iv:.62}]};
  assert.ok(Math.abs(Number(researchMethod(m,method,{options}).values.riskReversalPp)+7)<1e-8);
  assert.equal(researchMethod(m,method,{options:{...options,expiryMs:t}}).status,'unavailable');
  assert.equal(researchMethod(m,method,{options:{...options,observedAtMs:t+1}}).status,'unavailable');
  options.points.push(options.points[0]);
  assert.equal(researchMethod(m,method,{options}).status,'unavailable');
});
test('on-chain flow and cost require matching units and equally spaced observations',()=>{
  const m=fixture(),method='链上成本与资金行为';
  const chain={source:'fixture',asset:'BTC',quote:'USDT',rows:[0,1,2].map(i=>({timeMs:(m.updatedAt-3600*(2-i))*1000,
    realizedPrice:100+i,inflow:20*i,outflow:10}))};
  const study=researchMethod(m,method,{chain});
  assert.equal(study.values.netFlow,30);
  assert.equal(study.values.cumulativeNetFlow,30);
  assert.equal(researchMethod(m,method,{chain:{...chain,quote:'USD'}}).status,'unavailable');
  chain.rows[1].timeMs++;
  assert.equal(researchMethod(m,method,{chain}).status,'unavailable');
});
