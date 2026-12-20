import {useState} from 'react';
import {Bell, ChevronDown, ChevronUp, RefreshCw, Star, X} from 'lucide-react';
import {Modal} from '../../../src/components/UI';
import {useText} from '../../../src/language';
import type {LauncherProps} from './ScannerLauncher';
import {useScanner} from './useScanner';
import {fields, formula} from './formula';
import {breadth, groups, matches, measure, sectorStrength, type Condition, type Metric, type Rule} from './engine';
import type {Quote} from './source';
import './scanner.css';

const number=new Intl.NumberFormat('en-US',{maximumSignificantDigits:8});
const compact=new Intl.NumberFormat('en-US',{notation:'compact',maximumFractionDigits:2});
const percent=(value?:number,digits=2)=>value===undefined?'—':`${value>0?'+':''}${value.toFixed(digits)}%`;
const tone=(n?:number)=>n===undefined||!n?'':n>0?'up':'down';
const venues={binance:'Binance',bybit:'Bybit'};
const pageSize=50;
const emptyCondition=():Condition=>({field:'change',op:'>=',threshold:3});
const metrics:Metric[]=[...fields,'custom'];
const tabs=['scan','favorites','sectors','funding','rules'] as const;
type Tab=typeof tabs[number];
type Props=LauncherProps & {open:boolean;close:()=>void};

export default function Scanner({active,open,close,onChart,toast}:Props){
  const t=useText();
  const {prefs,save,changeRules,status,data,busy,online,stale,unsaved,refresh}=useScanner(open,active,toast);
  const [tab,select]=useState<Tab>('scan'), [query,search]=useState(''), [count,show]=useState(pageSize);
  const [channel,choose]=useState('binance:spot'), [sector,group]=useState('');
  const [draft,write]=useState(prefs.expression), [error,report]=useState(false);
  const [sort,order]=useState<{field:Metric;desc:boolean}>({field:'volume',desc:true});
  const [conditions,edit]=useState<Condition[]>([]), [mode,match]=useState<Rule['mode']>('all');
  const [target,aim]=useState('');
  if(!open)return null;
  const pageNames={scan:t('扫描','Scanner'),favorites:t('自选','Watchlist'),sectors:t('广度与板块','Breadth'),funding:t('资金费率','Funding'),rules:t('提醒','Alerts')};
  const labels:Record<Metric,string>={price:t('最新价','Price'),open:t('24h 起价','24h open'),high:t('24h 高','24h high'),low:t('24h 低','24h low'),
    change:t('24h 涨跌 %','24h %'),range:t('振幅 %','Range %'),volume:t('成交额 USDT','Volume USDT'),basis:t('期现差 %','Basis %'),
    funding:t('费率 %','Funding %'),custom:t('公式','Formula')};
  const sectors:Record<string,string>={majors:t('主流币','Majors'),layer1:'Layer 1',layer2:'Layer 2',defi:'DeFi',ai:'AI',meme:'Meme'};
  const kind=(k:string)=>k==='spot'?t('现货','Spot'):t('永续','Perp');
  const caption=(key:string)=>{const [v,k,s]=key.split(':');return `${s} · ${venues[v as keyof typeof venues]} ${kind(k)}`;};
  const summary=(r:Rule)=>r.conditions.map(c=>`${c.field==='custom'?`(${r.expression})`:labels[c.field]} ${c.op} ${c.threshold}`).join(r.mode==='all'?t(' 且 ',' AND '):t(' 或 ',' OR '));
  const quotes=data?.quotes??[], evaluate=formula(prefs.expression);
  const market=quotes.filter(q=>`${q.venue}:${q.kind}`===channel);
  const available=new Map(quotes.map(q=>[q.key,q]));
  const missing=prefs.favorites.filter(key=>!available.has(key));
  const keyMatch=(symbol:string)=>symbol.includes(query.trim().toUpperCase());
  const basket=groups.find(g=>g.name===sector);
  const pool=(tab==='favorites'?quotes.filter(q=>prefs.favorites.includes(q.key)):market.filter(q=>!basket||basket.members.includes(q.base)))
    .filter(q=>keyMatch(q.symbol));
  const selected=pool.find(q=>q.key===target);
  const results=pool.filter(q=>!conditions.length||matches(q,conditions,mode,evaluate)===true)
    .sort((a,b)=>{
      const x=measure(a,sort.field,evaluate), y=measure(b,sort.field,evaluate);
      if(x===undefined||y===undefined)return Number(x===undefined)-Number(y===undefined);
      return (sort.desc?y-x:x-y)||a.key.localeCompare(b.key);
    });
  const stats=breadth(market);
  const matrix=[...new Set(quotes.filter(q=>q.kind==='perpetual'&&keyMatch(q.symbol)).sort((a,b)=>b.volume-a.volume).map(q=>q.symbol))];
  const total=tab==='funding'?matrix.length:results.length;
  const switchTab=(next:Tab)=>{select(next);show(pageSize);};
  const view=(q:Quote)=>{close();onChart(q.symbol,q.venue,q.kind);};
  const toggle=(key:string)=>{
    const exists=prefs.favorites.includes(key);
    if(!exists&&prefs.favorites.length>=500)return toast(t('最多 500 个自选市场','Up to 500 markets'));
    save({...prefs,favorites:exists?prefs.favorites.filter(k=>k!==key):[key,...prefs.favorites]});
  };
  const patch=(i:number,part:Partial<Condition>)=>{edit(rows=>rows.map((c,index)=>index===i?{...c,...part}:c));show(pageSize);};
  const applyFormula=()=>{
    try {formula(draft);}catch{report(true);return;}
    report(false);save({...prefs,expression:draft});order({field:'custom',desc:true});show(pageSize);
  };
  const attach=(q:Quote)=>{
    const others=prefs.rules.filter(r=>r.key!==q.key);
    if(others.length>=50)return toast(t('最多 50 个提醒','Up to 50 alerts'));
    if(others.length!==prefs.rules.length && !window.confirm(t('替换该市场现有的组合提醒？','Replace this market’s existing alert?')))return;
    changeRules([...others,{key:q.key,mode,conditions:conditions.length?conditions:[emptyCondition()],expression:prefs.expression}]);
    switchTab('rules');
  };
  const channelPicker=<select aria-label={t('市场','Market')} value={channel} onChange={e=>{choose(e.target.value);show(pageSize);}}>
    {Object.entries(venues).flatMap(([id,label])=>['spot','perpetual'].map(k=><option key={id+k} value={id+':'+k}>{label} · {kind(k)}</option>))}
  </select>;
  const scanner=tab==='scan'||tab==='favorites';
  return <Modal title={t('市场扫描与提醒','Market scanner & alerts')} wide onClose={close}>
    <div className="market-scanner">
      <div className="scan-nav">
        {tabs.map(name=><button key={name} aria-pressed={tab===name} onClick={()=>switchTab(name)}>{pageNames[name]}{name==='rules'?` ${prefs.rules.length}`:name==='favorites'?` ${prefs.favorites.length}`:''}</button>)}
        <button disabled={busy||!online} onClick={refresh} aria-label={t('刷新','Refresh')}><RefreshCw size={15}/></button>
      </div>
      <small role="status">{!online?t('离线，监测暂停','Offline · alerts paused'):busy?t('正在更新…','Updating…'):stale?t('更新失败，监测暂停','Refresh failed · alerts paused'):t('每 60 秒更新','Updates every 60s')}
        {data&&` · ${t('快照','Snapshot')} ${new Date(data.checked).toLocaleTimeString()}`}
        {!stale && !!data?.missing.length && ` · ${t('缺少','Missing')}: ${data.missing.join(', ')}`}
      </small>
      {unsaved&&<p role="alert">{t('未能保存更改，当前设置仅本页有效。','Changes were not saved. Current settings are temporary.')}</p>}
      {tab!=='rules'&&<div className="scan-controls">
        {(tab==='scan'||tab==='sectors')&&channelPicker}
        {tab==='scan'&&<select aria-label={t('板块','Sector')} value={sector} onChange={e=>{group(e.target.value);show(pageSize);}}><option value="">{t('全部板块','All sectors')}</option>{groups.map(g=><option key={g.name} value={g.name}>{sectors[g.name]}</option>)}</select>}
        {tab!=='sectors'&&<input type="search" value={query} placeholder="BTC / ETH…" aria-label={t('搜索交易对','Search symbol')} onChange={e=>{search(e.target.value);show(pageSize);}}/>}
        {scanner&&<button disabled={conditions.length>=5} onClick={()=>{edit([...conditions,emptyCondition()]);show(pageSize);}}>{t('添加筛选条件','Add filter')}</button>}
        {tab!=='sectors'&&<small>{total} {t('个市场','markets')}</small>}
      </div>}
      {scanner && <>
        {conditions.length>0&&<div className="scan-conditions">
          <div className="scan-controls"><select value={mode} aria-label={t('条件关系','Match')} onChange={e=>match(e.target.value as Rule['mode'])}><option value="all">{t('全部满足','Match all')}</option><option value="any">{t('任一满足','Match any')}</option></select>
            <button onClick={()=>edit([])}>{t('重置筛选','Clear filters')}</button></div>
          {conditions.map((c,i)=><div className="scan-condition" key={i}>
            <select aria-label={t('指标','Metric')} value={c.field} onChange={e=>patch(i,{field:e.target.value as Metric})}>{metrics.map(m=><option key={m} value={m}>{labels[m]}</option>)}</select>
            <select aria-label={t('比较','Operator')} value={c.op} onChange={e=>patch(i,{op:e.target.value as Condition['op']})}><option value=">=">≥</option><option value="<=">≤</option></select>
            <input type="number" step="any" aria-label={t('阈值','Threshold')} value={Number.isFinite(c.threshold)?c.threshold:''} onChange={e=>patch(i,{threshold:e.target.valueAsNumber})}/>
            <button aria-label={t('删除条件','Remove condition')} onClick={()=>edit(conditions.filter((_,index)=>index!==i))}><X size={15}/></button>
          </div>)}
          <div className="scan-controls">
            <select value={selected?.key??''} aria-label={t('提醒目标','Alert market')} onChange={e=>aim(e.target.value)}>
              <option value="">{t('选择待监测市场（不受阈值过滤）','Choose market before threshold filtering')}</option>
              {pool.sort((a,b)=>a.symbol.localeCompare(b.symbol)).map(q=><option value={q.key} key={q.key}>{caption(q.key)}</option>)}
            </select>
            <button disabled={!selected||stale||conditions.some(c=>!Number.isFinite(c.threshold))} onClick={()=>selected&&attach(selected)}>{t('设置组合提醒','Set rule')}</button>
          </div>
        </div>}
        <details className="scan-editor"><summary>{t('自定义指标','Custom indicator')} · <code>{prefs.expression}</code></summary>
          <p>{t('24h 数据：最新价、起价、高、低、涨跌幅、成交额、振幅；另有永续费率及同所期现差。百分数用百分点，缺值或除零显示 —。','24h snapshot: price, open, high, low, change, turnover and range, plus perpetual funding and same-venue basis. Percentages in points. Missing or undefined results show —.')}</p>
          <small>{fields.join(' · ')} · + − × ÷ ( + - * / ) · abs(x) · min(x,y) · max(x,y)</small>
          <div className="scan-controls"><input value={draft} spellCheck={false} maxLength={160} aria-label={t('公式','Formula')} onChange={e=>{write(e.target.value);report(false);}}/><button onClick={applyFormula}>{t('应用公式','Apply')}</button></div>
          {error&&<p role="alert">{t('请检查字段、括号及运算符。仍在使用上一个有效公式。','Check fields, parentheses and operators. Previous formula kept.')}</p>}
        </details>
        <small>{t('点击星号收藏。铃铛按本行市场创建组合提醒，未筛选时默认 24h 涨幅 ≥ 3%。点击交易对打开主图。','Star a market or set a bell alert using these filters. Without filters the default is 24h change ≥ 3%. Select a pair to open the chart.')}</small>
        <div className="scan-scroll"><table><thead><tr><th>{t('市场','Market')}</th>
          {(['price','change','volume','range','basis','funding','custom'] as const).map(field=><th key={field}>
            <button onClick={()=>order({field,desc:sort.field!==field||!sort.desc})}>{labels[field]}{sort.field===field&&(sort.desc?<ChevronDown size={12}/>:<ChevronUp size={12}/>)}</button>
          </th>)}
        </tr></thead><tbody>{results.slice(0,count).map(q=><tr key={q.key}>
          <td><button aria-label={t('自选','Favorite')+' '+caption(q.key)} aria-pressed={prefs.favorites.includes(q.key)} onClick={()=>toggle(q.key)}><Star size={14}/></button>
            <button aria-pressed={prefs.rules.some(r=>r.key===q.key)} aria-label={t('设置提醒','Set alert')+' '+caption(q.key)} disabled={stale||conditions.some(c=>!Number.isFinite(c.threshold))} onClick={()=>attach(q)}><Bell size={14}/></button>
            <button onClick={()=>view(q)}>{q.symbol}</button>{tab==='favorites'&&<small>{venues[q.venue]} · {kind(q.kind)}</small>}</td>
          <td>{number.format(q.price)}</td><td data-tone={tone(q.change)}>{percent(q.change)}</td><td title={String(q.volume)}>{compact.format(q.volume)}</td><td>{q.range.toFixed(2)}%</td><td>{percent(q.basis,3)}</td><td>{percent(q.funding,4)}</td><td>{evaluate(q)===undefined?'—':number.format(evaluate(q)!)}</td>
        </tr>)}</tbody></table></div>
        {!busy&&!results.length&&<p>{tab==='favorites'&&!prefs.favorites.length?t('到扫描列表点击星号添加市场。','Use the star on the scanner to add markets.'):market.length?t('当前条件没有匹配项。','No matching markets.'):t('该市场暂无快照，请切换交易所或刷新。','No snapshot here. Switch venues or refresh.')}</p>}
        {tab==='favorites'&&missing.map(key=><div key={key} className="scan-controls"><span>{caption(key)} · {t('缺少行情','Unavailable')}</span><button onClick={()=>toggle(key)}>{t('移除','Remove')}</button></div>)}
      </>}
      {tab==='sectors'&&<>
        <div className="scan-summary">
          <span>{t('上涨','Up')} <b data-tone="up">{stats.advances}</b></span>
          <span>{t('下跌','Down')} <b data-tone="down">{stats.declines}</b></span>
          <span>{t('平盘','Flat')} <b>{stats.flat}</b></span>
          <span>{t('等权涨跌','Equal weight')} <b>{percent(stats.mean)}</b></span>
          <span>{t('成交额','Volume')} <b>{compact.format(stats.volume)} USDT</b></span>
        </div>
        <small>{t('本所同类 USDT 市场，成交额大于零。板块为固定观察篮子，可重叠；强弱为板块等权 24h 涨跌减市场均值，单位百分点。','Active USDT markets on this venue. Fixed baskets can overlap. Strength is the 24h equal-weight return minus market mean, in percentage points.')}</small>
        <div className="scan-scroll"><table><thead><tr><th>{t('板块','Sector')}</th><th>{t('覆盖','Coverage')}</th><th>{t('上涨 / 下跌','Up / down')}</th><th>24h</th><th>{t('相对强弱','Strength')}</th><th>{t('领涨','Leader')}</th></tr></thead>
          <tbody>{sectorStrength(market).map(row=><tr key={row.name}>
            <td><button onClick={()=>{group(row.name);edit([]);search('');switchTab('scan');}}>{sectors[row.name]}</button></td>
            <td>{row.total}/{row.size}</td><td>{row.advances} / {row.declines}</td>
            <td data-tone={tone(row.mean)}>{percent(row.mean)}</td><td data-tone={tone(row.strength)}>{row.strength?.toFixed(2)??'—'}</td><td>{row.leader?.base??'—'}</td>
          </tr>)}</tbody>
        </table></div>
      </>}
      {tab==='funding'&&<>
        <small>{t('USDT 永续 · 交易所当前公布值，非已结算收益。逐项显示原始周期费率、周期及下次结算时间（本地时间）；周期未知不折算，不可直接比较。','USDT perpetual rates published by each exchange, not settled returns. Native rate, period and next settlement (local). Do not compare unlike or unknown intervals.')}</small>
        <div className="scan-scroll"><table><thead><tr><th>{t('合约','Contract')}</th><th>Binance · lastFundingRate</th><th>Bybit · fundingRate</th></tr></thead>
          <tbody>{matrix.slice(0,count).map(s=><tr key={s}><td>{s}</td>{(['binance','bybit'] as const).map(venue=>{
            const q=available.get(`${venue}:perpetual:${s}`);
            return <td key={venue}>{q?.funding!==undefined && q.next ? <button data-tone={tone(q.funding)} onClick={()=>view(q)}>
              {percent(q.funding,5)} / {q.hours?q.hours+'h':t('周期未知','period unknown')} · {new Date(q.next).toLocaleString()}
            </button>:'—'}</td>;
          })}</tr>)}</tbody>
        </table></div>
        {!busy&&!matrix.length&&<p>{t('没有匹配的合约快照。','No matching perpetual snapshot.')}</p>}
      </>}
      {(scanner||tab==='funding')&&total>count&&<button className="scan-more" onClick={()=>show(count+pageSize)}>{t('显示更多','Show more')} · {count}/{total}</button>}
      {tab==='rules'&&<>
        <small>{t('仅在当前看盘页可见时，每 60 秒检查一次。首次采样和断线恢复不推送；条件从不满足变为满足才提示，不补报两次采样之间的穿越。每个市场可设置一个组合。','Samples every 60s on the visible chart page. Alerts require a false-to-true transition; no initial, gap or retroactive notifications. One rule per market.')}</small>
        {!prefs.rules.length&&<p>{t('在扫描页选择指标和阈值，再选择市场或点击行内铃铛。','Set filters on Scanner, then choose a market or use the bell on its row.')}</p>}
        {prefs.rules.map(rule=>{
          const state=status.get(rule.key);
          return <div className="scan-rule" key={rule.key}>
            <div><b>{caption(rule.key)}</b> · {!active||!online||stale?t('暂停','Paused'):!state?t('等待有效数据','Waiting for sample'):state.met?t('已满足','Met'):t('监测中','Watching')}
              <small>{summary(rule)}</small></div>
            <button onClick={()=>{changeRules(prefs.rules.filter(r=>r!==rule));}}>{t('移除','Remove')}</button>
          </div>;
        })}
        {prefs.hits.length>0&&<><h3>{t('最近触发','Recent alerts')}</h3>{prefs.hits.map((hit,i)=><div key={i} className="scan-rule"><div>
          <b>{caption(hit.key)} · {number.format(hit.price)}</b> · {new Date(hit.time).toLocaleString()}<small>{summary(hit.rule)}</small>
        </div></div>)}<button onClick={()=>save({...prefs,hits:[]})}>{t('清空记录','Clear history')}</button></>}
      </>}
    </div>
  </Modal>;
}
