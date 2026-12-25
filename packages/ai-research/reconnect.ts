import {challenge,type Challenge} from '../../shared/study-inspection.ts';
import {splitMarketSymbol} from '../../shared/market-symbol.ts';

export function pendingInspections(value:unknown,symbol:string){
  const parsed=challenge.array().max(8).safeParse(value);
  if(!parsed.success)return [];
  const base=splitMarketSymbol(symbol)?.base;
  return parsed.data.filter(job=>job.base===base &&
    job.task.from<job.task.to && job.task.to<=job.cut && job.cut<=job.observed);
}

export function activeInspections(approved:Challenge[],live:Challenge[]){
  const current=new Set(live.map(job=>JSON.stringify(job)));
  return approved.filter(job=>current.has(JSON.stringify(job)));
}
