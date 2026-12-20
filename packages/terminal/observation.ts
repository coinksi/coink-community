import type {Book, Pulse} from '../../src/feeds/types.ts';

export type Side='bids'|'asks';
export type Wall={side:Side;price:number;before:number|null;after:number|null};
export type Snapshot={market:string;symbol:string;observed:number;exchangeTime?:number;book:Book;taker?:Pulse['taker']};
export type Change={market:string;symbol:string;from:number;time:number;exchangeTime?:number;minimum:number;walls:Wall[];taker?:Pulse['taker'];previous?:Pulse['taker'];bid:number;ask:number};

// Absence outside the observed price span means unknown, not a zero-size order.
function size(rows:[number,number][],price:number){
  const amounts=new Map(rows);
  if(amounts.has(price))return amounts.get(price)!;
  const a=rows[0][0],b=rows.at(-1)![0];
  return price>=Math.min(a,b)&&price<=Math.max(a,b)?0:null;
}
export function changes(before:Snapshot,after:Snapshot,minimum:number):Change|undefined {
  if(before.market!==after.market||before.symbol!==after.symbol||after.observed<=before.observed||after.observed-before.observed>25000||!Number.isFinite(minimum)||minimum<=0)return;
  const walls:Wall[]=[];
  for(const side of ['bids','asks'] as const){
    const old=before.book[side],current=after.book[side];
    if(!old.length||!current.length)return;
    const prices=new Set([...old,...current].map(([p])=>p));
    for(const price of prices){
      const a=size(old,price),b=size(current,price);
      if(a===b||Math.max(a??0,b??0)*price<minimum)continue;
      walls.push({side,price,before:a,after:b});
    }
  }
  const magnitude=(w:Wall)=>Math.abs((w.after??0)-(w.before??0))*w.price;
  walls.sort((a,b)=>Number(a.before===null||a.after===null)-Number(b.before===null||b.after===null)||magnitude(b)-magnitude(a));
  return {market:after.market,symbol:after.symbol,from:before.observed,time:after.observed,exchangeTime:after.exchangeTime,minimum,walls:walls.slice(0,8),
    taker:after.taker,previous:before.taker,bid:after.book.bids[0][0],ask:after.book.asks[0][0]};
}
export function tradeResult(direction:'long'|'short',entry:number,exit:number,quantity:number,fees:number){
  if(![entry,exit,quantity,fees].every(Number.isFinite)||entry<=0||exit<=0||quantity<=0||fees<0)return;
  const net=(exit-entry)*quantity*(direction==='long'?1:-1)-fees;
  return Number.isFinite(net)?net:undefined;
}
