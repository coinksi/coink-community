import type {StudyBar,StudyData,StudyMarket,StudyWindow} from '../../shared/market-study.ts';
import {instrumentUnits,tradeQuality} from '../../shared/study-quality.ts';

type Span=[number,number];
export function candleWindow(bars:StudyBar[],step:number,from:number|undefined,to:number){
  const gaps:Span[]=[];
  const first=bars[0][0];
  // Weekly candles can start on Monday rather than the Unix epoch weekday.
  const align=(t:number)=>first+Math.ceil((t-first)/step)*step;
  let next=from===undefined?first:align(from);
  for(const [open] of bars){
    if(open<next||align(open)!==open)throw Error('Invalid candle order or alignment');
    if(open>next)gaps.push([next,open]);
    next=open+step;
  }
  if(next+step<=to)gaps.push([next,next+Math.floor((to-next)/step)*step]);
  return {gaps,closedThrough:next,requestedFrom:from,coverage:gaps.length?'partial':from===undefined?'loaded bars only':'full'};
}

export function flowScope(data:StudyData,market:string){
  const venue=data.venues.find(v=>v.market.id===market);
  if(!venue)return;
  const duration=data.to-data.from;
  let covered=0,buy=0,sell=0,unconfirmedBuy=0,unconfirmedSell=0;
  let known=true;
  const spans:Span[]=[];
  for(const bin of venue.bins){
    covered+=bin.covered;
    buy+=bin.buy;
    sell+=bin.sell;
    if(bin.outside){
      unconfirmedBuy+=bin.outside[0];
      unconfirmedSell+=bin.outside[1];
    }
    if(bin.covered!==bin.to-bin.from){
      if(!bin.outside && (bin.buy||bin.sell))known=false;
      continue;
    }
    const last=spans.at(-1);
    if(last?.[1]===bin.from)last[1]=bin.to;
    else spans.push([bin.from,bin.to]);
  }
  const {state}=tradeQuality(data,venue);
  const full=state==='full';
  return {market,from:data.from,to:data.to,state,full,coveredMs:covered,windowMs:duration,
    fullyCoveredBins:spans.slice(0,32),moreSpans:spans.length>32,
    fraction:covered/duration,unit:venue.sampled?venue.market.quote:'USD',
    confirmed:known?{buy:buy-unconfirmedBuy,sell:sell-unconfirmedSell}:null,
    observedOutside:known?{buy:unconfirmedBuy,sell:unconfirmedSell}:null};
}

type Reading=NonNullable<ReturnType<typeof flowScope>>;
export function commonWindow(left:Reading,right:Reading){
  // Sub-second and partially covered bins cannot establish an exact intersection.
  let overlap=0,i=0,j=0;
  while(i<left.fullyCoveredBins.length && j<right.fullyCoveredBins.length){
    const a=left.fullyCoveredBins[i], b=right.fullyCoveredBins[j];
    overlap+=Math.max(0,Math.min(a[1],b[1])-Math.max(a[0],b[0]));
    if(a[1]<b[1])i++;else j++;
  }
  return {withMarket:left.market,confirmedAtLeastMs:overlap,full:left.full&&right.full};
}

export function instrument(market:StudyMarket){
  return {...market,...instrumentUnits(market),exchange:market.id.split(':')[0]};
}

type Payload={
  instrument?:StudyMarket;market?:string;coverage?:unknown;gaps?:unknown[];stale?:boolean;
  values?:unknown[];untrusted?:unknown[];candles?:StudyBar[];more?:boolean;next?:unknown;
  window?:StudyWindow;scope?:Reading;price?:number;data?:unknown;
};
export function qualityOf(p:Payload){
  if((p.values?.length===0&&p.coverage!=='partial')||p.untrusted?.length===0||p.candles?.length===0||p.coverage==='missing'||p.coverage==='unavailable')return 'missing';
  if(p.stale||p.gaps?.length||p.more||p.next||p.scope?.full===false||
    typeof p.coverage==='string'&&/^(partial|sample|loaded bars only)/.test(p.coverage))return 'partial';
  return 'ok';
}

type Evidence={tool:string;payload?:unknown};
// Every source remains addressable, including early evidence and contrary observations.
export function reviewPacket(answer:string,items:{id:string;tool:string;payload?:unknown;preview?:unknown;provenance:{source:string;as_of?:string}}[]){
  const cited=new Set([...answer.matchAll(/\[(e\d+)\]/gi)].map(m=>m[1]));
  const sources=items.map(item=>({...item,cited:cited.has(item.id)})).sort((a,b)=>Number(b.cited)-Number(a.cited));
  let remaining=16000;
  return sources.map(({id,tool,cited,payload,preview,provenance},i)=>{
    const data=payload??preview??null;
    const raw=JSON.stringify(data);
    const allowance=Math.min(5000,Math.floor(remaining/(sources.length-i)));
    const excerpt=raw.length>allowance;
    const text=excerpt?raw.slice(0,Math.floor(allowance/2))+'…'+raw.slice(-Math.ceil(allowance/2)):raw;
    remaining-=Math.min(allowance,raw.length);
    return {id,tool,cited,source:provenance.source,at:provenance.as_of,excerpt,text};
  });
}

export function compareFolds(value:unknown){
  const model=(value as {factorModel?:{walkForward?:{rmse:number;baselineRmse:number}[]}}|null)?.factorModel;
  if(!model)return;
  const folds=model.walkForward;
  if(folds?.length!==4)return {coverage:'missing',reason:'No four-fold out-of-sample comparison'};
  const improvement=folds.map(row=>row.baselineRmse-row.rmse);
  return {coverage:'full',baselineMinusModelRmse:improvement,betterFolds:improvement.filter(n=>n>0).length,
    basis:'Expanding train windows, next bar gross returns, no trading costs. Exploratory only.'};
}
const flow=/净流入|净流出|净买|净卖|资金流|主动买|主动卖|订单流|net (?:flow|buy|sell)|order flow/i;
const direction=/主导|导致|驱动|引发|造成|dominat|caused|driven/i;
const limitation=/不足|未知|仅|样本|缺口|部分|无法|不能|未确认|未覆盖|不完整|可能|partial|sample|insufficient|unknown|cannot|limited/i;
const highLow=/(?:最高(?:点|价)?|最低(?:点|价)?|高点|低点|\bhigh\b|\blow\b)[^\d\n]{0,14}(\d[\d,]*(?:\.\d+)?)/gi;
const netAmount=/(净买入|净卖出|净流入|净流出|net buy|net sell)\s*(?:约为?|为|[：:])?\s*([+-]?)\s*(\$?)\s*(\d[\d,]*(?:\.\d+)?)\s*(万|亿|[KMB])?\s*(美元|美金|USD\b)?/gi;
const scales:Record<string,number>={万:1e4,亿:1e8,K:1e3,M:1e6,B:1e9};
function conflictingFlow(text:string,readings:Reading[]){
  for(const [,side,sign,dollar,raw,scale,unit] of text.matchAll(netAmount)){
    if(!dollar&&!unit)continue;
    const factor=scales[scale?.toUpperCase()]??1;
    const sell=/卖出|流出|sell/i.test(side);
    const amount=Number(raw.replaceAll(',',''))*factor*(sell?-1:1);
    const tolerance=0.5*factor*10**-(raw.split('.')[1]?.length??0);
    if((sign==='-'&&!sell)||!readings.some(r=>{
      if(!r.confirmed||r.unit!=='USD'||!r.full)return false;
      return Math.abs(r.confirmed.buy-r.confirmed.sell-amount)<=tolerance;
    }))return true;
  }
  return false;
}
export function reviewClaims(answer:string,lookup:(id:string)=>Evidence|undefined){
  const issues=new Set<string>();
  let scope='';
  for(const line of answer.split('\n')){
    if(/^#{1,5} |K\s*线.*(?:现货|永续)|(?:现货|永续).*K\s*线/i.test(line))scope=line;
    const cited=[...line.matchAll(/\[(e\d+)\]/gi)].flatMap(([,id])=>{
      const ev=lookup(id);
      if(!ev?.payload||typeof ev.payload!=='object')return [];
      const p=ev.payload as Payload;
      if(qualityOf(p)==='missing')return [];
      return [{p,tool:ev.tool}];
    });
    const text=line.replace(/\[e\d+\]/gi,'');
    const numeric=/\d[\d,.]*\s*(?:万|亿|美元|美金|USD[TC]?|BTC|ETH|%)|[$¥]\s*\d/i.test(text);
    const moves=flow.test(text);
    const extrema=[...text.matchAll(highLow)];
    if(!cited.length){
      if((numeric||extrema.length||moves&&direction.test(text))&&!limitation.test(text))
        issues.add('金融陈述缺少本轮有效依据 / Financial claim lacks usable evidence');
      continue;
    }
    const markets=cited.flatMap(({p})=>p.instrument?[p.instrument.kind]:[]);
    const label=/(?:现货|永续|\bspot\b|\bperp(?:etual)?\b)/i.test(text)?text:scope;
    const spot=/现货|\bspot\b/i.test(label),perp=/永续|\bperp(?:etual)?\b/i.test(label);
    if(markets.length && spot!==perp && !markets.includes(spot?'spot':'perpetual'))
      issues.add('市场类型与引用不符 / Market type conflicts with citation');
    const usable=cited.filter(({tool})=>!['get_news','get_news_archive','get_article','get_market_context','get_venues'].includes(tool));
    if(direction.test(text)&&!limitation.test(text)&&cited.some(({tool})=>['get_news','get_news_archive','get_article'].includes(tool)))
      issues.add('新闻与行情相邻不足以证实因果 / News timing alone cannot establish causality');
    if(numeric&&!usable.length&&!limitation.test(text))issues.add('报道或元数据无法独立核实金融数字 / Financial figure lacks market evidence');
    const flows=usable.filter(({tool})=>['get_order_flow','get_trades','get_size_flow','query_data_source','get_authorized_data'].includes(tool));
    const readings=flows.flatMap(({p})=>p.scope?[p.scope]:[]);
    if(readings.length&&!limitation.test(text)&&conflictingFlow(text,readings))
      issues.add('主动净额或方向与已确认窗口不符 / Net flow amount or direction not confirmed');
    if(moves&&(numeric||direction.test(text))&&!limitation.test(text)&&(!flows.length||flows.some(({p})=>qualityOf(p)!=='ok')))
      issues.add('资金流依据不完整，不支持全时段判断 / Incomplete flow evidence');
    if(/强平|爆仓|liquidat/i.test(text)&&numeric&&!/观测|抽样|样本|observed|sample/i.test(text))
      issues.add('强平金额仅为已观测样本 / Liquidations are observations only');
    for(const [match,raw] of extrema){
      const value=Number(raw.replaceAll(',',''));
      const key=/最高|高点|\bhigh\b/i.test(match)?2:3;
      const candles=usable.flatMap(({p})=>p.candles??[]);
      const prices=candles.map(b=>b[key]);
      const extreme=key===2?Math.max(...prices):Math.min(...prices);
      if(!prices.length||!Number.isFinite(extreme)||Math.abs(extreme-value)>0.5*10**-(raw.split('.')[1]?.length??0))
        issues.add('历史价位缺少对应 K 线依据 / Historical price not confirmed by cited bars');
    }
    const utc=text.match(/\bUTC\s*(\d{1,2}):(\d{2})/i);
    const local=text.match(/北京时间\s*(\d{1,2}):(\d{2})/);
    if(utc&&local&&((Number(utc[1])+8)%24!==Number(local[1])||utc[2]!==local[2]))
      issues.add('UTC 与北京时间不一致 / UTC and Beijing time disagree');
  }
  return [...issues];
}
