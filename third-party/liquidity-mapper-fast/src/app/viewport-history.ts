import { HistoryBatch, waitForViewport, type DisplayGrant as Ticket, type Slice } from './history-batch.ts';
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
  sizes:FootprintMinuteRow[];liquidations:Liquidation[];flow:{id:string;seconds:[number,number,number,number][]}[]};
type Kind=keyof Layers;
type Entry<K extends Kind>=[number,{data:Layers[K];partial?:string[]}];
const blockSize=15*minute;
const minuteOf=(t:number)=>Math.floor(t/minute)*minute;
const pageLimit=96;
// A rolling day of order summaries can straddle 97 quarter-hour pages.
const sizePageLimit=day/blockSize+1;

export class ViewportHistory {
  static forCoin(coin:string){
    return mirror && access && ['BTC','ETH'].includes(coin) ? new ViewportHistory(coin) : null;
  }
  private grant?: Ticket;
  private renewing?: Promise<Ticket>;
  private retryAt=0;
  private pages=new Map<string,{expires:number;value:Promise<Entry<Kind>[]>}>();
  private sizePages=new Map<string,{expires:number;value:Promise<Entry<Kind>[]>}>();
  private controller=new AbortController();
  private batch?:HistoryBatch<Entry<Kind>>;
  private opened=Date.now();
  private gaps=new Set<Kind>();
  get incomplete(){return [...this.gaps].some(k=>k==='depth'?this.heat:k==='footprint'?this.footprint:true);}
  heat=false;
  footprint=false;
  constructor(private coin:string){}
  cancel(){
    this.controller.abort();
    delete this.batch;
    this.controller=new AbortController();
    this.pages.clear();
    this.sizePages.clear();
    this.gaps.clear();
  }
  private async ticket(expired?:Ticket){
    if(expired && this.grant===expired){delete this.grant;this.pages.clear();this.sizePages.clear();}
    if(this.retryAt>Date.now())throw Error('Display temporarily unavailable');
    if(this.grant && this.grant.ticketExpires>Date.now()+5000)return this.grant;
    if(this.renewing)return this.renewing;
    let initial:Ticket|undefined;
    try{
      if(parent!==window && window.name.startsWith('coink-map:')){
        const host=parent as Window & {initialChartAccess?:(frame:Window)=>Ticket|undefined};
        initial=host.initialChartAccess?.(window);
      }
    }catch{/* Standalone charts acquire their own grant. */}
    const owner=window.name.startsWith('coink-map:')?window.name.slice('coink-map:'.length):'';
    return this.renewing=(initial?Promise.resolve(Response.json(initial)):fetch(access!,{cache:'no-store',signal:AbortSignal.timeout(7000),redirect:'error',headers:owner?{'X-Coink-Workspace':owner}:{}}))
      .then(async response=>{
        if(!response.ok)throw Error('Display authorization unavailable');
        const ticket:Ticket=await response.json();
        if(!ticket.uid || (owner && ticket.uid!==owner) || !ticket.ticket || ticket.origin!==new URL(mirror).origin || !(ticket.ticketExpires>Date.now()))throw Error('Invalid display grant');
        this.pages.clear();
        this.sizePages.clear();
        return this.grant=ticket;
      }).catch(error=>{this.retryAt=Date.now()+60000;throw error;}).finally(()=>{delete this.renewing;});
  }
  private async range<K extends Kind>(kind:K,from:number,to:number,filters:Pick<Slice,'min'|'price'|'ids'>={}):Promise<Entry<K>[]> {
    const signal=this.controller.signal;
    const heavy=kind==='footprint'||kind==='depth'||kind==='flow'||kind==='sizes';
    const end=Math.min(Math.ceil(to/minute)*minute,minuteOf(this.opened));
    const limit=kind==='sizes'?day:(heavy?4:8)*hour;
    const start=Math.max(minuteOf(from),minuteOf(Date.now()-(heavy?day:7*day)),end-limit);
    if(start>=end)return [];
    this.gaps.add(kind);
    const grant=await waitForViewport(this.ticket(),signal);
    signal.throwIfAborted();
    const batch=this.batch??=new HistoryBatch<Entry<Kind>>(this.coin,new URL('layers',mirror).href,old=>this.ticket(old),signal);
    const requests:Promise<Entry<Kind>[]>[]=[];
    const pages=kind==='sizes'?this.sizePages:this.pages;
    const capacity=kind==='sizes'?sizePageLimit:pageLimit;
    for(let at=Math.floor((end-1)/blockSize)*blockSize;at+blockSize>start;at-=blockSize){
      const stop=Math.min(at+blockSize,minuteOf(this.opened));
      const slice={kind,from:at,to:stop,...filters};
      const key=JSON.stringify([grant.uid,slice]);
      let page=pages.get(key);
      if(!page || page.expires<=Date.now()){
        if(!page && pages.size>=capacity)pages.delete(pages.keys().next().value!);
        const value=batch.read(slice);
        page={value,expires:Math.min(grant.ticketExpires,Date.now()+(stop>Date.now()-minute?30000:hour))};
        pages.set(key,page);
        value.catch(error=>{
          if(pages.get(key)?.value===value)pages.delete(key);
          if(!signal.aborted)this.retryAt=Math.max(this.retryAt,Date.now()+(error?.status===429?60000:10000));
        });
      }
      requests.push(page.value);
    }
    const rows=await Promise.all(requests);
    signal.throwIfAborted();
    if(this.grant?.uid!==grant.uid)throw Error('Account changed');
    const result=rows.flat().filter(([t])=>t>=start&&t<end) as Entry<K>[];
    if(kind==='liquidations'||(result.length===(end-start)/minute && start<=minuteOf(from) && !result.some(([,row])=>row.partial?.length)))this.gaps.delete(kind);
    return result.sort((a,b)=>a[0]-b[0]);
  }
  async prints(local:Print[],from:number,to:number,min=25000,price?:[number,number]){
    const rows=await this.range('prints',from,to,{price,min:Math.max(0,min)});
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
  async sizeHistory(ids:string[],windows:number[]){
    const end=minuteOf(Date.now())+minute;
    const from=end-Math.max(0,...windows)*minute;
    if(!ids.length || from>=minuteOf(this.opened))return [];
    const wanted=new Set(ids);
    const rows=await this.range('sizes',from,end);
    return rows.flatMap(([,row])=>row.data.filter(item=>wanted.has(item.inst)));
  }
  async flow(local:FlowFrame,ids:string[]){
    const needed=[...new Set(ids)].sort();
    if(!needed.length)return local;
    const starts=new Map(local.instruments.map(item=>[item.id,item.t0]));
    const missing=needed.filter(id=>(starts.get(id)??minuteOf(this.opened))>minuteOf(local.from));
    if(!missing.length)return local;
    const edge=Math.max(...missing.map(id=>starts.get(id)??minuteOf(this.opened)));
    const rows=await this.range('flow',local.from,Math.min(local.to,edge),{ids:missing});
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
    const [rows,warm]=await Promise.all([this.range('absorption',from,to),
      since<from||to<minuteOf(this.opened)?this.range('absorption',since,Date.now()):[]]);
    if(warm.length){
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
    if((!sums && !this.footprint) || tf<minute)return local;
    const rows=await this.range(sums?'sizes':'footprint',from,to);
    if(!rows.length)return local;
    // Use the recorder's cold-minute path for summaries with no price bins.
    const recorder=new FootprintRecorder({
      load:()=>rows.flatMap(([,r])=>r.data),save(){},close(){},
      ...(sums?{range:()=>[]}:{}),
    },Date.now,day,1,sums?0:day);
    const older=recorder.queryMany(inst.split(','),from,to,tf,step,cuts,budget,venues,sums);
    const held=new Set(local.bars.map(b=>b.t));
    if(!local.bars.length)return older;
    if(!sums && older.step!==local.step)return local;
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
