import { useEffect, useRef, useState } from 'react';
import type { Market } from '../../src/api';
import type { MarketData } from '../../shared/types';
import { useText } from '../../src/language';
import { analysisMethodLabel } from '../../shared/analysis-method-labels';
import { PROFESSIONAL_METHODS, researchRequirements, type ProfessionalMethod, type MethodStudy } from '../../shared/research-methods';
import { researchMethod } from '../../shared/method-calculation';
import { publicDerivatives, publicOrderFlow } from '../market-data/public-market';
import './method-panel.css';

export default function MethodPanel({market}:{market?:Market}) {
  const t=useText();
  const [method,select]=useState<ProfessionalMethod>('市场轮廓');
  const [anchor,setAnchor]=useState('');
  const [answer,show]=useState<MethodStudy>();
  const [message,note]=useState('');
  const [busy,setBusy]=useState(false);
  const current=useRef<AbortController | undefined>(undefined);
  const key=[market?.source,market?.symbol,market?.market?.type,market?.interval].join(':');
  useEffect(()=>{
    show(undefined);note('');setBusy(false);
    return ()=>current.current?.abort();
  },[key,method,anchor]);
  async function calculate(){
    if(!market||busy)return;
    const control=new AbortController();current.current=control;
    setBusy(true);note('');show(undefined);
    try {
      if(!['binance','bybit','okx'].includes(market.source)||market.isDemo)throw Error();
      const snapshot={...market} as MarketData;
      const options:NonNullable<Parameters<typeof researchMethod>[2]>={};
      if(method==='锚定VWAP'&&anchor)options.anchorTime=Number(anchor);
      if(method==='成交量分布'&&snapshot.source==='binance'&&snapshot.market?.type==='spot'){
        snapshot.orderFlow=await publicOrderFlow(snapshot.symbol,snapshot.source,snapshot.updatedAt*1000,control.signal,undefined,snapshot.market);
      }
      if(method==='合约持仓与杠杆结构'||method==='现货与永续基差'){
        options.derivatives=await publicDerivatives(snapshot.symbol,control.signal);
      }
      if(!control.signal.aborted)show(researchMethod(snapshot,method,options));
    }catch{if(!control.signal.aborted)note(t('无法取得对应行情，请检查市场与网络后重试。','Market unavailable. Check the instrument or connection and retry.'))}
    finally{if(!control.signal.aborted)setBusy(false)}
  }
  return <div className="method-panel">
    <nav>{PROFESSIONAL_METHODS.map(m=><button key={m} aria-pressed={method===m} onClick={()=>{setAnchor('');select(m)}}>{analysisMethodLabel(m,t)}</button>)}</nav>
    <section><strong>{market?`${market.source} · ${market.symbol} · ${market.market?.type??''} · ${market.interval}`:t('等待当前主图的实时行情','Waiting for a live chart')}</strong>
      <p>{researchRequirements[method]}</p>
      {method==='锚定VWAP'&&<label>{t('起点 · UTC','Anchor · UTC')} <select value={anchor} onChange={e=>setAnchor(e.target.value)}><option value="">{t('窗口起点','Window start')}</option>{market?.candles.slice(0,-1).reverse().map(c=><option key={c.time} value={c.time}>{new Date(c.time*1000).toISOString().slice(0,16).replace('T',' ')}</option>)}</select></label>}
      <button disabled={!market||busy} className="button" onClick={calculate}>{busy?t('读取中…','Loading…'):t('计算快照','Calculate snapshot')}</button>
      <small>{t('使用行情和本地规则，不调用模型。','Market data and local rules only. No model calls.')}</small>
      {message&&<p role="alert">{message}</p>}
      {answer&&<article aria-live="polite"><strong>{answer.status==='available'?t('已计算','Calculated'):answer.status==='partial'?t('部分可用','Partial'):t('资料不足','Insufficient data')}</strong>
        <p>{new Date(answer.window.from*1000).toISOString()} — {new Date(answer.window.to*1000).toISOString()}</p>
        {answer.evidence.map((e,i)=><p key={i}>{e}</p>)}
        {answer.levels.map((l,i)=><div key={i}>{l.label} · {l.price}</div>)}
        {answer.limitations.map((v,i)=><p key={i}><small>{v}</small></p>)}
      </article>}
    </section>
  </div>;
}
