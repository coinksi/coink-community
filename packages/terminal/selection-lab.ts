import { candleDistance, chartInterval, floorCandleTime, nextCandleTime, shiftCandleTime } from '../../shared/market-intervals.ts';
import type { TerminalFrame } from '../../shared/terminal-feed.ts';
import type { StudyFocus } from '../../shared/market-study.ts';

export type Range = Pick<StudyFocus,'market'|'interval'|'from'|'to'>;
export type LabEvent = {title:string; time:number; source:string; key:string};
export type Observation = {start:number; end:number; open:number; close:number; high:number; low:number; volume:number; move:number; count:number; missing:number};
export type Note = {id:string; scope:Range; thesis:string; invalidation:string; evidence:Observation; created:number; event?:LabEvent; outcome:'open'|'supported'|'rejected'|'unclear'; review:string; reviewed?:number};
export const iso = (time:number) => new Date(time).toISOString().slice(0,19).replace('T',' ');
export const pct = (n:number) => `${n>0?'+':''}${n.toFixed(2)}%`;
// A direct news entry has no chart yet. Keep only the latest click, in memory.
let queued:{event:LabEvent,scope:number,until:number}|undefined;
let listener:((event:LabEvent)=>void)|undefined;
export function reviewStory(event:LabEvent,scope:number){
  if(listener)listener(event);
  else queued={event,scope,until:Date.now()+30000};
}
export function receiveReview(scope:number,fn:(event:LabEvent)=>void){
  listener=fn;
  const waiting=queued;queued=undefined;
  if(waiting?.scope===scope&&waiting.until>Date.now())fn(waiting.event);
  return ()=>{if(listener===fn)listener=undefined};
}
export function anchor(frame: TerminalFrame, count: number, event?:LabEvent): Range|undefined {
  const tf=chartInterval(frame.interval);
  if (!tf || !frame.observed || frame.replay || !Number.isFinite(frame.observed)) return;
  const last=floorCandleTime(frame.observed/1000,tf);
  const at=event?floorCandleTime(event.time/1000,tf):last;
  const from=shiftCandleTime(at,tf,-count)*1000;
  const to=(event?Math.min(last,shiftCandleTime(at,tf,count+1)):last)*1000;
  if (to<=from) return;
  return {market:frame.id,interval:tf,from,to};
}

// Count only complete, closed bars inside the selected window. Never fabricate missing returns.
export function observe(rows:number[][],scope:Range,observed:number):Observation|undefined {
  const tf=chartInterval(scope.interval);
  if(!tf || ![observed,scope.from,scope.to].every(Number.isFinite))return;
  const from=floorCandleTime(scope.from/1000,tf);
  const start=from*1000<scope.from?nextCandleTime(from,tf):from;
  const end=floorCandleTime(Math.min(scope.to,observed)/1000,tf);
  if(end<=start)return;
  const chosen=rows.filter(r=>r[0]>=start*1000&&r[0]<end*1000);
  if(!chosen.length || chosen.some(([ms,o,h,l,c,v],i)=>![ms,o,h,l,c,v].every(Number.isFinite)||
    ms!==floorCandleTime(ms/1000,tf)*1000||ms<=0||l<=0||h<Math.max(o,c,l)||l>Math.min(o,c)||v<0||(i>0&&ms<=chosen[i-1][0])))return;
  const first=chosen[0],last=chosen.at(-1)!;
  return {start:first[0],end:nextCandleTime(last[0]/1000,tf)*1000,open:first[1],close:last[4],high:Math.max(...chosen.map(r=>r[2])),low:Math.min(...chosen.map(r=>r[3])),
    move:100*(last[4]/first[1]-1),volume:chosen.reduce((s,r)=>s+r[5],0),count:chosen.length,missing:candleDistance(start,end,tf)-chosen.length};
}
export function comparePair(spot:number[][],perp:number[][],scope:Range,asOf:number) {
  const a=observe(spot,scope,asOf), b=observe(perp,scope,asOf);
  if(!a||!b||a.missing||b.missing||a.start!==b.start||a.end!==b.end)return;
  return {spot:a,perp:b,basis:100*(b.close/a.close-1),difference:b.move-a.move};
}
export function eventStats(rows:number[][],scope:Range,asOf:number,event:number){
  const tf=chartInterval(scope.interval); if(!tf)return;
  const start=floorCandleTime(event/1000,tf);
  const after=(event===start*1000?start:nextCandleTime(start,tf))*1000;
  const before=observe(rows,{...scope,to:start*1000},asOf);
  const post=observe(rows,{...scope,from:after},asOf);
  return {before,post};
}
