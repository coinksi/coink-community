import { mirror } from './candle-pages.ts';
import type { Print } from './prints.ts';
import { liquidationKey, type Liquidation } from '../shared/liquidations.ts';
import type { FlowFrame } from '../shared/flow.ts';
import { peakOf, type AbsorptionAnswer } from '../shared/absorption.ts';
import { FootprintRecorder, type FootprintMinuteRow } from '../shared/footprint.ts';
import { gridStepFor } from '../shared/grid.ts';
import type { ColumnsFrame } from './wire.ts';
import type { FootprintResponse } from './source.ts';

const minute=60000, hour=60*minute, day=24*hour;
const access=import.meta.env?.VITE_CHART_ACCESS_URL;
type Layers={prints:Print[]; absorption:Pick<AbsorptionAnswer,'groups'|'minutes'>; footprint:FootprintMinuteRow[]; depth:number[][];
  liquidations:Liquidation[];flow:{id:string;seconds:[number,number,number,number][]}[]};
type Kind=keyof Layers;
type Entry<K extends Kind>=[number,{data:Layers[K];partial?:string[]}];
type Ticket={origin:string;ticket:string;ticketExpires:number};
const hourOf=(t:number)=>Math.floor(t/hour)*hour;
const minuteOf=(t:number)=>Math.floor(t/minute)*minute;
const pageLimit=24;

// Only the current document keeps the display grant and its derived pages.
// Closed public candles have a separate, persistent cache.
export class ViewportHistory {
  static forCoin(coin:string){
    return mirror && access && ['BTC','ETH'].includes(coin) ? new ViewportHistory(coin) : null;
  }
  private grant?: Ticket;
  private renewing?: Promise<Ticket>;
  private retryAt=0;
  private pages=new Map<string,{expires:number;value:Promise<Entry<Kind>[]>}>();
  private controller=new AbortController();
  private opened=Date.now();
  private gaps=new Set<Kind>();
  get incomplete(){return [...this.gaps].some(k=>k==='depth'?this.heat:k==='footprint'?this.footprint:true);}
  heat=false;
  footprint=false;
  constructor(private coin:string){}
  cancel(){
    this.controller.abort();
    this.controller=new AbortController();
    this.pages.clear();
    this.gaps.clear();
  }
  private async ticket(){
    if(this.retryAt>Date.now())throw Error('Display temporarily unavailable');
    if(this.grant && this.grant.ticketExpires>Date.now()+5000)return this.grant;
    return this.renewing??=fetch(access!,{cache:'no-store',signal:AbortSignal.timeout(7000),redirect:'error'})
      .then(async response=>{
        if(!response.ok)throw Error('Display authorization unavailable');
        const ticket:Ticket=await response.json();
        if(!ticket.ticket || ticket.origin!==new URL(mirror).origin || !(ticket.ticketExpires>Date.now()))throw Error('Invalid display grant');
        this.pages.clear();
        return this.grant=ticket;
      }).catch(error=>{this.retryAt=Date.now()+60000;throw error;}).finally(()=>{delete this.renewing;});
  }
  private async fetchPage(kind:Kind,from:number,to:number,signal:AbortSignal,renew=true):Promise<Entry<Kind>[]> {
    const grant=await this.ticket();
    const url=new URL('layers',mirror);
    url.search=new URLSearchParams({kind,coin:this.coin,from:String(from),to:String(to)}).toString();
    const response=await fetch(url,{headers:{Authorization:'Bearer '+grant.ticket},credentials:'omit',redirect:'error',
      signal:AbortSignal.any([signal,AbortSignal.timeout(10000)])});
    if(response.status===401 && renew){
      if(this.grant===grant){delete this.grant;this.pages.clear();}
      return this.fetchPage(kind,from,to,signal,false);
    }
    if(!response.ok){
      this.retryAt=Date.now()+(response.status===429?60000:10000);
      throw Error('History unavailable');
    }
    const value=await response.json();
    if(value.coin!==this.coin || value.kind!==kind || !Array.isArray(value.rows))throw Error('Unexpected chart page');
    return value.rows;
  }
  private async range<K extends Kind>(kind:K,from:number,to:number):Promise<Entry<K>[]> {
    const signal=this.controller.signal;
    const heavy=kind==='footprint'||kind==='depth'||kind==='flow';
    const end=Math.min(Math.ceil(to/minute)*minute,minuteOf(this.opened));
    const start=Math.max(minuteOf(from),minuteOf(Date.now()-(heavy?day:7*day)),end-(heavy?4:8)*hour);
    if(start>=end)return [];
    this.gaps.add(kind);
    await new Promise(resolve=>setTimeout(resolve,150));
    signal.throwIfAborted();
    await this.ticket();
    const result:Entry<K>[]=[];
    for(let at=hourOf(end-1);at+hour>start;at-=hour){
      signal.throwIfAborted();
      const stop=Math.min(at+hour,minuteOf(this.opened)),key=kind+':'+at;
      let page=this.pages.get(key);
      if(!page || page.expires<=Date.now()){
        if(this.pages.size>=pageLimit)this.pages.delete(this.pages.keys().next().value!);
        const value=this.fetchPage(kind,at,stop,signal);
        page={value,expires:Date.now()+(stop>Date.now()-minute?30000:hour)};
        this.pages.set(key,page);
        value.catch(()=>{if(this.pages.get(key)?.value===value)this.pages.delete(key);});
      }
      const rows=await page.value;
      for(const row of rows)if(row[0]>=start&&row[0]<end)result.push(row as Entry<K>);
    }
    signal.throwIfAborted();
    if(kind==='liquidations'||(result.length===(end-start)/minute && start<=minuteOf(from) && !result.some(([,row])=>row.partial?.length)))this.gaps.delete(kind);
    return result.sort((a,b)=>a[0]-b[0]);
  }
  async prints(local:Print[],from:number,to:number,min=25000){
    const rows=await this.range('prints',from,to);
    const seen=new Set(local.map(p=>[p.id,p.t,p.side,p.price,p.usd].join('|')));
    const items=rows.flatMap(([,row])=>row.data).filter(p=>p.t>=from&&p.t<to&&p.usd>=min&&!seen.has([p.id,p.t,p.side,p.price,p.usd].join('|')));
    return [...local,...items].sort((a,b)=>a.t-b.t);
  }
  async liquidations(local:Liquidation[],from:number,to:number,min=100){
    const rows=await this.range('liquidations',from,to);
    const seen=new Set(local.map(liquidationKey));
    const remote=rows.flatMap(([,row])=>row.data).filter(p=>p.t>=from&&p.t<to&&p.usd>=min&&!seen.has(liquidationKey(p)));
    return [...local,...remote].sort((a,b)=>a.t-b.t);
  }
  async flow(local:FlowFrame,ids:string[]){
    const rows=await this.range('flow',local.from,local.to);
    const instruments=ids.flatMap(id=>{
      const held=local.instruments.find(item=>item.id===id);
      let edge=held?.t0??minuteOf(this.opened);
      const end=edge;
      // A missing minute breaks continuity. Never extend a cumulative line across a gap.
      const history=[];
      for(let i=rows.length-1;i>=0;i--){
        const [t,row]=rows[i]!;
        if(t>=edge)continue;
        const item=row.data.find(item=>item.id===id);
        if(!item||t+minute!==edge)break;
        history.push({t,seconds:item.seconds});
        edge=t;
      }
      if(edge===end)return held?[held]:[];
      const offset=(end-edge)/1000, length=offset+(held?.buy.length??0);
      const buy=new Float32Array(length),sell=new Float32Array(length),px=new Float32Array(length);
      for(const {t,seconds} of history)for(const [sec,b,s,p] of seconds){
        const index=(t-edge)/1000+sec;
        buy[index]=b;sell[index]=s;px[index]=p;
      }
      if(held){buy.set(held.buy,offset);sell.set(held.sell,offset);if(held.px)px.set(held.px,offset);}
      return [{id,t0:edge,buy,sell,px}];
    });
    return {...local,instruments};
  }
  async absorption(local:AbsorptionAnswer,ids:string[],mins:number[],from:number,to:number,limit:number,since:number){
    const rows=await this.range('absorption',from,to);
    if(since<from||to<minuteOf(this.opened)){
      const warm=await this.range('absorption',since,Date.now());
      const known=new Set(rows.map(([t])=>t));
      rows.push(...warm.filter(([t])=>!known.has(t)));
    }
    const seen=new Set(local.minutes.map(m=>m.id+'|'+m.t));
    const answer:AbsorptionAnswer={groups:[...local.groups],minutes:[...local.minutes],capped:[...local.capped],floors:{...local.floors}};
    const counts=new Map<string,number>();
    for(const [t,{data,partial}] of rows){
      for(const m of data.minutes){
        if(!ids.includes(m.id))continue;
        if(t>=since&&!seen.has(m.id+'|'+t))answer.minutes.push(m);
        if(t>=from&&t<to)answer.floors[m.id]=Math.max(answer.floors[m.id]??0,m.floor);
      }
      for(const id of partial??[])if(ids.includes(id)&&!answer.capped.includes(id))answer.capped.push(id);
      for(const group of data.groups){
        const i=ids.indexOf(group.id);
        if(i<0||group.t0<from||group.t0>=to||peakOf(group)<mins[i]!)continue;
        const count=counts.get(group.id)??0;
        if(count>=limit){if(!answer.capped.includes(group.id))answer.capped.push(group.id);continue;}
        counts.set(group.id,count+1);
        answer.groups.push(group);
      }
    }
    return answer;
  }
  async footprints(local:FootprintResponse,inst:string,tf:number,from:number,to:number,step:number,cuts:readonly number[],budget?:number,venues=false,sums=false){
    if(!this.footprint || tf<minute)return local;
    const rows=await this.range('footprint',from,to);
    const recorder=new FootprintRecorder({load:()=>rows.flatMap(([,r])=>r.data),save(){},close(){}});
    const older=recorder.queryMany(inst.split(','),from,to,tf,step,cuts,budget,venues,sums);
    const held=new Set(local.bars.map(b=>b.t));
    if(!local.bars.length)return older;
    if(older.step!==local.step)return local;
    const missing=older.bars.filter(b=>!held.has(b.t));
    if(older.venues){
      const names=[...new Set([...(local.venues??[]),...older.venues])];
      const indices=older.venues.map(id=>names.indexOf(id));
      for(const bar of missing)for(const parts of bar.venueRows??[]){
        for(let i=0;i<parts.length;i+=3)parts[i]=indices[parts[i]!]!;
      }
      local={...local,venues:names};
    }
    return {...local,bars:[...missing,...local.bars].sort((a,b)=>a.t-b.t)};
  }
  async depth(frame:ColumnsFrame){
    if(!this.heat || frame.stepMs<minute)return frame;
    const item=frame.instruments.find(m=>m.id==='binance:'+this.coin+'USDT');
    if(!item)return frame;
    const rows=await this.range('depth',frame.from,frame.to);
    if(!this.heat||!rows.length)return frame;
    const step=item.step||gridStepFor(rows[0]![1].data[0]![0]!);
    const windows=new Map<number,{samples:number;cells:Map<number,number[]>}>();
    const earliest=item.times[0]??Infinity;
    for(const [time,row] of rows){
      const at=Math.floor(time/frame.stepMs)*frame.stepMs;
      if(at>=earliest||at<frame.from)continue;
      const window=windows.get(at)??{samples:0,cells:new Map<number,number[]>()};
      window.samples++;
      for(const cell of row.data){
        const bin=Math.floor(cell[0]!/step),pair=window.cells.get(bin)??[0,0];
        pair[0]=pair[0]!+cell[1]!;pair[1]=pair[1]!+cell[2]!;
        window.cells.set(bin,pair);
      }
      windows.set(at,window);
    }
    const times:number[]=[],counts:number[]=[],samples:number[]=[],bins:number[]=[],bid:number[]=[],ask:number[]=[];
    for(const [time,window] of windows){
      times.push(time);counts.push(window.cells.size);samples.push(window.samples);
      for(const [bin,pair] of [...window.cells].sort(([a],[b])=>a-b)){
        bins.push(bin);bid.push(pair[0]!/window.samples);ask.push(pair[1]!/window.samples);
      }
    }
    if(!times.length)return frame;
    const combined={id:item.id,step,times:times.concat(item.times),counts:counts.concat(item.counts),samples:samples.concat(item.samples),
      bins:Int32Array.from([...bins,...item.bins]),bid:Float32Array.from([...bid,...item.bid]),ask:Float32Array.from([...ask,...item.ask])};
    return {...frame,instruments:frame.instruments.map(m=>m===item?combined:m)};
  }
}
