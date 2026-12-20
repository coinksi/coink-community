import {useEffect,useMemo,useRef,useState} from 'react';
import {createPortal} from 'react-dom';
import {useText} from '../../src/language';
import {download} from '../../src/api';
import {isGuestWorkspace,onStorageScopeChange,scopedStorageKey} from '../../src/storage';
import {feedTarget,venues} from '../../src/feeds/mapper';
import type {FeedTarget} from '../../src/feeds/types';
import type {TerminalFrame} from '../../shared/terminal-feed';
import {MARKET_INTERVALS,chartInterval,nextCandleTime} from '../../shared/market-intervals';
import {capture,recordings,recordId,forget,type Archive} from './recordings';
import {similar} from './interval-study';
import {iso,observe,pct,type Range} from './selection-lab';

type Props={snapshot?:TerminalFrame;selection?:Range;locate:(r:Range)=>void;current?:string;interval?:string};
const localInput=(n:number)=>iso(n).slice(0,16).replace(' ','T');
const endOf=(a:Archive)=>nextCandleTime(a.rows.at(-1)![0]/1000,chartInterval(a.interval)!)*1000;
export function IntervalLab({snapshot,selection,locate,current,interval}:Props){
  const t=useText();
  const scope=scopedStorageKey('interval-recordings-v1');
  const [archives,replace]=useState<Archive[]>([]),[selected,select]=useState(''),[notice,say]=useState('');
  const [from,begin]=useState(''),[to,end]=useState(''),[running,status]=useState<Record<string,string>>({});
  const writers=useRef(new Map<string,()=>void>()),revision=useRef(0);
  const [asset,symbol]=useState('BTC'),[source,venue]=useState<FeedTarget['source']>('binance');
  const [type,kind]=useState<FeedTarget['type']>('perpetual'),[period,timeframe]=useState<FeedTarget['interval']>('1m');
  const labels:Record<string,string>={initial:t('正在连接','Connecting'),partial:t('部分数据','Partial'),live:t('采样中','Sampling'),offline:t('断开 · 自动重试','Offline · retrying'),storage:t('未写入 · 检查存储','Write failed · check storage')};
  async function refresh(){
    const token=++revision.current;
    try{const data=await recordings(scope);if(token===revision.current){replace(data);say('')}}
    catch{if(token===revision.current)say(t('无法读取本地录制，请检查浏览器存储权限。','Check browser storage permission.'))}
  }
  useEffect(()=>{
    function close(){revision.current++;for(const stop of writers.current.values())stop();writers.current.clear()}
    const unsubscribe=onStorageScopeChange(()=>{close();replace([]);select('');status({});begin('');end('')});
    return ()=>{close();unsubscribe()};
  },[scope]);
  function pause(key:string){writers.current.get(key)?.();writers.current.delete(key);status(prev=>{const copy={...prev};delete copy[key];return copy})}
  function start(target:FeedTarget){
    if(isGuestWorkspace()||scope!==scopedStorageKey('interval-recordings-v1'))return;
    const key=recordId(target);
    if(writers.current.has(key))return;
    if(writers.current.size>=3){say(t('最多同时录制三个市场，请先暂停一个。','Pause one of the three active markets first.'));return}
    say('');
    writers.current.set(key,capture(scope,target,(state,value)=>{
      status(prev=>({...prev,[key]:state}));
      if(value){replace(prev=>[...prev.filter(a=>recordId(a.target)!==key),value].sort((a,b)=>recordId(a.target).localeCompare(recordId(b.target))))}
    }));
  }
  function add(){
    try{
      const base=asset.trim().toUpperCase();if(!/^[A-Z0-9]{2,16}$/.test(base))throw Error();
      start(feedTarget(base+'USDT',period,source,type));
    }catch{say(t('请输入基础币种，例如 ETH。','Enter a base asset such as ETH.'))}
  }
  const archive=archives.find(a=>recordId(a.target)===selected);
  const equal=selection&&snapshot&&snapshot.id===selection.market&&snapshot.instrument===snapshot.id&&selection.interval===snapshot.seriesInterval;
  const selectedScope=archive&&from&&to?{market:archive.market,interval:archive.interval,from:Date.parse(from+'Z'),to:Date.parse(to+'Z')}:undefined;
  const range=selectedScope??(!archive&&equal?selection:undefined);
  const rows=archive?.rows??snapshot?.rows??[];
  const asOf=archive?.updated??snapshot?.observed??0;
  const summary=range?observe(rows,range,asOf):undefined;
  const matches=useMemo(()=>range?similar(rows,range,asOf):[],[rows,range?.from,range?.to,range?.market,range?.interval,asOf]);
  const samples=archive?.samples.filter(s=>range&&s.time>=range.from&&s.time<range.to)??[];
  const last=samples.findLast(s=>s.book),flows=samples.filter(s=>s.taker);
  const locationAllowed=current===range?.market&&interval===range?.interval;
  const slot=document.getElementById('coink-history-switch');
  const pickArchive=(a:Archive)=>{
    select(recordId(a.target));
    if(a.rows.length){begin(localInput(a.rows.at(-12)?.[0]??a.rows[0][0]));end(localInput(endOf(a)))}
    else {begin('');end('')}
  };
  return <>
    {slot&&Object.keys(running).length>0&&createPortal(<small role="status">{t('本地录制','Recording')} · {Object.keys(running).length}</small>,slot)}
    <details onToggle={e=>{if(e.currentTarget.open)void refresh()}}><summary>{t('相似行情 · 区间研究与多市场录制','Similar windows · interval research and recording')}</summary>
      <p>{t('默认对照主图选区。选择录制可按 UTC 自定义区间；只统计已收盘 K 线，起点包含、终点不含。','The chart selection is used by default. Select a recording to set a UTC window. Closed bars only, end exclusive.')}</p>
      {archive&&<><p>{selected} · {t('本地录制','Local archive')}</p>
        <label>{t('起始 UTC','From UTC')}<input type="datetime-local" value={from} onChange={e=>begin(e.target.value)}/></label>
        <label>{t('截止 UTC','To UTC')}<input type="datetime-local" value={to} onChange={e=>end(e.target.value)}/></label>
        <button type="button" onClick={()=>select('')}>{t('返回主图选区','Use chart selection')}</button>
        {summary?<p>{iso(summary.start)} – {iso(summary.end)} UTC<br/>{t(`已记录 ${summary.count} 根 · 缺失 ${summary.missing} · 涨跌`,`Bars ${summary.count} · Missing ${summary.missing} · Move`)} {pct(summary.move)}<br/>{t('最高 / 最低 / 成交量','High / low / volume')} · {summary.high} / {summary.low} / {Number(summary.volume.toPrecision(7))}</p>:<p>{t('区间不含已收盘 K 线。','No closed bars in this range.')}</p>}
        <p>{t('深度 / 主动成交样本','Depth / taker samples')} · {samples.filter(s=>s.book).length} / {flows.length}</p>
        {last?.book&&<p>{t('最近盘口买一 / 卖一','Last bid / ask')} · {last.book.bids[0][0]} / {last.book.asks[0][0]} · {iso(last.exchangeTime??last.time)} UTC</p>}
        {flows.length>0&&<p>{t('最近主动买 / 卖','Last taker buy / sell')} · {flows.at(-1)!.taker!.buy} / {flows.at(-1)!.taker!.sell} · {flows.at(-1)!.taker!.seconds}s · {iso(flows.at(-1)!.time)} UTC</p>}
        {range&&summary&&locationAllowed&&<button type="button" onClick={()=>locate(range)}>{t('主图定位','Locate on chart')}</button>}
      </>}
      <h4>{t('同市场历史相似段','Earlier windows on this market')}</h4>
      <small>{t('按各根开收对数涨跌的均方根差排序，误差越小越近。只使用区间之前的连续样本，后一根仅供回看，不作预测。','Ranked by RMS differences of bar log returns. Lower is closer. Continuous earlier samples only. Next bar is historical, not a prediction.')}</small>
      {matches.length&&range?matches.map(m=><p key={m.from}>{iso(m.from)} – {iso(m.to)} UTC<br/>{t('误差','Error')} {m.error.toFixed(3)}% · {t('区间','Window')} {pct(m.move)} · {t('后一根','Next bar')} {pct(m.next)}{' '}
        {locationAllowed&&<button type="button" onClick={()=>locate({...range,from:m.from,to:m.to})}>{t('定位','Locate')}</button>}
        {archive&&<button type="button" onClick={()=>{begin(localInput(m.from));end(localInput(m.to))}}>{t('查看区间','Inspect')}</button>}</p>):<p>{t('需 3–128 根连续选区及更早的完整对照区间。','Select 3–128 consecutive bars with sufficient preceding history.')}</p>}
      <h4>{t('前台录制 · 当前浏览器','Foreground recording · current browser')}</h4>
      <small>{t('最多同时 3 个市场。每分钟读取最近 120 根并保留 2048 根收盘 K 线；另存最多 1440 次五档盘口和近期主动成交汇总。属于定时采样，不是完整订单流。离开工作区、刷新或关闭页面将停止；后台可能缺失，请手动恢复。','Up to 3 markets. Every minute read 120 bars; keep 2,048 closed bars and 1,440 top-five book / taker snapshots. Sampled, not a full order flow. Leaving, refresh or closing stops collection. Background gaps are possible. Resume manually.')}</small>
      <div className="selection-actions">
        <input aria-label={t('基础币','Base asset')} maxLength={16} size={8} value={asset} onChange={e=>symbol(e.target.value)}/><span>/ USDT</span>
        <select aria-label={t('交易所','Exchange')} value={source} onChange={e=>venue(e.target.value as FeedTarget['source'])}>{venues.map(v=><option key={v}>{v}</option>)}</select>
        <select aria-label={t('合约类型','Market type')} value={type} onChange={e=>kind(e.target.value as FeedTarget['type'])}><option value="spot">{t('现货','Spot')}</option><option value="perpetual">{t('永续','Perpetual')}</option></select>
        <select aria-label={t('周期','Interval')} value={period} onChange={e=>timeframe(e.target.value as FeedTarget['interval'])}>{MARKET_INTERVALS.map(v=><option key={v}>{v}</option>)}</select>
        <button type="button" disabled={isGuestWorkspace()} onClick={add}>{t('开始录制','Start')}</button>
      </div>
      {Object.entries(running).map(([key,state])=><p key={key}>{key} · {labels[state]} <button type="button" onClick={()=>pause(key)}>{t('暂停','Pause')}</button></p>)}
      {notice&&<p role="status">{notice}</p>}
      {archives.map(a=>{const key=recordId(a.target);return <section key={key}><strong>{key}</strong><small>{a.rows.length?`${iso(a.rows[0][0])} – ${iso(endOf(a))} UTC`:t('暂无 K 线','No bars')} · {a.rows.length} {t('根','bars')} · {a.samples.length} {t('次采样','samples')}</small>
      <div className="selection-actions"><button type="button" onClick={()=>pickArchive(a)}>{t('研究区间','Inspect range')}</button>
      {!running[key]&&<button type="button" onClick={()=>start(a.target)}>{t('恢复录制','Resume')}</button>}
      <button type="button" onClick={()=>download(`coink-${a.target.symbol}-${a.updated}.json`,JSON.stringify({kind:'coink-market-recording-v1',...a}),'application/json')}>{t('导出','Export')}</button>
      {!running[key]&&<button type="button" onClick={async()=>{if(!confirm(t('删除该市场的本地录制？','Delete this local recording?')))return;try{await forget(scope,key);if(key===selected)select('');void refresh()}catch{say(t('删除未完成','Deletion failed'))}}}>{t('删除','Delete')}</button>}</div></section>})}
    </details></>;
}
