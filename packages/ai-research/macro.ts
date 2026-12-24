import {z} from 'zod';

const indicators={
  gdp_growth:'NY.GDP.MKTP.KD.ZG',
  inflation:'FP.CPI.TOTL.ZG',
  unemployment:'SL.UEM.TOTL.ZS',
  real_interest:'FR.INR.RINR',
};
export const macroFields={
  country:z.enum(['USA','CHN','JPN','DEU','GBR','FRA','IND','BRA','CAN','AUS','KOR','WLD']),
  measure:z.enum(['gdp_growth','inflation','unemployment','real_interest']),
};
const input=z.object(macroFields).strict();
const result=z.tuple([
  z.object({sourceid:z.literal('2'),lastupdated:z.string().date()}),
  z.array(z.object({indicator:z.object({id:z.string()}),countryiso3code:z.string(),
    date:z.string().regex(/^[0-9]{4}$/),value:z.number().finite().nullable()})).min(1).max(20),
]);

// The public series include revisions. Never use them as point-in-time backtest inputs.
export async function annualMacro(raw:z.infer<typeof input>,cutoff:number,signal:AbortSignal,send=fetch) {
  const {country,measure}=input.parse(raw);
  const code=indicators[measure];
  const url='https://api.worldbank.org/v2/country/'+country+'/indicator/'+code+'?format=json&per_page=20&source=2';
  const response=await send(url,{redirect:'error',signal:AbortSignal.any([signal,AbortSignal.timeout(12_000)])});
  if (!response.ok) throw Error('World Bank data unavailable');
  const [meta,items]=result.parse(await response.json());
  const retrievedAt=Date.now();
  if (Date.parse(meta.lastupdated)>Math.min(cutoff,retrievedAt)) throw Error('Series revised after cutoff');
  const years=new Set<string>();
  for (const row of items) {
    if (row.countryiso3code!==country || row.indicator.id!==code || years.has(row.date)) throw Error('Inconsistent annual series');
    years.add(row.date);
  }
  const observations=items.filter(row=>Number(row.date)<new Date(cutoff).getUTCFullYear())
    .map(({date,value})=>({year:Number(date),value})).sort((a,b)=>a.year-b.year);
  if (!observations.some(row=>row.value!==null)) throw Error('No annual observations');
  return {source:'World Bank WDI',url,code,country,measure,unit:'%',frequency:'annual',
    revisedThrough:meta.lastupdated,retrievedAt,observations,
    limitation:'Latest vintage, may be revised. No publication timestamps. Do not use for historical trading signals. Null means unavailable.'};
}
