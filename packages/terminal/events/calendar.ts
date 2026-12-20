import Papa from 'papaparse';
import {z} from 'zod';

export const eventsKey='coink:events:v1';
export const limit=1500;
export const maxBytes=1024*1024;
export const funds={BTCUSDT:'https://farside.co.uk/bitcoin-etf-flow-all-data/',ETHUSDT:'https://farside.co.uk/ethereum-etf-flow-all-data/'};
export const columns=['kind','date','symbol','title','source','publishedAt','scheduledAt','value','unit','forecast','previous','ceiling'];
const day=z.iso.date();
const stamp=z.iso.datetime({offset:true}).refine(value=>{
  const offset=value.match(/[+-](\d\d):(\d\d)$/);
  return Number.isFinite(Date.parse(value)) && (!offset || +offset[1]<14 || (+offset[1]===14&&+offset[2]===0));
});
const amount=z.union([z.number(),z.string().regex(/^[+-]?(?:\d+\.?\d*|\.\d+)$/).transform(Number)]).pipe(z.number().finite());
const shape=z.object({
  kind:z.enum(['macro','unlock','etf']),date:day,symbol:z.string().trim().toUpperCase().regex(/^[A-Z0-9]{1,20}USDT$/),
  title:z.string().trim().min(1).max(140),source:z.string().trim().max(800).refine(s=>{
    try {const u=new URL(s);return u.protocol==='https:'&&!u.username&&!u.password;}catch{return false;}
  }),
  publishedAt:stamp.optional(),scheduledAt:stamp.optional(),value:amount.optional(),unit:z.string().trim().min(1).max(22).optional(),
  forecast:amount.optional(),previous:amount.optional(),ceiling:z.union([z.boolean(),z.enum(['true','false']).transform(s=>s==='true')]).optional(),
}).strict().superRefine((item,ctx)=>{
  const issue=(field:string)=>ctx.addIssue({code:'custom',message:field,path:[field]});
  if(item.kind!=='macro' && item.value===undefined)issue('value');
  if(item.kind==='unlock' && !(item.value!>0))issue('value');
  if(item.kind==='etf' && item.unit!=='USD')issue('unit');
  if(item.kind==='unlock' && item.unit!==item.symbol.slice(0,-4))issue('unit');
  if(item.ceiling && item.kind!=='unlock')issue('ceiling');
  if(item.publishedAt && Date.parse(item.publishedAt)>Date.now())issue('publishedAt');
});
export type EventRow=z.infer<typeof shape>;
export function eventId(item:EventRow){
  return JSON.stringify([item.kind,item.symbol,item.date,item.title,item.source]);
}
export function mergeEvents(current:EventRow[], incoming:EventRow[]){
  const index=new Map(current.map(item=>[eventId(item),item]));
  for(const item of incoming)index.set(eventId(item),item);
  if(index.size>limit)throw Error('size');
  return [...index.values()];
}

// A trading day or scheduled unlock date is not evidence of a publication time.
export function publication(item:EventRow, now=Date.now()) {
  const ms=item.publishedAt?Date.parse(item.publishedAt):NaN;
  return Number.isFinite(ms)&&ms<=now?ms:undefined;
}
export function readEvents(text:string):EventRow[]{
  if(!text.trim()||new TextEncoder().encode(text).length>maxBytes)throw Error('size');
  const raw=text.trim();
  let rows:unknown;
  if(raw.startsWith('[')){
    try{rows=JSON.parse(raw);}catch{throw Error('JSON');}
  }else{
    const input=Papa.parse<Record<string,string>>(raw,{header:true,skipEmptyLines:'greedy',delimiter:',',transformHeader:v=>v.trim()});
    if(input.errors.length||input.meta.fields?.some(f=>!columns.includes(f)))throw Error('CSV');
    rows=input.data.map(r=>Object.fromEntries(Object.entries(r).map(([k,v])=>[k,v.trim()]).filter(([,v])=>v!=='')));
  }
  if(!Array.isArray(rows)||!rows.length||rows.length>limit)throw Error('size');
  const parsed=rows.map((row,i)=>{
    const result=shape.safeParse(row);
    if(!result.success)throw Error(`#${i+1} · ${String(result.error.issues[0]?.path[0]??'format')}`);
    return result.data;
  });
  return mergeEvents([],parsed);
}

const months='Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec'.split(' ');
// Only the first and final columns are used; issuer counts and tickers change.
export function fromFundTable(text:string,symbol:keyof typeof funds):EventRow[]{
  if(new TextEncoder().encode(text).length>maxBytes)throw Error('size');
  const result:EventRow[]=[];
  for(const [i,line] of text.split(/\r?\n/).entries()){
    const cells=line.split('\t').map(s=>s.trim());
    if(!cells[0]||/^(date|total|average|maximum|minimum)$/i.test(cells[0]))continue;
    const d=cells[0].match(/^(\d{1,2}) ([A-Z][a-z]{2}) (\d{4})$/);
    const total=cells.at(-1)!;
    if(!d||cells.length<2)throw Error(`#${i+1} · date`);
    if(!total||total==='-')continue;
    const signed=total.startsWith('(')&&total.endsWith(')')?'-'+total.slice(1,-1):total;
    if(!/^-?(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d+)?$/.test(signed))throw Error(`#${i+1} · Total`);
    const millions=Number(signed.replaceAll(',',''));
    const date=`${d[3]}-${String(months.indexOf(d[2])+1).padStart(2,'0')}-${d[1].padStart(2,'0')}`;
    if(!day.safeParse(date).success||!Number.isSafeInteger(Math.round(millions*1_000_000)))throw Error(`#${i+1} · date / Total`);
    result.push({kind:'etf',symbol,date,source:funds[symbol],title:`US ${symbol.slice(0,-4)} spot ETF · Total`,unit:'USD',value:Math.round(millions*1_000_000)});
  }
  if(!result.length)throw Error('Date / Total');
  return mergeEvents([],result);
}
