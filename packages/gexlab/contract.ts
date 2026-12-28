export const themes = ['dark','light','forest','futuristic','dark-dull','light-dull'] as const;
export interface Observation<T> { data:T; unit:string; source:string; asOfMs:number; gaps:string[] }
export interface ModuleProps {
  market: { symbol:string; venue:string; interval:string };
  language: 'zh'|'en';
  theme: typeof themes[number];
  host: {
    query?: (series:string, params:Record<string,string>, signal:AbortSignal) => Promise<Observation<unknown>>;
    openMarket?: (symbol:string)=>void;
  };
}
