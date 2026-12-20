import {methodInputSchema,type ExternalMethodInput} from '../../shared/research-methods.ts';
type Chain=NonNullable<ExternalMethodInput['options']>;
export type Expiry=Chain & {interest:Record<string,number>};
const months='JAN FEB MAR APR MAY JUN JUL AUG SEP OCT NOV DEC'.split(' ');
export function optionBook(data:unknown,base:string,now=Date.now()):Expiry[]{
  const response=data as {retCode:number;time:number;result:{list:Record<string,string>[]}};
  if(response?.retCode!==0||!Number.isSafeInteger(response.time)||Math.abs(response.time-now)>90000||!Array.isArray(response.result?.list))throw Error('No recent option book');
  const group=new Map<number,Expiry>();
  for(const item of response.result.list){
    const parts=String(item?.symbol).match(/^([A-Z0-9]+)-(\d{1,2})([A-Z]{3})(\d{2})-([0-9.]+)-([CP])(?:-USDT)?$/);
    if(!parts||parts[1]!==base||!item.markIv||!item.delta)continue;
    const month=months.indexOf(parts[3]);
    const expiryMs=Date.UTC(2000+Number(parts[4]),month,Number(parts[2]),8);
    if(month<0||new Date(expiryMs).getUTCMonth()!==month||expiryMs<=now)continue;
    const chain=group.get(expiryMs)??{source:'Bybit · markIv',observedAtMs:response.time,base,expiryMs,points:[],interest:{}} as Expiry;
    const point={type:parts[6]==='C'?'call' as const:'put' as const,strike:Number(parts[5]),delta:Number(item.delta),iv:Number(item.markIv)};
    if(!Number.isFinite(point.iv)||point.iv<=0||!Number.isFinite(point.delta)||Math.abs(point.delta)>1||!(point.strike>0))continue;
    chain.points.push(point);
    const oi=Number(item.openInterest);
    if(item.openInterest&&Number.isFinite(oi)&&oi>=0)chain.interest[point.type+point.strike]=oi;
    group.set(expiryMs,chain);
  }
  return [...group.values()].sort((a,b)=>a.expiryMs-b.expiryMs);
}
export function sampleJSON(value:string):ExternalMethodInput{
  if(value.length>900000)throw Error('File exceeds sample limit');
  return methodInputSchema.parse(JSON.parse(value));
}
