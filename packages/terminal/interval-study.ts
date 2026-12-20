import { chartInterval, floorCandleTime, nextCandleTime } from '../../shared/market-intervals.ts';
import {observe, type Range} from './selection-lab.ts';
import type {Pulse} from '../../src/feeds/types.ts';

export type Sample = {time:number; book?:Pulse['book']; exchangeTime?:number; taker?:Pulse['taker']};
export type Recording = {market:string;interval:string;rows:number[][]; samples:Sample[]; updated:number};
export function sample(pulse:Pulse|undefined,now:number):Sample|undefined {
  if(!pulse)return;
  const book=pulse.book&&pulse.bookAt&&Math.abs(now-pulse.bookAt)<=10000?{bids:pulse.book.bids.slice(0,5),asks:pulse.book.asks.slice(0,5)}:undefined;
  if(!book&&!pulse.taker)return;
  return {time:now,book,exchangeTime:book?pulse.exchangeBookAt:undefined,taker:pulse.taker};
}
export function merge(previous:Recording|undefined,market:string,interval:string,rows:number[][],entry:Sample|undefined,now:number):Recording {
  const tf=chartInterval(interval);
  if(!tf||previous&&(previous.market!==market||previous.interval!==interval))throw Error('Wrong instrument');
  const index=new Map(previous?.rows.map(row=>[row[0],row]));
  const cutoff=floorCandleTime(now/1000,tf)*1000;
  for(const row of rows){
    const [at,o,h,l,c,v]=row;
    if(row.length!==6||!row.every(Number.isFinite)||at<=0||at>=cutoff||floorCandleTime(at/1000,tf)*1000!==at||l<=0||h<Math.max(o,c,l)||l>Math.min(o,c)||v<0)continue;
    index.set(at,row);
  }
  const samples=new Map(previous?.samples.map(s=>[Math.floor(s.time/60000),s]));
  if(entry)samples.set(Math.floor(entry.time/60000),entry);
  return {market,interval,rows:[...index.values()].sort((a,b)=>a[0]-b[0]).slice(-2048),samples:[...samples.values()].sort((a,b)=>a.time-b.time).slice(-1440),updated:now};
}

// Compare the path of consecutive closed-bar returns. A candidate and its one-bar outcome
// must both end before the query; gaps and overlapping matches are excluded.
export function similar(rows:number[][],scope:Range,asOf:number){
  const tf=chartInterval(scope.interval), query=observe(rows,scope,asOf);
  if(!tf||!query||query.missing||query.count<3||query.count>128)return [];
  const queryRows=rows.filter(r=>r[0]>=query.start&&r[0]<query.end);
  const returns=(r:number[])=>Math.log(r[4]/r[1]);
  const path=queryRows.map(returns);
  const candidates:{from:number;to:number;error:number;next:number;move:number}[]=[];
  let run=0;
  for(let i=0;i<rows.length&&rows[i][0]<query.start;i++){
    const r=rows[i];
    if(!r.every(Number.isFinite)||r[1]<=0||r[4]<=0){run=0;continue}
    run=i&&nextCandleTime(rows[i-1][0]/1000,tf)*1000===r[0]?run+1:1;
    if(run<=path.length || nextCandleTime(r[0]/1000,tf)*1000>query.start)continue;
    const first=i-path.length;
    const error=100*Math.sqrt(path.reduce((n,v,j)=>n+(returns(rows[first+j])-v)**2,0)/path.length);
    candidates.push({from:rows[first][0],to:r[0],error,next:100*(r[4]/r[1]-1),move:100*(rows[i-1][4]/rows[first][1]-1)});
  }
  const chosen:typeof candidates=[];
  for(const c of candidates.sort((a,b)=>a.error-b.error||b.to-a.to)){
    if(!chosen.some(x=>x.from<c.to&&x.to>c.from))chosen.push(c);
    if(chosen.length===5)break;
  }
  return chosen;
}
