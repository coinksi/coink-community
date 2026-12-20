import type { MarketData, Candle } from '../shared/types.ts';
import { methodInputSchema, type ExternalMethodInput, type MethodStudy } from '../shared/research-methods.ts';
import { splitMarketSymbol } from '../shared/market-symbol.ts';
import { continuousClosedCandles } from '../shared/market-observation.ts';

const fmt=(v:number)=>Number(v.toPrecision(7));
const key=(symbol:string)=>symbol.replace('/','').toUpperCase();
export function chartBenchmark(reference?:MarketData):ExternalMethodInput['benchmark'] {
  if (!reference || reference.isDemo || !reference.market) return;
  return {symbol:reference.symbol,quote:reference.market.quote,interval:reference.interval,source:reference.source,
    closes:continuousClosedCandles(reference).slice(-21).map(b=>[b.time,b.close])};
}

// Input is external evidence, never model-supplied market data or a live server feed.
export function externalStudy(market:MarketData,bars:Candle[],result:MethodStudy,input:ExternalMethodInput):MethodStudy {
  const fail=(reason:string)=>{result.limitations.unshift(reason);return result;};
  const identity=market.market??splitMarketSymbol(market.symbol);
  if(!identity || key(identity.base+identity.quote)!==key(market.symbol))return fail('标的及报价币身份不明。');
  const parsed=methodInputSchema.safeParse(input);
  if(!parsed.success)return fail('样本无效：请按目录要求核对时间、数量、单位及来源。');
  const data=parsed.data;
  result.limitations.push('补充样本由调用方或图表提供，来源标签未经服务端核验。');
  if(result.method==='相对强弱与板块轮动') {
    const benchmark=data.benchmark,peers=data.peers??[];
    if (!benchmark || bars.length<21) return fail('需要主标的及基准各 21 根已收盘价。');
    const sample=bars.slice(-21),last=sample[20];
    const seen=new Set([key(market.symbol)]);
    const aligned=[];
    const returns=(p:number[])=>({before:(p[10]/p[0]-1)*100,after:(p[20]/p[10]-1)*100});
    for(const row of [benchmark,...peers]) {
      const id=key(row.symbol),prices=row.closes.slice(-21);
      if (seen.has(id) || row.quote.toUpperCase()!==identity.quote || row.interval!==market.interval ||
        (row.symbol.includes('/') && row.symbol.split('/')[1].toUpperCase()!==identity.quote) ||
        row.closes.some(([t],i)=>i>0&&row.closes[i-1][0]>=t) || prices.some(([t],i)=>t!==sample[i].time))
        return fail(`${row.symbol} 重复或时间、报价币、周期不一致，无法可靠排名。`);
      seen.add(id);
      aligned.push({symbol:row.symbol,source:row.source,...returns(prices.map(p=>p[1]))});
    }
    const [base,...others]=aligned;
    const own={symbol:market.symbol,source:market.source,...returns(sample.map(b=>b.close))};
    const group=[own,...others].sort((a,b)=>b.after-a.after);
    const rank=(row:ReturnType<typeof returns>,field:'before'|'after')=>1+group.filter(other=>other[field]>row[field]).length;
    result.window.from=sample[0].time;result.window.to=last.time;
    result.values={benchmark:base.symbol,source:base.source,returnPct:own.after,benchmarkPct:base.after,
      excessPp:own.after-base.after,priorExcessPp:own.before-base.before,peers:others.length,
      priorRank:others.length?rank(own,'before'):null,rank:others.length?rank(own,'after'):null};
    result.evidence.push(`基准 ${base.symbol}（${base.source}），前后两个 10 期收益 ${fmt(base.before)}% → ${fmt(base.after)}%。`);
    for(const row of group) result.evidence.push(`${row.symbol}（${row.source}），收益 ${fmt(row.before)}% → ${fmt(row.after)}%，超额 ${fmt(row.before-base.before)} → ${fmt(row.after-base.after)} 个百分点。${others.length?`排名 ${rank(row,'before')} → ${rank(row,'after')}。`:''}`);
    result.limitations.push(others.length?'仅比较所给样本，基准不入排名，同收益并列。相对收益变化不等同于实际资金流动。':'没有板块样本，只能报告相对基准收益，不能判断板块轮动。');
    result.status=others.length?'available':'partial';
    return result;
  }
  if(result.method==='期权波动率与偏度') {
    const options=data.options,cutoff=market.updatedAt*1000;
    if(!options || options.base.toUpperCase()!==identity.base) return fail('缺少同标的、同一到期日的期权样本。');
    const {observedAtMs,expiryMs,points,source}=options;
    if (observedAtMs>cutoff || cutoff-observedAtMs>86400000 || expiryMs<=cutoff)
      return fail('快照晚于研究时点、已超过 24 小时或合约已到期。');
    const seen=new Set<string>();
    for (const p of points) {
      const id=`${p.type}:${p.strike}`;
      if(seen.has(id) || (p.type==='call'?p.delta<=0:p.delta>=0))return fail('同到期同类型行权价重复，或 Delta 符号与期权类型冲突。');
      seen.add(id);
    }
    const nearest=(target:number,range:number)=>points.filter(p=>Math.abs(p.delta-target)<=range+1e-10)
      .sort((a,b)=>Math.abs(a.delta-target)-Math.abs(b.delta-target)||a.strike-b.strike)[0];
    const call=nearest(.25,.05),put=nearest(-.25,.05);
    if (!call || !put || call.strike<=put.strike) return fail('需要可核对的近 25Δ 看涨和看跌报价，且看涨行权价高于看跌行权价。');
    const atmCall=nearest(.5,.1),atmPut=nearest(-.5,.1);
    const rrPp=(call.iv-put.iv)*100;
    result.window.from=result.window.to=observedAtMs/1000;
    result.values={source,observedAtMs,expiryMs,callIv:call.iv,putIv:put.iv,callDelta:call.delta,putDelta:put.delta,
      callStrike:call.strike,putStrike:put.strike,riskReversalPp:rrPp,near50CallIv:atmCall?.iv??null,near50PutIv:atmPut?.iv??null};
    result.evidence.push(`${source} · ${new Date(observedAtMs).toISOString()} 快照 · ${new Date(expiryMs).toISOString()} 到期。`,
      `近 25Δ 风险逆转（看涨 IV − 看跌 IV）${fmt(rrPp)} 个波动率百分点。`);
    for(const p of [call,put,atmCall,atmPut]) if(p)result.evidence.push(`${p.type} ${p.strike} · Δ ${p.delta} · IV ${fmt(p.iv*100)}%。`);
    result.limitations.push('按绝对 Delta 距离就近选取报价，25Δ 容差 0.05、50Δ 容差 0.10，不插值；近 50Δ 不等于严格平值。单一期限偏度不代表未来方向或整个期限结构。');
    result.status='available';
    return result;
  }
  if(result.method==='链上成本与资金行为') {
    const chain=data.chain;
    if(!chain || chain.asset.toUpperCase()!==identity.base || chain.quote.toUpperCase()!==identity.quote)
      return fail('缺少相同资产与报价币的链上记录，不假设不同计价币等值。');
    const {rows,source}=chain,first=rows[0],last=rows.at(-1)!;
    const stepMs=rows[1].timeMs-first.timeMs,ageMs=market.updatedAt*1000-last.timeMs;
    if(stepMs<=0 || ageMs<0 || rows.some((r,i)=>r.timeMs!==first.timeMs+i*stepMs))
      return fail('链上记录必须是研究时点之前按时间严格递增、等间隔的样本。');
    if(ageMs>stepMs*2) return fail('链上最新样本已落后超过两个采样周期。');
    const netFlow=last.inflow-last.outflow,prior=rows.at(-2)!;
    const cumulativeNetFlow=rows.reduce((sum,r)=>sum+(r.inflow-r.outflow),0);
    const changePct=(last.realizedPrice/first.realizedPrice-1)*100;
    result.window.from=first.timeMs/1000;result.window.to=last.timeMs/1000;
    result.values={source,records:rows.length,stepMs,ageMs,unit:identity.base,quote:identity.quote,
      realizedPrice:last.realizedPrice,firstRealizedPrice:first.realizedPrice,changePct,inflow:last.inflow,
      outflow:last.outflow,netFlow,previousNetFlow:prior.inflow-prior.outflow,cumulativeNetFlow};
    result.evidence.push(`${source} · ${rows.length} 个等距样本，截至 ${new Date(last.timeMs).toISOString()}，已实现价格 ${fmt(first.realizedPrice)} → ${fmt(last.realizedPrice)} ${identity.quote}（${fmt(changePct)}%）。`,
      `末期流入 ${last.inflow} − 流出 ${last.outflow} = 净流入 ${fmt(netFlow)} ${identity.base}，上期 ${fmt(prior.inflow-prior.outflow)}，样本合计 ${fmt(cumulativeNetFlow)} ${identity.base}。`);
    result.levels=[{label:'Realized price',time:last.timeMs/1000,price:last.realizedPrice}];
    result.limitations.push('仅按所提供的地址范围和统计口径计算。已实现价格不是账户持仓成本，流入流出不等于买卖成交或未来方向。');
    result.status='available';
    return result;
  }
  return fail('此方法未接入。');
}
