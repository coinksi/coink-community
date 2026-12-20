import {formula, type Field} from './formula';
import type {Quote} from './source';

// Stable, intentionally small research baskets, not provider classifications.
export const sectors={
  majors:'BTC ETH XRP BNB SOL ADA TRX DOGE',
  layer1:'ETH SOL AVAX ADA SUI NEAR APT DOT ATOM TON SEI HBAR',
  layer2:'ARB OP STRK ZK POL MNT IMX',
  defi:'AAVE UNI COMP CRV LDO PENDLE RUNE CAKE MORPHO',
  ai:'TAO RENDER FET WLD VIRTUAL AKT GRT',
  meme:'DOGE SHIB PEPE BONK WIF FLOKI TRUMP PENGU',
};
export const groups=Object.entries(sectors).map(([name,symbols])=>({name,members:symbols.split(' ')}));
export function breadth(quotes:Quote[]) {
  const advances=quotes.filter(q=>q.change>0).length, declines=quotes.filter(q=>q.change<0).length;
  return {total:quotes.length, advances, declines, flat:quotes.length-advances-declines,
    mean:quotes.length?quotes.reduce((n,q)=>n+q.change,0)/quotes.length:undefined,
    volume:quotes.reduce((n,q)=>n+q.volume,0)};
}
export function sectorStrength(quotes:Quote[]){
  const market=breadth(quotes);
  return groups.map(({name,members})=>{
    const rows=quotes.filter(q=>members.includes(q.base)).sort((a,b)=>b.change-a.change);
    const scan=breadth(rows);
    return {name,size:members.length,...scan,leader:rows[0],
      strength:scan.mean!==undefined&&market.mean!==undefined?scan.mean-market.mean:undefined};
  }).sort((a,b)=>(b.strength??-Infinity)-(a.strength??-Infinity));
}

export type Metric=Field|'custom';
export type Condition={field:Metric; op:'>='|'<='; threshold:number};
export type Rule={key:string;conditions:Condition[]; mode:'all'|'any'; expression:string};
export type Observation={time:number; met:boolean};
export type Hit={key:string; time:number; price:number; rule:Rule};

export function measure(q:Quote, key:Metric, evaluate:ReturnType<typeof formula>) {
  return key==='custom'?evaluate(q):q[key];
}

export function matches(q:Quote, conditions:Condition[], mode:Rule['mode'], evaluate:ReturnType<typeof formula>) {
  const values=conditions.map(c=>{
    const value=measure(q,c.field,evaluate);
    if(value===undefined||!Number.isFinite(value))return undefined;
    return c.op==='>='?value>=c.threshold:value<=c.threshold;
  });
  if (mode==='any' && values.includes(true)) return true;
  if (values.includes(undefined)) return undefined;
  return mode==='all' && values.every(Boolean);
}

// Require a fresh false -> true transition, including after a feed gap. A true
// initial sample is informative but is not evidence of a crossing while armed.
export function observe(rule:Rule, q:Quote|undefined, now:number, previous?:Observation) {
  if(!q||q.key!==rule.key||now-q.observed>=120_000||q.observed>now+15_000)return;
  if(previous && q.observed<=previous.time)return {sample:previous,fired:false};
  const met=matches(q,rule.conditions,rule.mode,formula(rule.expression));
  if(met===undefined)return;
  return {sample:{time:q.observed,met},fired:met && previous?.met===false && q.observed-previous.time<120_000};
}
