import {useLayoutEffect,useRef,useState} from 'react';
import {chartRead} from '../../packages/mcp/chart-read';
import {storageScopeVersion} from '../../packages/local-storage/storage';
import type {Candle} from '../../shared/types';
import type {ChartExportContext} from '../chart-export';
import {useText} from '../language';

type WebTools={registerTool:(tool:ReturnType<typeof chartRead>,options:{signal:AbortSignal})=>void};
export function ShareChart({context,candles,revision}:{context?:ChartExportContext;candles:readonly Candle[];revision?:number}){
  const t=useText();
  const tools=(navigator as unknown as {modelContext?:WebTools}).modelContext;
  const controller=useRef<AbortController|null>(null);
  const [active,setActive]=useState(false);
  const [error,setError]=useState(false);
  useLayoutEffect(()=>{
    setActive(false);
    setError(false);
    return ()=>controller.current?.abort();
  },[context?.symbol,context?.interval,context?.exchangeSymbol,context?.view,context?.marketType,context?.source,
    context?.isDemo,context?.paneIndex,revision,context?.view==='snapshot'?context.capturedAt:undefined]);
  if(!tools?.registerTool || !context || context.isDemo!==false || context.view==='stale' || !candles.length)return null;
  const {source,exchangeSymbol,marketType,capturedAt,view}=context;
  if(!source||!['binance','bybit','okx'].includes(source)||!exchangeSymbol||!marketType||!capturedAt)return null;
  function approve(){
    if(active){controller.current?.abort();return;}
    if(!window.confirm(t('允许本页下一个 WebMCP 调用在 60 秒内读取一次 '+exchangeSymbol+' 的最近 120 根公开 K 线快照？',
      'Allow the next WebMCP call on this page to read the last 120 public '+exchangeSymbol+' candles once within 60 seconds?')))return;
    const grant=new AbortController();
    controller.current=grant;
    const version=storageScopeVersion();
    const timer=setTimeout(()=>grant.abort(),60000);
    window.addEventListener('pagehide',()=>grant.abort(),{signal:grant.signal});
    grant.signal.addEventListener('abort',()=>{clearTimeout(timer);setActive(false)},{once:true});
    const tool=chartRead({...context!,source:source!,exchangeSymbol:exchangeSymbol!,marketType:marketType!,capturedAt:capturedAt!,view:view as 'snapshot'|'current',revision},
      candles,()=>!grant.signal.aborted && storageScopeVersion()===version);
    try{
      tools!.registerTool({...tool,async execute(){try{return await tool.execute()}finally{setTimeout(()=>grant.abort(),0)}}},{signal:grant.signal});
      setError(false);setActive(true);
    }catch{grant.abort();setError(true);}
  }
  return <button type="button" aria-pressed={active} onClick={approve}>{active?t('撤销图表授权','Revoke chart'):error?t('重新授权图表','Retry sharing'):t('授权图表给 Agent','Share chart with agent')}</button>;
}
