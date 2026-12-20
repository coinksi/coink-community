export const channels=['binance:spot','binance:perpetual','binance:funding','binance:interval','bybit:spot','bybit:perpetual'] as const;
export type Channel=typeof channels[number];
export type Venue='binance'|'bybit';
export type Kind='spot'|'perpetual';
export type Quote={
  key:string; venue:Venue; kind:Kind; symbol:string; base:string; observed:number;
  price:number; open:number; high:number; low:number; volume:number; change:number; range:number;
  funding?:number; next?:number; hours?:number; basis?:number;
};
const requests:Record<Channel,string>={
  'binance:spot':'https://data-api.binance.vision/api/v3/ticker/24hr',
  'binance:perpetual':'https://fapi.binance.com/fapi/v1/ticker/24hr',
  'binance:funding':'https://fapi.binance.com/fapi/v1/premiumIndex',
  'binance:interval':'https://fapi.binance.com/fapi/v1/fundingInfo',
  'bybit:spot':'https://api.bybit.com/v5/market/tickers?category=spot',
  'bybit:perpetual':'https://api.bybit.com/v5/market/tickers?category=linear',
};
const number=(v:unknown)=>typeof v==='number'||(typeof v==='string' && v.trim()) ? Number(v) : NaN;
const validTime=(at:number,now:number)=>at>now-120_000 && at<=now+15_000;
const interval=(v:unknown)=>{
  const hours=number(v);
  return hours>0 && hours<=24 ? hours:undefined;
};
type Row=Record<string,unknown>;
const object=(value:unknown):Row=>value && typeof value==='object'?value as Row:{};
type Packets = Partial<Record<Channel,unknown>>;
export type Snapshot={quotes:Quote[]; missing:Channel[]; checked:number};

export function snapshot(packets:Packets, now=Date.now()):Snapshot {
  const quotes=new Map<string,Quote>(), missing:Channel[]=[];
  const premiums=new Map<string,Row>(), hours=new Map<string,number|undefined>();
  const funding=packets['binance:funding'], schedule=packets['binance:interval'];
  if(Array.isArray(funding))for(const raw of funding){
    const row=object(raw);
    if(validTime(number(row.time),now) && typeof row.symbol==='string')premiums.set(row.symbol,row);
  }
  if(!premiums.size)missing.push('binance:funding');
  if(Array.isArray(schedule)){
    for(const raw of schedule){const row=object(raw);if(typeof row.symbol==='string')hours.set(row.symbol,interval(row.fundingIntervalHours));}
  }else missing.push('binance:interval');
  for(const channel of channels){
    if(channel==='binance:funding'||channel==='binance:interval')continue;
    const venue=channel.startsWith('binance')?'binance':'bybit', kind=channel.endsWith('spot')?'spot':'perpetual';
    const binance=venue==='binance', payload=packets[channel], body=object(payload);
    const rows=binance?payload:body.retCode===0?object(body.result).list:undefined;
    const before=quotes.size;
    if(Array.isArray(rows))for(const raw of rows){
      const item=object(raw), symbol=item.symbol;
      if(typeof symbol!=='string'||!/^[A-Z0-9]{1,24}USDT$/.test(symbol))continue;
      const observed=number(binance?item.closeTime:body.time);
      const price=number(item.lastPrice), open=number(binance?item.openPrice:item.prevPrice24h);
      const volume=number(binance?item.quoteVolume:item.turnover24h);
      const low=number(binance?item.lowPrice:item.lowPrice24h), high=number(binance?item.highPrice:item.highPrice24h);
      if(!validTime(observed,now)||![price,open,high,low,volume].every(x=>Number.isFinite(x)&&x>0)||high<low)continue;
      const key=`${channel}:${symbol}`;
      const q:Quote={key,venue,kind,base:symbol.slice(0,-4),symbol,observed,price,open,high,low,volume,
        change:100*(price/open-1), range:100*(high-low)/open};
      if(!Number.isFinite(q.change)||!Number.isFinite(q.range))continue;
      if(kind==='perpetual'){
        const premium=premiums.get(symbol);
        const rate=number(binance?premium?.lastFundingRate:item.fundingRate), next=number(binance?premium?.nextFundingTime:item.nextFundingTime);
        if(Number.isFinite(rate)&&next>now&&next<=now+86400000){
          q.funding=100*rate; q.next=next;
          // Binance fundingInfo only covers adjusted contracts; do not assume 8h for absent rows.
          q.hours=binance?hours.get(symbol):interval(item.fundingIntervalHour);
        }
        const spot=quotes.get(`${venue}:spot:${symbol}`);
        if(spot && Math.abs(spot.observed-observed)<=15_000)q.basis=100*(price/spot.price-1);
      }
      quotes.set(key,q);
    }
    if(quotes.size===before)missing.push(channel);
  }
  return {quotes:[...quotes.values()],missing,checked:now};
}

export async function scan(signal:AbortSignal, request:typeof fetch=fetch) {
  const packets:Packets={};
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(12_000)]);
  await Promise.allSettled(channels.map(async channel=>{
    const response=await request(requests[channel],{signal:timeout,credentials:'omit',cache:'no-store',redirect:'error'});
    if(response.ok)packets[channel]=await response.json();
  }));
  signal.throwIfAborted();
  return snapshot(packets);
}
