import type { MarketData } from '../shared/types.ts';
import type { ExternalMethodInput, MethodStudy } from '../shared/research-methods.ts';
import type { Derivatives } from '../shared/derivatives.ts';
import { continuousClosedCandles } from '../shared/market-observation.ts';
import { profileStudy } from './profile-methods.ts';

const fmt = (n:number)=>Number(n.toPrecision(8));
const volatility = (values:number[])=>{
  const mean=values.reduce((a,b)=>a+b,0)/values.length;
  return Math.sqrt(values.reduce((sum,v)=>sum+(v-mean)**2,0)/(values.length-1))*100;
};
// Pure calculation: browser panels and REST/MCP use exactly the same frozen inputs.
export function researchMethod(market: MarketData, method: string, options: ExternalMethodInput & { derivatives?: Derivatives } = {}): MethodStudy {
  const bars = continuousClosedCandles(market), last = bars.at(-1);
  const result: MethodStudy = {
    method, status:'unavailable', values:{}, evidence:[], limitations:[], levels:[],
    window:{ symbol:market.symbol,source:market.source,interval:market.interval,from:bars[0]?.time??market.updatedAt,to:last?.time??market.updatedAt,capturedAt:market.updatedAt },
  };
  function fail(reason:string){ result.limitations.push(reason); return result; }
  if (market.isDemo || market.source==='demo') return fail('演示行情不作为正式研究依据。');
  if (!last || bars.some(b=>!(b.low>0 && b.high>=Math.max(b.open,b.close) && b.low<=Math.min(b.open,b.close) && Number.isFinite(b.high) && b.volume>=0 && Number.isFinite(b.volume))))
    return fail('缺少有效且连续的已收盘行情。');
  if (method==='市场轮廓' || method==='拍卖市场理论' || method==='成交量分布') return profileStudy(market,bars,result);
  if (method==='锚定VWAP') {
    const anchor=options.anchorTime;
    const sample=bars.slice(-50);
    const start=anchor===undefined ? sample.reduce((best,b)=>b.low<=best.low?b:best) : bars.find(b=>b.time===anchor);
    if (!start) return fail('锚点必须是当前连续已收盘样本中的实际开盘时间（UTC 秒）。');
    let volume=0, weighted=0, records=0;
    for(const bar of bars.slice(bars.indexOf(start))) {
      volume+=bar.volume;
      weighted+=(bar.high+bar.low+bar.close)/3*bar.volume;
      records++;
    }
    if (!(volume>0) || !Number.isFinite(weighted/volume)) return fail('锚点之后缺少有效成交量。');
    const avwap=weighted/volume;
    result.window.from=start.time;
    result.values={anchorTime:start.time,records,volume,avwap,close:last.close,deviationPct:(last.close/avwap-1)*100};
    result.levels=[{label:'AVWAP',time:last.time,price:avwap}];
    result.evidence=[`${anchor===undefined?'最近最多 50 根最低价的最后一次出现':'指定锚点'} ${new Date(start.time*1000).toISOString()}，至末根已收盘共 ${records} 根；AVWAP ${fmt(avwap)}，收盘偏离 ${fmt((last.close/avwap-1)*100)}%。`];
    result.limitations=['按已收盘 HLC3 × 成交量加权，不是逐笔成交均价；默认锚点为回看选定，不是当时已知的信号。'];
  } else if (method==='波动率与市场状态') {
    if(bars.length<41) return fail('至少需要 41 根连续已收盘 K 线。');
    const sample=bars.slice(-41), returns=sample.slice(1).map((bar,i)=>Math.log(bar.close/sample[i].close));
    const current=volatility(returns.slice(20)), prior=volatility(returns.slice(0,20));
    const ratio=prior>0 ? current/prior : null;
    const state=ratio===null?'基准波动为零，不能比较':ratio>=1.25?'波动扩张':ratio<=.8?'波动收缩':'波动相近';
    result.window.from=sample[0].time;
    result.values={priorPct:prior,currentPct:current,ratio,state};
    result.evidence=[`每周期对数收益样本标准差：前 20 期 ${fmt(prior)}%，后 20 期 ${fmt(current)}%，${state}。`];
    result.limitations=['未年化，前后窗口标准差比值 ≥ 1.25 为扩张、≤ 0.8 为收缩；波动大小不代表涨跌方向。'];
  } else if(method==='合约持仓与杠杆结构'||method==='现货与永续基差') {
    const derivatives=options.derivatives, id=market.symbol.replace('/','');
    const identity=market.market;
    if(!derivatives || !identity || identity.type!=='spot' || identity.quote!=='USDT' || identity.base+'USDT'!==id || derivatives.symbol!==id || derivatives.market!=='USDT-linear-perpetual')
      return fail('需要相同标的的 USDT 现货和线性永续快照，不能用其他报价币或合约倍数替代。');
    const venue=derivatives.venues.find(v=>v.venue===market.source && v.instrument===(v.venue==='binance'?id:identity.base+'-USDT-SWAP'));
    if(!venue) return fail('同交易所的永续观测不可用。');
    const near=(time:number)=>Number.isFinite(time)&&Math.abs(market.updatedAt*1000-time)<=30000;
    if(method==='现货与永续基差') {
      const mark=venue.markPrice, spotTime=market.ticker.observedAtMs, spot=market.ticker.price;
      if(!mark || !spotTime || !near(spotTime) || !near(Date.parse(mark.observedAt)) || Math.abs(spotTime-Date.parse(mark.observedAt))>30000 || !(spot>0) || !(mark.value>0) || mark.unit!=='USDT')
        return fail('现货成交价与永续标记价须有可核对时间，且相差不超过 30 秒。');
      const basis=mark.value-spot, basisPct=basis/spot*100;
      result.window.from=Math.min(spotTime,Date.parse(mark.observedAt))/1000;
      result.window.to=Math.max(spotTime,Date.parse(mark.observedAt))/1000;
      result.values={spot,spotTime,mark:mark.value,markAt:mark.observedAt,basis,basisPct};
      result.evidence=[`${venue.venue} 永续标记 ${mark.value} USDT − 现货成交 ${spot} USDT = ${fmt(basis)} USDT（${fmt(basisPct)}%），两者时间差 ${Math.abs(spotTime-Date.parse(mark.observedAt))} 毫秒。`];
      result.limitations=['这是标记价相对现货成交价的快照，非可成交价差、年化套利收益或资金费率。'];
    } else {
      const oi=venue.openInterest, rate=venue.fundingRate;
      if (!oi || !near(Date.parse(oi.observedAt)) || !Number.isFinite(oi.value) || oi.value<0) return fail('缺少同一合约 30 秒内的有效持仓量。');
      const ok=rate && near(Date.parse(rate.observedAt)) && Math.abs(Date.parse(rate.observedAt)-Date.parse(oi.observedAt))<=30000 && Number.isFinite(rate.value);
      result.window.from=result.window.to=Date.parse(oi.observedAt)/1000;
      result.values={instrument:venue.instrument,openInterest:oi.value,unit:oi.unit,observedAt:oi.observedAt,fundingRate:ok?rate.value:null,fundingAt:ok?rate.observedAt:null,periodHours:venue.fundingInterval?.hours??null};
      result.evidence=[`${venue.venue} ${venue.instrument} 持仓量 ${oi.value} ${oi.unit}（${oi.observedAt}）。`,ok ? `${venue.fundingRateBasis==='exchange-last-rate'?'最近费率':'预估费率'} ${fmt(rate.value*100)}%/结算周期，${venue.fundingInterval?.hours??'未知'} 小时。`:'同期资金费率缺失，不以零替代。'];
      result.limitations=['单点持仓量不代表增仓，也不能识别多空开平、实际杠杆倍数或强平因果。'];
      if(!ok) return {...result,status:'partial'};
    }
  } else return fail('此方法未接入。');
  result.status='available';
  return result;
}
