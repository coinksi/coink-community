import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ScanLine, X } from 'lucide-react';
import { z } from 'zod';
import { useText } from '../../src/language';
import { getScopedItem, setScopedItem, onStorageScopeChange, storageScopeVersion } from '../../src/storage';
import { terminalTarget } from '../../src/feeds/terminal';
import { directGet, feedTarget, readBars } from '../../src/feeds/mapper';
import type { TerminalFrame } from '../../shared/terminal-feed';
import { anchor, comparePair, eventStats, iso, receiveReview, observe, pct, type LabEvent, type Note, type Range } from './selection-lab';
import './selection.css';
import {IntervalLab} from './IntervalLab';

const storeKey='coink:selection-notes:v1';
const notesSchema=z.array(z.object({
  id:z.string(),created:z.number(),thesis:z.string(),invalidation:z.string(),outcome:z.enum(['open','supported','rejected','unclear']),review:z.string(),reviewed:z.number().optional(),
  scope:z.object({market:z.string(),interval:z.string(),from:z.number(),to:z.number()}),
  evidence:z.object({start:z.number(),end:z.number(),open:z.number(),close:z.number(),high:z.number(),low:z.number(),volume:z.number(),move:z.number(),count:z.number(),missing:z.number()}),
  event:z.object({title:z.string(),time:z.number(),source:z.string(),key:z.string()}).optional(),
}));
function loadNotes():Note[] {return notesSchema.parse(JSON.parse(getScopedItem(storeKey)||'[]'))}
const templates=[
  ['量价与突破','Price and volume','比较选区内外成交量、波动与突破后的延续性，指出失效条件。','Compare price and volume with the preceding window. Identify breakout follow-through and invalidation.'],
  ['订单流与吸收','Order flow','核对主动买卖、Delta、CVD 与价格反应；无法取得的足迹请标明缺口。','Compare aggressive flow, Delta and CVD with price response. Flag missing footprint data.'],
  ['现货与永续','Spot and perpetual','比较同所现货与永续的变动、基差、持仓量与资金费率，区分证据和解释。','Compare same-venue spot, perpetual, basis, open interest and funding. Separate observations from explanations.'],
  ['事件复盘','Event review','比较事件发布前后的成交量和价格变化，列出时间顺序及其他解释，不把相关性当作因果。','Compare price and volume before and after publication. List alternative explanations and avoid inferring causation.'],
] as const;
type Props={frame?:TerminalFrame;busy:boolean;onPick:(enabled:boolean)=>void;onDraft:(r:Range,text:string)=>void;onLocate:(r:Range)=>void};
export function SelectionLab({frame,busy,onPick,onDraft,onLocate}:Props){
  const t=useText(),modal=useRef<HTMLDialogElement>(null),latest=useRef(frame);latest.current=frame;
  const account=useRef(storageScopeVersion());
  const [snapshot,freeze]=useState<TerminalFrame>(),[selection,select]=useState<Range>(),[story,link]=useState<LabEvent>();
  const [template,choose]=useState(0),[notes,list]=useState<Note[]>([]),[message,say]=useState('');
  const [thesis,write]=useState(''),[invalidation,condition]=useState('');
  const [pair,showPair]=useState<ReturnType<typeof comparePair>>(),[loading,wait]=useState(false),[picking,pick]=useState(false);
  const pending=useRef<AbortController|null>(null), awaiting=useRef(false);
  function stop(){pending.current?.abort();wait(false);showPair(undefined)}
  function open(r?:Range,event?:LabEvent){
    const f=latest.current; stop();freeze(f);link(event);select(r??(f?anchor(f,event?3:12,event):undefined));choose(event?3:0);say('');
    try{list(loadNotes())}catch{list([]);say(t('记录不可读，请先导出浏览器备份。','Notes unavailable. Export your browser backup first.'))}
    if(!modal.current?.open)modal.current?.showModal();
  }
  useEffect(()=>{
    function picked(e:Event){
      const data=(e as CustomEvent).detail;
      if(data?.action!=='picked'||!awaiting.current)return;
      awaiting.current=false;pick(false);
      if(!data.clear&&data.focus?.market===latest.current?.id&&data.focus?.interval===latest.current?.interval)open(data.focus);
    }
    const unlisten=receiveReview(account.current,event=>open(undefined,event));
    window.addEventListener('coink:study-result',picked);
    const unbind=onStorageScopeChange(()=>{account.current=storageScopeVersion();modal.current?.close();stop();freeze(undefined);list([]);link(undefined);select(undefined);write('');condition('');awaiting.current=false;pick(false)});
    return ()=>{unbind();pending.current?.abort();unlisten();window.removeEventListener('coink:study-result',picked)};
  },[t]);
  useEffect(()=>{awaiting.current=false;pick(false)},[frame?.id,frame?.interval]);
  useEffect(()=>{
    if(!story||snapshot||!frame||!modal.current?.open||!frame.connected||frame.replay||!frame.rows.length)return;
    freeze(frame);select(anchor(frame,3,story));
  },[story,snapshot,frame]);
  const valid=!!snapshot&&!!selection&&snapshot.id===selection.market&&selection.interval===snapshot.interval&&snapshot.seriesInterval===snapshot.interval&&snapshot.id===snapshot.instrument&&!snapshot.replay;
  const data=valid?observe(snapshot.rows,selection,snapshot.observed):undefined;
  const reaction=valid&&story?eventStats(snapshot.rows,selection,snapshot.observed,story.time):undefined;
  const same=!!selection&&frame?.id===selection.market&&frame.interval===selection.interval&&!frame.replay;
  const target=snapshot&&terminalTarget(snapshot);
  const names={open:t('追踪中','Tracking'),supported:t('获支持','Supported'),rejected:t('已失效','Invalidated'),unclear:t('证据不足','Inconclusive')};
  function update(fn:(old:Note[])=>Note[]){
    if(account.current!==storageScopeVersion())return;
    try{const next=fn(loadNotes());setScopedItem(storeKey,JSON.stringify(next));list(next);say(t('已保存在当前浏览器。','Saved in this browser.'));return true}
    catch{say(t('无法保存，请检查浏览器存储。','Unable to save. Check browser storage.'));return false}
  }
  async function compare(){
    if(!target||!selection||!data||!snapshot)return;
    stop();const control=pending.current=new AbortController();wait(true);say('');
    try{
      const other=feedTarget(target.symbol,target.interval,target.source,target.type==='spot'?'perpetual':'spot');
      const {candles}=await readBars(other,directGet(control.signal),Math.min(500,data.count+2),data.end-1);
      if(control.signal.aborted)return;
      const rows=candles.map(c=>[c.time*1000,c.open,c.high,c.low,c.close,c.volume]);
      const aligned=target.type==='spot'?comparePair(snapshot.rows,rows,selection,snapshot.observed):comparePair(rows,snapshot.rows,selection,snapshot.observed);
      if(!aligned)throw Error();showPair(aligned);
    }catch{if(!control.signal.aborted)say(t('对照市场未返回完整同期数据，原选区保留。','Matching candles unavailable. Original selection retained.'))}
    finally{if(!control.signal.aborted)wait(false)}
  }
  const slot=document.getElementById('coink-history-switch');
  const openButton=<button type="button" className="switch-language" aria-label={t('选区研究','Range study')} onClick={()=>{if(picking){onPick(false);pick(false);awaiting.current=false}else open()}}><ScanLine size={15}/><span>{picking?t('拖选 · 取消','Drag · Cancel'):t('选区研究','Study')}</span></button>;
  const draft=selection&&data?[`${selection.market} · ${selection.interval} · ${iso(data.start)} — ${iso(data.end)} UTC`,story&&`${story.source} · ${iso(story.time)} UTC · ${story.title}`,t(templates[template][2],templates[template][3]),pair&&t(`区间现货 ${pct(pair.spot.move)}，永续 ${pct(pair.perp.move)}，末端基差 ${pct(pair.basis)}。`,`Spot ${pct(pair.spot.move)}, perpetual ${pct(pair.perp.move)}, closing basis ${pct(pair.basis)}.`),thesis&&t(`待核实假设：${thesis}`,`Hypothesis: ${thesis}`),invalidation&&t(`失效条件：${invalidation}`,`Invalidation: ${invalidation}`)].filter(Boolean).join('\n'):'';
  return <>{slot&&createPortal(openButton,slot)}
    <dialog className="selection-lab" ref={modal} onClose={stop} onKeyDown={e=>e.stopPropagation()}>
      <header><strong>{t('选区研究','Range study')}</strong><button type="button" aria-label={t('关闭','Close')} onClick={()=>modal.current?.close()}><X size={16}/></button></header>
      <div className="selection-body">
      {story&&<p>{story.source} · {iso(story.time)} UTC<br/>{story.title}</p>}
      <div className="selection-actions"><button type="button" disabled={busy||!frame||frame.replay} onClick={()=>{awaiting.current=true;pick(true);modal.current?.close();onPick(true)}}>{t('在主图拖选','Drag on chart')}</button>
      {[3,12,24].map(n=><button type="button" key={n} disabled={!frame} onClick={()=>{if(frame){stop();freeze(frame);select(anchor(frame,n,story));say('')}}}>{story?t(`前后 ${n} 根`,`±${n} bars`):t(`近 ${n} 根`,`${n} bars`)}</button>)}</div>
      <small>{selection?.market||frame?.id} · {selection?.interval||frame?.interval} · {t('仅已收盘 K 线','Closed bars only')}</small>
      {data&&selection?<>
        <p>{iso(data.start)} – {iso(data.end)} UTC · {data.count} {t('根','bars')}</p>
        {data.missing>0&&<p role="alert">{t(`缺少 ${data.missing} 根，统计只涵盖已加载部分。`,`Missing ${data.missing} bars. Partial data only.`)}</p>}
        <div className="selection-metrics">{[[t('涨跌','Move'),pct(data.move)],[t('最高','High'),data.high],[t('最低','Low'),data.low],[t('成交量','Volume'),Number(data.volume.toPrecision(7))]].map(([label,value])=><span key={label}>{label}<b>{value}</b></span>)}</div>
        {reaction&&<p>{t('发布前 / 后（剔除跨越发布时间的 K 线）','Before / after publication (straddling bar excluded)')} · {[reaction.before,reaction.post].map(r=>r&&!r.missing?`${pct(r.move)} (${r.count})`:'—').join(' / ')}<br/>{t('当前主图市场，不代表事件因果关系。','Current chart market. Timing alone does not imply causality.')}</p>}
        <button type="button" disabled={!target||!!data.missing||loading} onClick={()=>void compare()}>{loading?t('读取同期行情…','Loading…'):t('同所现货 · 永续对照','Compare spot and perpetual')}</button>
        {!target&&<small>{t('对照支持 Binance、OKX、Bybit 的标准 USDT 周期。','Comparison supports standard USDT intervals on Binance, OKX and Bybit.')}</small>}
        {pair&&<p>{t('现货','Spot')} {pct(pair.spot.move)} · {t('永续','Perp')} {pct(pair.perp.move)} · {t('收盘基差','Closing basis')} {pct(pair.basis)}</p>}
        <label>{t('研究模板','Research template')}<select value={template} onChange={e=>choose(Number(e.target.value))}>{templates.map(([zh,en],i)=><option key={zh} value={i}>{t(zh,en)}</option>)}</select></label>
        <p>{t(templates[template][2],templates[template][3])}</p>
        <label>{t('可验证的假设','Hypothesis')}<input maxLength={400} value={thesis} onChange={e=>write(e.target.value)}/></label>
        <label>{t('失效条件','Invalidation condition')}<input maxLength={400} value={invalidation} onChange={e=>condition(e.target.value)}/></label>
        <div className="selection-actions"><button type="button" disabled={!thesis.trim()||!invalidation.trim()} onClick={()=>{
          const item:Note={id:crypto.randomUUID(),scope:selection,evidence:data,thesis,invalidation,outcome:'open',review:'',created:Date.now(),event:story};
          if(update(old=>[item,...old])){write('');condition('')}
        }}>{t('保存并跟踪','Track hypothesis')}</button>
        <button type="button" disabled={!same||busy||!!data.missing} onClick={()=>{modal.current?.close();onDraft({...selection,from:data.start,to:data.end},draft)}}>{t('填入 AI 草稿','Prepare AI draft')}</button></div>
      </>:<p>{t('没有可用的已收盘 K 线。请确认已加载对应市场、时间和周期。','No closed bars available. Check the loaded market, time and interval.')}</p>}
      {message&&<p role="status">{message}</p>}
      <IntervalLab snapshot={snapshot} selection={selection} current={frame?.id} interval={frame?.interval} locate={r=>{modal.current?.close();onLocate(r)}}/>
      <h4>{t('假设追踪 · 本浏览器','Hypotheses · this browser')} ({notes.length})</h4>
      {notes.map(note=><details key={note.id}><summary>{names[note.outcome]} · {note.thesis}</summary>
        <small>{note.scope.market} · {note.scope.interval} · {iso(note.evidence.start)} – {iso(note.evidence.end)} UTC · {pct(note.evidence.move)}</small>
        <p>{note.invalidation}</p>{note.event&&<p>{note.event.source} · {note.event.title}</p>}
        <button type="button" disabled={note.scope.market!==frame?.id||note.scope.interval!==frame.interval} onClick={()=>{modal.current?.close();onLocate(note.scope)}}>{t('回看原区间','Locate window')}</button>
        <form onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);const outcome=String(form.get('state')) as Note['outcome'];const review=String(form.get('review')).trim();if(!review)return;update(old=>old.map(n=>n.id===note.id?{...n,outcome,review,reviewed:Date.now()}:n))}}>
          <select name="state" aria-label={t('结论','Verdict')} defaultValue={note.outcome}>{Object.entries(names).map(([v,n])=><option key={v} value={v}>{n}</option>)}</select>
          <input required name="review" maxLength={800} defaultValue={note.review} aria-label={t('复盘依据','Review evidence')} placeholder={t('填写复盘依据','Review evidence')}/>
          <button type="submit">{t('更新复盘','Save review')}</button>{note.reviewed&&<small>{iso(note.reviewed)} UTC</small>}
          <button type="button" onClick={()=>{if(confirm(t('删除这条假设？','Delete hypothesis?')))update(old=>old.filter(n=>n.id!==note.id))}}>{t('删除','Delete')}</button>
        </form></details>)}
      </div>
    </dialog></>;
}
