import {useEffect,useRef,useState} from 'react';
import {useText} from '../../src/language';
import {optionBook,type Expiry,sampleJSON} from './external-samples';
import {type ExternalMethodInput} from '../../shared/research-methods';

type Props={method:string;base:string;quote:string;change:(input?:ExternalMethodInput)=>void};
export default function Supplement({method,base,quote,change}:Props){
  const t=useText(), [raw,write]=useState(''),[error,warn]=useState('');
  const [book,list]=useState<Expiry[]>([]),[expiry,choose]=useState(0),[busy,wait]=useState(false);
  const pending=useRef<AbortController|undefined>(undefined);
  useEffect(()=>()=>pending.current?.abort(),[]);
  const chain=book[expiry];
  function select(all:Expiry[],index:number){
    choose(index);const {interest,...options}=all[index];change({options});
  }
  async function load(){
    if(busy)return;
    const controller=pending.current=new AbortController();
    wait(true);warn('');list([]);change();write('');
    try{
      const res=await fetch('https://api.bybit.com/v5/market/tickers?category=option&baseCoin='+encodeURIComponent(base),{signal:AbortSignal.any([controller.signal,AbortSignal.timeout(9000)]),credentials:'omit'});
      if(!res.ok)throw Error();
      const data=optionBook(await res.json(),base);
      if(!data.length)throw Error();
      if(!controller.signal.aborted){list(data);select(data,0)}
    }catch{if(!controller.signal.aborted)warn(t('未取得有效期权快照。可稍后重试或导入同到期日的数据。','No recent quotes. Retry or paste an option snapshot.'))}
    finally{if(!controller.signal.aborted)wait(false)}
  }
  function parse(text:string){
    write(text);list([]);warn('');change();if(!text.trim())return;
    try{
      const input=sampleJSON(text);
      if(!(method==='链上成本与资金行为'?input.chain:method==='期权波动率与偏度'?input.options:input.benchmark))throw Error();
      change(input);
    }catch{warn(t('样本格式与选定方法不匹配。请核对字段、单位和时间。','Check fields, units and timestamps for this method.'))}
  }
  const hint=method==='链上成本与资金行为'?`chain: {asset: ${base}, quote: ${quote}, source, rows: [{timeMs, realizedPrice, inflow, outflow}, …]}`:method==='期权波动率与偏度'?`options: {base: ${base}, source, observedAtMs, expiryMs, points: [{type, strike, iv, delta}, …]}`:'benchmark: {symbol, quote, interval, source, closes: [[timeSeconds,close], …]}, peers: […]';
  return <div className="method-extra">
    {method==='期权波动率与偏度'&&<button className="button" disabled={busy||!base} onClick={load}>{busy?t('正在读取…','Loading…'):t('读取 Bybit 公开期权链','Load public Bybit options')}</button>}
    {chain&&<><label>{t('到期时间 · UTC','Expiry · UTC')} <select value={expiry} onChange={e=>select(book,Number(e.target.value))}>{book.map((c,i)=><option key={c.expiryMs} value={i}>{new Date(c.expiryMs).toISOString().slice(0,16)} · {c.points.length}</option>)}</select></label>
      <small>{chain.source} · {new Date(chain.observedAtMs).toISOString()}</small>
      <details><summary>{t('期限与行权价分布','Expiries and strikes')}</summary>
      <div style={{maxHeight:240,overflow:'auto'}}><table><thead><tr><th>UTC</th><th>50Δ Call IV</th><th>50Δ Put IV</th></tr></thead><tbody>
        {book.map(c=><tr key={c.expiryMs}><td>{new Date(c.expiryMs).toISOString().slice(0,10)}</td>{['call','put'].map(side=>{const dist=(d:number)=>Math.abs(Math.abs(d)-0.5);const near=c.points.filter(p=>p.type===side&&dist(p.delta)<=0.1).sort((a,b)=>dist(a.delta)-dist(b.delta))[0];return <td key={side}>{near?(100*near.iv).toFixed(2)+'%':'—'}</td>})}</tr>)}
      </tbody></table><table><thead><tr><th>{t('行权价','Strike')}</th><th>Δ</th><th>IV</th><th>OI</th></tr></thead><tbody>
        {chain.points.slice().sort((a,b)=>a.strike-b.strike).map((p,i)=><tr key={i}><td>{p.strike} {p.type}</td><td>{p.delta}</td><td>{(100*p.iv).toFixed(2)}%</td><td>{chain.interest[p.type+p.strike]??'—'}</td></tr>)}
      </tbody></table></div></details></>}
    <details open={method==='链上成本与资金行为'||undefined}><summary>{t('导入补充证据 · JSON','Import evidence · JSON')}</summary>
      <small>{'{ '+hint+' }'}</small>
      <textarea style={{width:'100%'}} rows={4} disabled={busy} value={raw} maxLength={900000} aria-label="JSON" onChange={e=>parse(e.target.value)} />
      <small>{t('只在本次窗口使用。请使用有权使用的数据，不要粘贴密钥。','Used in this dialog only. Paste licensed data, never credentials.')}</small>
    </details>{error&&<p role="alert">{error}</p>}
  </div>;
}
