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
  window?:StudyWindow;scope?:Reading;price?:number;unit?:string;data?:unknown;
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
const flow=/净流入|净流出|净买|净卖|资金流|主动买|主动卖|订单流|净额|net (?:flow|buy|sell)|order flow/i;
const cause=/导致|驱动|引发|造成|归因于|源于|caused|driven|triggered|due to/i;
const direction=/主导|导致|驱动|引发|造成|dominat|caused|driven/i;
const limitation=/不足|未知|仅|样本|缺口|部分|无法|不能|未确认|未覆盖|不完整|可能|partial|sample|insufficient|unknown|cannot|limited/i;
const highLow=/(?:最高(?:点|价)?|最低(?:点|价)?|高点|低点|\bhigh\b|\blow\b)[^\d\n]{0,14}(\d[\d,]*(?:\.\d+)?)/gi;
const netAmount=/(净买入|净卖出|净流入|净流出|净额|net buy|net sell|net flow)\s*(?:约为?|为|[：:])?\s*([+-]?)\s*(\$?)\s*(\d[\d,]*(?:\.\d+)?)\s*(万|亿|[KMB])?\s*(美元|美金|USD\b)?/gi;
const scales:Record<string,number>={万:1e4,亿:1e8,K:1e3,M:1e6,B:1e9};
function conflictingFlow(text:string,readings:Reading[]){
  for(const [,side,sign,dollar,raw,scale,unit] of text.matchAll(netAmount)){
    if(!dollar&&!unit)return true;
    const factor=scales[scale?.toUpperCase()]??1;
    const sell=/卖出|流出|sell/i.test(side)||(/净额|net flow/i.test(side)&&sign==='-');
    const amount=Number(raw.replaceAll(',',''))*factor*(sell?-1:1);
    const tolerance=0.5*factor*10**-(raw.split('.')[1]?.length??0);
    if((sign==='-'&&!sell)||!readings.some(r=>{
      if(!r.confirmed||r.unit!=='USD'||!r.full)return false;
      return Math.abs(r.confirmed.buy-r.confirmed.sell-amount)<=tolerance;
    }))return true;
  }
  return false;
}
const cites=/\[e\d+\]/gi;
const tableCells=(line:string)=>line.trim().replace(/^\||\|$/g,'').split('|').map(cell=>cell.trim());

// A reference in a cell belongs to that cell. Only an explicit source column
// can supply evidence to another cell in the same row.
function* statements(answer:string){
  const lines=answer.replace(/[*`]/g,'').split(/\r?\n/);
  for(let i=0;i<lines.length;i++){
    const line=lines[i];
    if(line.includes('|')&&lines[i+1]?.includes('|')&&tableCells(lines[i+1]).every(cell=>/^:?-{2,}:?$/.test(cell))){
      const headers=tableCells(line);
      const source=headers.findIndex(h=>/^(?:引用|证据|来源|数据来源|source|evidence|ref)s?$/i.test(h));
      i+=2;
      for(;i<lines.length&&lines[i].includes('|');i++){
        const cells=tableCells(lines[i]);
        if(cells.length!==headers.length){yield cells.join(' ');continue;}
        const identity=cells.filter((_,j)=>/^(市场|品种|交易所|币种|指标|资产|market|venue|asset|metric)$/i.test(headers[j])).join(' ').replace(cites,'');
        for(const [j,cell] of cells.entries()){
          if(j===source||!/\d|主导|导致|驱动/.test(cell.replace(cites,'')))continue;
          const ref=cell.match(cites)?'':(cells[source]?.match(cites)??[]).join(' ');
          const field=headers[j].replace(/[（(](USD[TＣC]?|美元|%)[）)]/i,'');
          const unit=headers[j].match(/[（(](USD[TＣC]?|美元|%)[）)]/i)?.[1]??'';
          yield [identity,field,cell,unit,ref].join(' ');
        }
      }
      i--;
    }else{
      yield* line.split(/(?<=[。；;！？])\s*(?!\[e\d+\])/i);
    }
  }
}

const exchanges:Record<string,string>={币安:'binance',欧易:'okx',火币:'htx'};
function sameMarket(text:string,scope:string,source:StudyMarket){
  const kind=(s:string)=>s.match(/现货|永续|\bspot\b|\bperp(?:etual)?\b/gi);
  const kinds=kind(text)??kind(scope)??[];
  const venue=(s:string)=>s.match(/币安|欧易|火币|\b(?:Binance|Bybit|OKX|Coinbase|Bitget|Kraken|HTX|Hyperliquid)\b/gi);
  const venues=venue(text)??venue(scope)??[];
  const asset=(s:string)=>s.match(/\b(?:BTC|ETH|SOL|XRP|BNB|DOGE)(?=\b|USD)/gi);
  const assets=asset(text)??asset(scope)??[];
  const id=source.id?.split(':')[0].replace(/spot$/,'');
  return kinds.every(k=>source.kind===(/现货|spot/i.test(k)?'spot':'perpetual'))&&
    venues.every(v=>(exchanges[v]??v.toLowerCase())===id)&&assets.every(a=>a.toUpperCase()===source.base);
}

export function reviewClaims(answer:string,lookup:(id:string)=>Evidence|undefined){
  const issues=new Set<string>();
  let scope='';
  for(const line of statements(answer)){
    if(/^#{1,6} /.test(line))scope=line;
    const cited=[...line.matchAll(/\[(e\d+)\]/gi)].flatMap(([,id])=>{
      const ev=lookup(id.toLowerCase());
      if(!ev?.payload||typeof ev.payload!=='object')return [];
      const p=ev.payload as Payload;
      if(qualityOf(p)==='missing')return [];
      return [{p,tool:ev.tool}];
    });
    const text=line.replace(/\[e\d+\]/gi,'');
    const figure=/\d[\d,.]*\s*(?:万|亿|美元|美金|USD[TC]?|BTC|ETH|[%％])|[$¥]\s*\d/i;
    const numeric=figure.test(text);
    const moves=flow.test(text);
    const extrema=[...text.matchAll(highLow)];
    if(cause.test(text)&&!/(?:无法|不能|不足以|未能|尚未|不代表|不能据此|cannot|does not|no evidence|not proven)/i.test(text))
      issues.add('同期变化无法独立证实因果，需另行核实 / Causality requires independent verification');
    const utc=text.match(/\bUTC\s*(\d{1,2}):(\d{2})/i);
    const local=text.match(/北京时间\s*(\d{1,2}):(\d{2})/);
    if(utc&&local&&(Number(utc[1])>23||Number(utc[2])>59||(Number(utc[1])+8)%24!==Number(local[1])||utc[2]!==local[2]))
      issues.add('UTC 与北京时间不一致 / UTC and Beijing time disagree');
    if(!cited.length){
      if(numeric||extrema.length||moves&&direction.test(text)&&!limitation.test(text))
        issues.add('金融陈述缺少本轮有效依据 / Financial claim lacks usable evidence');
      continue;
    }
    const usable=cited.filter(({p,tool})=>!['get_news','get_news_archive','get_article','get_market_context','get_venues'].includes(tool)
      &&(!p.instrument||sameMarket(text,scope,p.instrument)));
    if(cited.some(({p})=>p.instrument&&!sameMarket(text,scope,p.instrument))&&!usable.some(({p})=>p.instrument))
      issues.add('市场、交易所或币种与引用不符 / Instrument conflicts with citation');
    if(numeric&&!usable.length)issues.add('报道或元数据无法独立核实金融数字 / Financial figure lacks market evidence');
    const flows=usable.filter(({tool})=>['get_order_flow','get_trades','get_size_flow','query_data_source','get_authorized_data'].includes(tool));
    const readings=flows.flatMap(({p})=>p.scope?[p.scope]:[]);
    // A real citation alone cannot prove an arbitrary figure. Keep unsupported
    // quantities visible but unverified, including percentages and forecasts.
    const unmatched=text.replace(highLow,'').replace(netAmount,'')
      .replace(/(?:现价|最新成交价|当前价格|当前价|最新价|观测价|last price|current price|spot price|\bprice\b|\bobservation\b|\bquote\b)\s*(?:为|是|is|[：:])?\s*(?:约为?|about|around)?\s*(\$)?(\d[\d,]*(?:\.\d+)?)\s*(USD[TC]?|美元|美金)?/gi,
        (claim,dollar,raw,unit)=>{
          const currency=unit?.toUpperCase().replace(/美元|美金/,'USD')??(dollar?'USD':undefined);
          const tolerance=0.5*10**-(raw.split('.')[1]?.length??0);
          const valid=/^(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(raw);
          const matches=valid&&usable.some(({tool,p})=>tool==='get_quote'&&currency&&p.unit===currency&&typeof p.price==='number'&&
            Math.abs(p.price-Number(raw.replaceAll(',','')))<=tolerance);
          if(!matches)issues.add('报价数值或单位与引用不符 / Unconfirmed quote or unit');
          return matches?'':claim;
        });
    if(figure.test(unmatched)||/(?:现价|开盘价|收盘价|成交额|持仓量|强平金额|资金费率|current price|open interest)\s*[:：为约]?\s*\d/i.test(unmatched))
      issues.add('部分金额或比率尚无逐项数值核验 / Some financial figures require verification');
    if(conflictingFlow(text,readings))
      issues.add('主动净额或方向与已确认窗口不符 / Net flow amount or direction not confirmed');
    if(moves&&(numeric||direction.test(text))&&!limitation.test(text)&&(!flows.length||flows.some(({p})=>qualityOf(p)!=='ok')))
      issues.add('资金流依据不完整，不支持全时段判断 / Incomplete flow evidence');
    if(moves&&direction.test(text)&&!limitation.test(text)){
      const first=readings[0];
      if(!first?.full||first.from===undefined||first.to===undefined||readings.some(r=>!r.full||r.from!==first.from||r.to!==first.to))
        issues.add('主导性判断缺少共同完整窗口 / No common complete window');
    }
    if(/强平|爆仓|liquidat/i.test(text)&&numeric){
      if(!/观测|抽样|样本|observed|sample/i.test(text))issues.add('强平金额仅为已观测样本 / Liquidations are observations only');
      if(!usable.some(({tool})=>tool==='get_liquidations'||tool==='get_market_events'))
        issues.add('缺少强平观测依据 / No liquidation evidence');
    }
    for(const [match,raw] of extrema){
      const value=Number(raw.replaceAll(',',''));
      const key=/最高|高点|\bhigh\b/i.test(match)?2:3;
      const unit=text.slice(text.indexOf(match)+match.length).trim().match(/^USD[TC]?\b/i)?.[0].toUpperCase();
      const bars=usable.filter(({p,tool})=>tool==='get_candles'&&p.candles?.length&&
        (!unit||!p.instrument?.quote||p.instrument.quote===unit)&&
        (!(p.gaps?.length||p.coverage==='partial')||limitation.test(text)));
      const instruments=new Set(bars.map(({p})=>p.instrument?.id??p.market));
      const tolerance=0.5*10**-(raw.split('.')[1]?.length??0);
      if(instruments.size!==1||!bars.some(({p})=>{
        const prices=p.candles!.map(b=>b[key]);
        const extreme=key===2?Math.max(...prices):Math.min(...prices);
        return Number.isFinite(extreme)&&Math.abs(extreme-value)<=tolerance;
      }))
        issues.add('历史价位缺少对应 K 线依据 / Historical price not confirmed by cited bars');
    }
  }
  return [...issues];
}
