import type {Candle} from '../../shared/types';

export type ChartScope={symbol:string;source:string;exchangeSymbol:string;marketType:string;interval:string;
  view:'snapshot'|'current';paneIndex?:number;revision?:number;capturedAt:number};

// WebMCP does not identify individual callers. A grant covers one read by the
// next browser tool call, in this tab only. No chart drawings or indicators.
export function chartRead(scope:ChartScope,candles:readonly Candle[],valid:()=>boolean,now=Date.now){
  const expires=now()+60000;
  const rows=candles.slice(-120).map(({time,open,high,low,close,volume})=>[time,open,high,low,close,volume]);
  let consumed=false;
  return {
    name:'coink_current_chart'+(scope.paneIndex===undefined?'':'_'+scope.paneIndex),
    description:'Read the approved public chart snapshot once. Columns are UTC seconds, open, high, low, close, volume. The last candle may be open.',
    inputSchema:{type:'object',properties:{},additionalProperties:false},
    async execute(){
      if(consumed||now()>=expires||!valid())throw Error('Chart approval expired');
      consumed=true;
      const {symbol,source,exchangeSymbol,marketType,interval,view,paneIndex,revision,capturedAt}=scope;
      const text=JSON.stringify({symbol,source,exchangeSymbol,marketType,interval,view,paneIndex,revision,capturedAt,rows});
      return {content:[{type:'text',text}]};
    },
  };
}
