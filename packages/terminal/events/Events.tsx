import {useEffect,useState,useSyncExternalStore} from 'react';
import {CalendarDays,Crosshair,ExternalLink,X} from 'lucide-react';
import {useText} from '../../../src/language';
import {getScopedItem,onStorageScopeChange,scopedStorageKey,setScopedItem,storageScopeVersion} from '../../../src/storage';
import {columns,eventId,eventsKey,fromFundTable,funds,limit,maxBytes,mergeEvents,publication,readEvents,type EventRow} from './calendar';
import {calendar,fed,strk} from './sources';
import './events.css';

type Props={onLocate:(symbol:string,timeMs:number)=>void};
type Kind=EventRow['kind']|'all';
const numeric=new Intl.NumberFormat('en-US',{maximumFractionDigits:8});
const utcToday=()=>new Date().toISOString().slice(0,10);
const load=()=>{
  try {
    const raw=getScopedItem(eventsKey);
    return {rows:raw&&raw!=='[]'?readEvents(raw):[],failed:false};
  }catch{return {rows:[],failed:true};}
};
const sourceName=(row:EventRow)=>new URL(row.source).hostname.replace(/^www\./,'');

export default function Events(props:Props){
  const scope=useSyncExternalStore(onStorageScopeChange,storageScopeVersion);
  return <Calendar key={scope} {...props} scope={scope}/>;
}
function Calendar({onLocate,scope}:Props & {scope:number}){
  const t=useText();
  const [store,set]=useState(load),[query,search]=useState(''),[kind,select]=useState<Kind>('all');
  const [from,start]=useState(''),[to,end]=useState(''),[page,show]=useState(50);
  const [text,write]=useState(''),[mode,format]=useState<'file'|keyof typeof funds>('file');
  const [pending,preview]=useState<EventRow[]>([]),[note,message]=useState('');
  const [utc,zone]=useState(false),[now,tick]=useState(Date.now);
  const [order,sort]=useState<'recent'|'next'>('recent');
  const names={all:t('全部','All'),macro:t('宏观日历','Macro'),unlock:t('代币解锁','Unlocks'),etf:t('ETF 资金流','ETF flows')};
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{if(event.key===null||event.key===scopedStorageKey(eventsKey)){set(load());preview([]);}};
    const timer=window.setInterval(()=>tick(Date.now()),30000);
    window.addEventListener('storage',sync);
    return ()=>{clearInterval(timer);window.removeEventListener('storage',sync);};
  },[]);
  const built=new Map(calendar.map(row=>[eventId(row),row]));
  const imported=new Set(store.rows.map(eventId));
  for(const row of store.rows)built.set(eventId(row),row);
  const today=utcToday();
  const label=(row:EventRow)=>imported.has(eventId(row))?row.title:row.source===strk?t('STRK 月度计划解锁上限','STRK monthly unlock ceiling'):row.source===fed?t('FOMC 会议结束（暂定）','FOMC meeting ends (tentative)'):row.title;
  const rows=[...built.values()].filter(row=>{
    if(kind!=='all'&&row.kind!==kind||from&&row.date<from||to&&row.date>to)return false;
    if(order==='next' && (row.kind==='etf'||row.date<today||row.publishedAt))return false;
    const searchable=[label(row),row.title,row.symbol,sourceName(row),row.date,names[row.kind]].join(' ').toLowerCase();
    return query.trim().toLowerCase().split(/\s+/).every(q=>searchable.includes(q));
  }).sort((a,b)=>{
    const d=a.date.localeCompare(b.date);
    if(order==='next')return d;
    const futureA=a.date>today, futureB=b.date>today;
    return futureA!==futureB ? Number(futureA)-Number(futureB) : futureA?d:-d;
  });
  const stamp=(iso:string)=>utc?new Date(iso).toISOString():new Date(iso).toLocaleString();
  function persist(next:EventRow[]){
    if(scope!==storageScopeVersion())return false;
    const raw=JSON.stringify(next);
    if(next.length>limit||new TextEncoder().encode(raw).length>maxBytes){message(t('合并后超过 1 MB 或 1,500 条，请先分批整理。','Combined import exceeds 1 MB or 1,500 events.'));return false;}
    try {setScopedItem(eventsKey,raw);set({rows:next,failed:false});return true;}
    catch {message(t('浏览器保存失败，原记录未覆盖。','Could not save. Previous entries kept.'));return false;}
  }
  function inspect(content:string){
    message('');preview([]);
    try {preview(mode==='file'?readEvents(content):fromFundTable(content,mode));}
    catch(error){message(t('导入格式不符，请检查字段、时区、单位与行数。','Check fields, time zone, units and row limit.')+' '+(error as Error).message);}
  }
  function save(){
    try {
      if(!persist(mergeEvents(store.rows,pending)))return;
      message(t(`已合并 ${pending.length} 条。`,`Merged ${pending.length} events.`));
      preview([]);write('');select('all');start('');end('');search('');sort('recent');show(50);
    } catch {message(t('合并后超过 1,500 条，原资料保留。','Over 1,500 records. Previous entries kept.'));}
  }
  function value(row:EventRow){
    if(row.value===undefined)return '—';
    const sign=row.kind==='etf'&&row.value>0?'+':'';
    return `${row.ceiling?'≤ ':''}${sign}${numeric.format(row.value)} ${row.unit??''}`;
  }
  const conflict=pending.filter(item=>built.has(eventId(item))).length;
  return <div className="market-events">
    <nav>{(['all','macro','unlock','etf'] as const).map(tab=><button key={tab} aria-pressed={kind===tab} onClick={()=>{select(tab);show(50);}}>{names[tab]}</button>)}</nav>
    <small>{t('公开日程与历史摘录，并非实时推送。ETF 以交易日统计；解锁上限不代表实际流通或卖出。','Public schedules and historical extracts, not live updates. ETF dates are trading days. Unlock ceilings do not imply circulation or sales.')}</small>
    <div className="event-filters">
      <input type="search" aria-label={t('查找事件','Find events')} placeholder={t('交易对、事件或来源','Pair, event or source')} value={query} onChange={e=>{search(e.target.value);show(50);}}/>
      <input type="date" aria-label={t('开始日期','From')} value={from} onChange={e=>{start(e.target.value);show(50);}}/>
      <input type="date" aria-label={t('结束日期','To')} value={to} onChange={e=>{end(e.target.value);show(50);}}/>
      <select aria-label={t('顺序','Order')} value={order} onChange={e=>{sort(e.target.value as typeof order);show(50);}}>
        <option value="recent">{t('历史优先','History first')}</option><option value="next">{t('今日及未来日程 · UTC','Today & upcoming · UTC')}</option>
      </select>
      <button onClick={()=>zone(!utc)}>{utc?'UTC':t('本地时间','Local time')}</button>
    </div>
    <details className="event-import">
      <summary>{t('更新数据 · 导入 CSV / JSON 或粘贴 ETF 表格','Update · CSV / JSON or pasted ETF table')} · {store.rows.length}/{limit}</summary>
      <div className="event-filters">
        <select aria-label={t('导入方式','Import format')} value={mode} onChange={e=>{format(e.target.value as typeof mode);preview([]);message('');write('');}}>
          <option value="file">CSV / JSON</option><option value="BTCUSDT">Farside · BTC</option><option value="ETHUSDT">Farside · ETH</option>
        </select>
        {mode==='file'?<a href={'data:text/csv;charset=utf-8,'+encodeURIComponent(columns.join(',')+'\n')} download="coink-events.csv">{t('下载 CSV 表头','Download CSV header')}</a>:<a href={funds[mode]} target="_blank" rel="noreferrer">{t('打开来源表格','Open source table')} ↗</a>}
      </div>
      {mode==='file'?<p>{t('必填 kind（macro / unlock / etf）、date（YYYY-MM-DD）、symbol（如 BTCUSDT）、title、source（HTTPS）。publishedAt 为实际公布，scheduledAt 为计划；时间必须带 Z 或时区偏移。解锁 value 填数量、unit 填币名；ETF value 填净额、unit 填 USD。','Required: kind (macro / unlock / etf), date (YYYY-MM-DD), symbol (e.g. BTCUSDT), title, HTTPS source. Include UTC offset or Z on publishedAt / scheduledAt. For unlocks use token amount and ticker unit. ETF flows use signed USD, not millions.')}</p>:
        <p>{t('从来源表格复制完整数据行，首列日期、末列 Total（百万美元）。粘贴制表符分隔内容，括号按流出，空值及横线不计。','Copy full tab-separated rows, first column date and last column Total (USD millions). Parentheses are outflows; blanks and dashes are skipped.')}</p>}
      <textarea rows={3} placeholder={t('粘贴数据，或选择本地文件','Paste here or select a file')} aria-label={t('事件数据','Event data')} value={text} onChange={e=>{write(e.target.value);preview([]);message('');}}/>
      <div className="event-filters">
        <button disabled={!text.trim()} onClick={()=>inspect(text)}>{t('预览','Preview')}</button>
        <input type="file" aria-label={t('选择本地数据','Local data')} accept=".csv,.json,.tsv,.txt" onChange={async e=>{
          const file=e.target.files?.[0];e.target.value='';if(!file)return;
          preview([]);write('');
          if(file.size>maxBytes){message(t('文件超过 1 MB','File exceeds 1 MB'));return;}
          try {inspect(await file.text());}catch{message(t('文件读取失败。','Could not read file.'));}
        }}/>
      </div>
      {pending.length>0&&<><small>{t(`将合并 ${pending.length} 条，替换 ${conflict} 条同名同来源记录。`,`Merge ${pending.length} events, replacing ${conflict} matching records.`)}</small>
        {pending.slice(0,3).map(row=><p key={eventId(row)}>{row.date} · {row.title} · {value(row)} · {sourceName(row)}</p>)}
        <button disabled={store.failed} onClick={save}>{t('确认导入','Confirm import')}</button></>}
      {store.rows.length>0&&<button onClick={()=>{
        if(confirm(t('移除所有本地导入记录？保留公开摘录。','Remove local imports? Built-in events will remain.')) && persist([])){preview([]);message('');}
      }}>{t('清空本地导入','Clear imported events')}</button>}
    </details>
    {note&&<p role="status">{note}</p>}
    {store.failed&&<p role="alert">{t('本机数据无法读取，已阻止覆盖。请检查浏览器存储与备份。','Local data unreadable. Writes blocked. Check browser storage and backups.')}</p>}
    <small>{t('来源','Sources')}: <a href={fed} target="_blank" rel="noreferrer">Federal Reserve</a> · <a href={strk} target="_blank" rel="noreferrer">Starknet</a> · <a href={funds.BTCUSDT} target="_blank" rel="noreferrer">Farside BTC</a> · <a href={funds.ETHUSDT} target="_blank" rel="noreferrer">Farside ETH</a> · {rows.length} {t('条','events')}</small>
    {!rows.length&&<p>{from&&to&&to<from?t('结束日期早于开始日期。','End date is before start date.'):t('未找到事件，请调整日期或导入来源记录。','No events. Adjust the dates or import more records.')}</p>}
    {rows.slice(0,page).map(row=>{
      const id=eventId(row), own=imported.has(id), instant=publication(row,now);
      const daily=Date.parse(row.date+'T00:00:00Z');
      const title=label(row);
      return <article key={id}>
        <div><small><CalendarDays size={13}/> {row.date} · {names[row.kind]} · {row.symbol}</small>
          <strong>{title}</strong>
          {row.scheduledAt&&<small>{t('计划','Scheduled')} · {stamp(row.scheduledAt)}</small>}
          <small>{row.publishedAt?`${t('公布','Released')} · ${stamp(row.publishedAt)}`:t('公布时刻未知','Release time unknown')}</small>
          <small>{own?t('本地导入','Imported'):t('公开摘录','Public extract')} · <a href={row.source} target="_blank" rel="noreferrer">{sourceName(row)} <ExternalLink size={11}/></a></small>
        </div>
        <div>{row.value!==undefined&&<b data-flow={row.kind==='etf'?Math.sign(row.value):undefined}>{value(row)}</b>}
          {row.forecast!==undefined&&<small>{t('预期','Forecast')} {numeric.format(row.forecast)}</small>}
          {row.previous!==undefined&&<small>{t('前值','Previous')} {numeric.format(row.previous)}</small>}
          {(instant!==undefined||daily<=now)&&<button onClick={()=>onLocate(row.symbol,instant??daily)}><Crosshair size={14}/>{instant!==undefined?t('定位公布时刻','Locate release'):t('查看当日 · UTC 00:00','View day · UTC 00:00')}</button>}
          {own&&<button aria-label={t('移除','Remove')+' '+title} onClick={()=>{if(confirm(t('移除此条导入记录？','Remove this imported entry?')))persist(store.rows.filter(item=>eventId(item)!==id));}}><X size={14}/></button>}
        </div>
      </article>;
    })}
    {rows.length>page&&<button onClick={()=>show(page+50)}>{t('显示更多','Show more')}</button>}
  </div>;
}
