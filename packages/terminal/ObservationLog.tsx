import {useEffect,useRef,useState,type FormEvent} from 'react';
import {z} from 'zod';
import type {TerminalFrame} from '../../shared/terminal-feed';
import type {WorkerUpdate} from '../../src/feeds/types';
import {terminalTarget} from '../../src/feeds/terminal';
import {api,download} from '../../src/api';
import {useText} from '../../src/language';
import {getScopedItem,setScopedItem,onStorageScopeChange,storageScopeVersion,scopedStorageKey,isGuestWorkspace} from '../../src/storage';
import {iso} from './selection-lab';
import {changes,tradeResult,type Snapshot,type Change} from './observation';
import './observation.css';

const journalKey='coink:research-journal:v1',watchKey='coink:liquidity-watch:v1';
const time=z.number().int().positive().max(8640000000000000);
const flow=z.object({buy:z.number(),sell:z.number(),seconds:z.number()});
const record=z.object({market:z.string(),symbol:z.string(),time,from:time,exchangeTime:time.optional(),minimum:z.number(),bid:z.number(),ask:z.number(),
  walls:z.array(z.object({side:z.enum(['bids','asks']),price:z.number(),before:z.number().nullable(),after:z.number().nullable()})).max(8),previous:flow.optional(),taker:flow.optional()});
const trade=z.object({direction:z.enum(['long','short']),entry:z.number().positive(),exit:z.number().positive(),quantity:z.number().positive(),fees:z.number().nonnegative()});
const note=z.object({id:z.string(),time,symbol:z.string(),market:z.string(),body:z.string(),result:z.string(),tags:z.string(),created:time,source:z.string().optional(),trade:trade.optional(),observation:record.optional()});
const ledger=z.object({items:z.array(trade.extend({id:z.string(),symbol:z.string(),notes:z.string(),createdAt:z.number(),settlement:z.object({reversedAt:z.number().optional(),closedAt:z.number()}).optional()}))});
const hypotheses=z.array(z.object({id:z.string(),scope:z.object({market:z.string(),interval:z.string(),from:time}),thesis:z.string(),review:z.string()}));
const num=(x:number)=>Number(x.toPrecision(7)).toLocaleString(undefined,{maximumSignificantDigits:7});
type Note=z.infer<typeof note>;
type Props={frame?:TerminalFrame;onLocate:(symbol:string,timeMs:number)=>void};
function read<T>(key:string,schema:z.ZodType<T>){return schema.parse(JSON.parse(getScopedItem(key)??'[]'))}

function Evidence({item}:{item:Change}){
  const t=useText();
  const amount=(value:number|null)=>value===null?t('档外','Outside'):num(value);
  const rolling=(x?:Change['taker'])=>x?`${num(x.buy)} / ${num(x.sell)} (${x.seconds}s)`:'—';
  return <>
    <small>{item.market} · {iso(item.from)} – {iso(item.time)} UTC</small>
    <p>{t('买一 / 卖一','Best bid / ask')} {num(item.bid)} / {num(item.ask)} · {t('墙阈值','Wall threshold')} {num(item.minimum)} USDT</p>
    <p>{t('主动买 / 卖 · 上次 → 本次','Taker buy / sell · prior → current')}<br/>{rolling(item.previous)} → {rolling(item.taker)}</p>
    {item.walls.length ? item.walls.map(w=><div className="ol-level" key={w.side+w.price}>
      <span>{w.side==='bids'?t('买','Bid'):t('卖','Ask')} {num(w.price)}</span><span>{amount(w.before)} → {amount(w.after)}</span>
      <strong>{w.before===null||w.after===null?'—':`${w.after>w.before?'+':''}${num((w.after-w.before)*w.price)} USDT`}</strong>
    </div>):<small>{t('本次没有达到阈值的变化。','No qualifying change.')}</small>}
  </>;
}
export default function ObservationLog({frame,onLocate}:Props){
  const t=useText(),[scope,account]=useState(storageScopeVersion);
  const [tab,page]=useState<'liquidity'|'journal'>('liquidity'), [watch,setWatch]=useState(''),[minimum,setMinimum]=useState('100000');
  const [samples,show]=useState<Change[]>([]),[state,setState]=useState<'waiting'|'live'|'offline'>('waiting');
  const [history,list]=useState<Change[]>([]),[notes,entries]=useState<Note[]>([]),[draft,edit]=useState<Partial<Note>>({});
  const [query,search]=useState(''),[message,say]=useState(''),[revision,bump]=useState(0),[manual,loadManual]=useState<z.infer<typeof ledger>['items']>([]);
  const [ideas,loadIdeas]=useState<z.infer<typeof hypotheses>>([]),[kind,mode]=useState<'research'|'trade'>('research');
  const limit=useRef(Number(minimum));limit.current=Number(minimum);
  const target=frame&&!frame.replay?terminalTarget(frame):undefined;
  const ready=Number.isFinite(limit.current)&&limit.current>0;
  const active=!!watch&&watch===frame?.id&&!!target&&ready;
  function reload(){
    try{entries(read(journalKey,note.array()));list(read(watchKey,record.array()));loadIdeas(read('coink:selection-notes:v1',hypotheses))}
    catch{say(t('部分资料无法读取。请保留现有备份。','Some data could not be read. Retain your backup.'))}
  }
  useEffect(()=>{
    reload();
    const sync=(e:StorageEvent)=>{if(!e.key||[journalKey,watchKey,'coink:selection-notes:v1'].some(key=>e.key===scopedStorageKey(key)))reload()};
    window.addEventListener('storage',sync);
    const unbind=onStorageScopeChange(()=>{setWatch('');show([]);entries([]);list([]);loadIdeas([]);loadManual([]);edit({});search('');say('');bump(n=>n+1);account(storageScopeVersion())});
    return ()=>{unbind();window.removeEventListener('storage',sync)};
  },[scope]);
  useEffect(()=>{
    if(!active||!target||!frame){setWatch('');return}
    let worker:Worker;
    try{worker=new Worker(new URL('../../src/feeds/market.worker.ts',import.meta.url),{type:'module'})}
    catch{setState('offline');return}
    const market=frame.id,symbol=target.symbol;
    let prior:Snapshot|undefined,last=Date.now();
    setState('waiting');
    worker.onerror=()=>setState('offline');
    worker.onmessage=({data}:MessageEvent<WorkerUpdate>)=>{
      if(scope!==storageScopeVersion()||data.kind!=='pulse')return;
      const p=data.pulse,now=Date.now();
      if(!p.book||!p.bookAt||now-p.bookAt>10000||prior&&p.bookAt-prior.observed<10000)return;
      const next:Snapshot={market,symbol,observed:p.bookAt,exchangeTime:p.exchangeBookAt,book:p.book,taker:p.taker};
      const change=prior?changes(prior,next,limit.current):undefined;
      if(change)show(old=>[change,...old].slice(0,24));
      prior=next;last=now;setState('live');
    };
    worker.postMessage({target,secondary:false});
    const timer=setInterval(()=>{if(Date.now()-last>20000){prior=undefined;setState('offline')}},5000);
    return ()=>{clearInterval(timer);worker.terminate()};
  },[active,watch,scope]);
  function persist<T>(key:string,schema:z.ZodType<T>,change:(items:T[])=>T[],render:(items:T[])=>void){
    if(scope!==storageScopeVersion()||isGuestWorkspace())return false;
    try{const updated=schema.array().parse(change(read(key,schema.array())));setScopedItem(key,JSON.stringify(updated));render(updated);say(t('已更新浏览器记录。','Browser records updated.'));return true}
    catch{say(t('无法写入，请检查文件格式与浏览器剩余容量。','Unable to save. Check format and storage.'));return false}
  }
  const keep=(entry:Change)=>persist(watchKey,record,items=>[entry,...items.filter(item=>item.market!==entry.market||item.time!==entry.time)],list);
  function startDraft(d:Partial<Note>){edit(d);mode(d.trade?'trade':'research');page('journal');bump(n=>n+1)}
  function save(e:FormEvent<HTMLFormElement>){
    e.preventDefault();
    const f=new FormData(e.currentTarget),get=(n:string)=>String(f.get(n)||'').trim();
    const symbol=get('symbol').toUpperCase(),when=Date.parse(get('time')+'Z');
    if(!/^[A-Z0-9]{2,20}USDT$/.test(symbol)||!get('body')||!Number.isFinite(when)||when<=0||when>Date.now()+60000){say(t('请填写 USDT 交易对、有效的 UTC 时间和记录内容。','Enter a USDT pair, valid UTC time and notes.'));return}
    const values=kind==='trade'?{direction:get('direction')==='short'?'short' as const:'long' as const,entry:+get('entry'),exit:+get('exit'),quantity:+get('quantity'),fees:+get('fees')}:undefined;
    if(values&&tradeResult(values.direction,values.entry,values.exit,values.quantity,values.fees)===undefined){say(t('请检查价格、数量和费用。','Check prices, quantity and fees.'));return}
    const value:Note={id:draft.id??crypto.randomUUID(),symbol,time:when,market:draft.market??(symbol===target?.symbol?frame?.id??symbol:symbol),created:draft.created??Date.now(),body:get('body'),result:get('result'),tags:get('tags'),trade:values,source:draft.source,observation:draft.observation};
    if(persist(journalKey,note,items=>[value,...items.filter(n=>n.id!==value.id)],entries))startDraft({});
  }
  async function readLedger(){
    try{const result=ledger.parse(await api('/journal'));if(storageScopeVersion()===scope){loadManual(result.items.filter(x=>!x.settlement?.reversedAt));say(t('已读取未撤销的复盘记录。','Loaded non-reversed journal entries.'))}}
    catch{if(storageScopeVersion()===scope)say(t('交易复盘暂不可用。仍可手动记录。','Existing trades unavailable. Manual notes still work.'))}
  }
  const filtered=notes.filter(n=>[n.market,n.symbol,n.body,n.result,n.tags,n.source].join(' ').toLowerCase().includes(query.trim().toLowerCase()));
  const first=samples[0];
  return <div className="coink-observations">
    <nav><button type="button" aria-pressed={tab==='liquidity'} onClick={()=>page('liquidity')}>{t('流动性变化','Liquidity')}{active?' ●':''}</button>
      <button type="button" aria-pressed={tab==='journal'} onClick={()=>page('journal')}>{t('交易与研究日志','Trade and research log')} · {notes.length}</button></nav>
    {message&&<p role="status">{message}</p>}
    {tab==='liquidity'?<>
      <p>{frame?.id??'—'} · {t('每约 10 秒比较同价位前 20 档，展示最大 8 项变化。档外表示无法比较。主动成交为重叠滚动窗口，不能累加，也不能据此判定撤单或成交原因。','Every ~10s compare top 20 levels at matching prices. Up to 8 changes. Outside = not comparable. Rolling taker windows overlap. Do not sum or infer fills or cancellations.')}</p>
      <div className="ol-row"><label>{t('单档门槛 USDT','Wall size USDT')} <input type="number" min="0.01" step="any" disabled={active} value={minimum} onChange={e=>setMinimum(e.target.value)}/></label>
        <button type="button" disabled={!target||!ready} onClick={()=>{if(active)setWatch('');else{show([]);setWatch(frame!.id)}}}>{active?t('停止','Stop'):t('开始观察','Start watching')}</button></div>
      {!target&&<p>{t('选择 Binance、Bybit 或 OKX 的 USDT 现货或永续市场和标准周期。','Select a supported Binance, Bybit or OKX USDT spot or perpetual chart.')}</p>}
      {active&&<small>{state==='offline'?t('暂无新盘口，恢复后重设基准。','No fresh depth. Baseline resets on recovery.'):!first?t('正在等待两次有效采样…','Waiting for two valid samples…'):t('观察中，关闭面板或切换市场后停止。','Watching until the panel closes or the market changes.')}</small>}
      {first&&<><Evidence item={first}/><div className="ol-row"><button type="button" onClick={()=>keep(first)}>{t('保存快照','Save snapshot')}</button>
        <button type="button" onClick={()=>startDraft({time:first.time,symbol:first.symbol,market:first.market,observation:first})}>{t('写入日志','Add note')}</button></div></>}
      <details><summary>{t('本次变化','Session')} · {samples.length}</summary>{samples.slice(1).map(s=><details key={s.time}><summary>{iso(s.time)} · {s.walls.length}</summary><Evidence item={s}/><button type="button" onClick={()=>keep(s)}>{t('保存快照','Save snapshot')}</button></details>)}</details>
      <h4>{t('已保存的快照','Saved snapshots')} · {history.length}</h4>
      {history.map(s=><details key={s.market+s.time}><summary>{s.market} · {iso(s.time)} UTC</summary><Evidence item={s}/>
        <button type="button" onClick={()=>startDraft({time:s.time,symbol:s.symbol,market:s.market,observation:s})}>{t('写入日志','Add note')}</button>
        <button type="button" onClick={()=>{if(confirm(t('删除已保存快照？','Delete snapshot?')))persist(watchKey,record,a=>a.filter(x=>x.time!==s.time||x.market!==s.market),list)}}>{t('删除','Delete')}</button></details>)}
    </>:<>
      <small>{t('日志保存在当前浏览器。手动交易按线性 USDT 计算，不修改账户、持仓或原复盘记录。','Stored in this browser. Linear USDT calculations only. No positions, account or original trades are changed.')}</small>
      <details><summary>{t('关联交易复盘或研究假设','Link a trade or hypothesis')}</summary>
        <button type="button" onClick={()=>void readLedger()}>{t('读取原交易复盘','Read trade history')}</button>
        {manual.map(m=><button type="button" key={m.id} onClick={()=>startDraft({source:'journal:'+m.id,symbol:m.symbol.replace('/',''),time:(m.settlement?.closedAt??m.createdAt)*1000,body:m.notes,trade:m})}>{m.symbol} · {iso((m.settlement?.closedAt??m.createdAt)*1000)}</button>)}
        {ideas.map(n=><button type="button" key={n.id} onClick={()=>startDraft({time:n.scope.from,source:'hypothesis:'+n.id,market:n.scope.market,symbol:n.scope.market.split(':')[1]?.replace(/-SWAP$/,'').replace('-',''),body:n.thesis,result:n.review})}>{n.scope.market} · {n.thesis}</button>)}
      </details>
      <form key={revision} onSubmit={save}>
        <div className="ol-row"><select aria-label={t('记录类型','Type')} value={kind} onChange={e=>mode(e.target.value as typeof kind)}><option value="research">{t('研究','Research')}</option><option value="trade">{t('手动交易','Manual trade')}</option></select>
        <input aria-label={t('交易对','Pair')} name="symbol" required defaultValue={draft.symbol??target?.symbol} placeholder="BTCUSDT" readOnly={!!draft.observation}/>
        <label>UTC <input name="time" type="datetime-local" required step="1" defaultValue={iso(draft.time??Date.now()).replace(' ','T')}/></label></div>
        {kind==='trade'&&<div className="ol-row"><select name="direction" aria-label={t('方向','Side')} defaultValue={draft.trade?.direction}><option value="long">{t('多','Long')}</option><option value="short">{t('空','Short')}</option></select>
          {([['entry',t('入场','Entry')],['exit',t('离场','Exit')],['quantity',t('基础币数量','Base amount')],['fees',t('总费用 USDT','Fees USDT')]] as const).map(([k,label])=><label key={k}>{label}<input name={k} type="number" min={0} step="any" required defaultValue={draft.trade?.[k]??(k==='fees'?0:'')}/></label>)}</div>}
        {draft.observation&&<Evidence item={draft.observation}/>}
        <textarea name="body" required maxLength={3000} defaultValue={draft.body} placeholder={t('交易理由、观察或研究依据','Trade rationale, observation or evidence')}/>
        <textarea name="result" maxLength={3000} defaultValue={draft.result} placeholder={t('结果、偏差与下一步','Outcome, differences and next steps')}/>
        <div className="ol-row"><input name="tags" maxLength={160} defaultValue={draft.tags} placeholder={t('标签','Tags')}/><button type="submit">{draft.id?t('更新日志','Update'):t('保存日志','Save')}</button>
        <button type="button" onClick={()=>startDraft({})}>{t('清空表单','Reset')}</button></div>
      </form>
      <div className="ol-row"><input type="search" value={query} onChange={e=>search(e.target.value)} placeholder={t('搜索交易对、标签、笔记','Search pair, tag or note')}/>
      <button type="button" disabled={!filtered.length} onClick={()=>download('coink-observations.json',JSON.stringify({kind:'coink-journal-v1',items:filtered}),'application/json')}>{t('导出筛选结果','Export filtered records')}</button></div>
      {filtered.map(n=><details key={n.id}><summary>{n.market} · {iso(n.time)} UTC · {n.tags||n.body.slice(0,50)}</summary>
        {n.trade&&<p>{n.trade.direction} · {n.trade.entry} → {n.trade.exit} × {n.trade.quantity} · {t('扣费后','Net')} {num(tradeResult(n.trade.direction,n.trade.entry,n.trade.exit,n.trade.quantity,n.trade.fees)!)} USDT</p>}
        <p>{n.body}</p><p>{n.result}</p>{n.observation&&<Evidence item={n.observation}/>}
        <button type="button" onClick={()=>onLocate(n.symbol,n.time)}>{t('定位现货参考','Spot reference')}</button><button type="button" onClick={()=>startDraft(n)}>{t('编辑','Edit')}</button>
        <button type="button" onClick={()=>{if(confirm(t('删除这条本地日志？','Delete this local note?')))persist(journalKey,note,items=>items.filter(x=>x.id!==n.id),entries)}}>{t('删除','Delete')}</button>
      </details>)}
    </>}
  </div>;
}
