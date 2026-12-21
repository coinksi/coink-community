import {useEffect,useState} from 'react';
import {api,ApiError,send} from '../../src/api';
import {useText} from '../../src/language';
type Status={configured:boolean;reason:string;states:{latest:boolean;equation:boolean}};
export function NewsSettings(){
  const t=useText(),[state,set]=useState<Status>(),[key,edit]=useState(''),[busy,lock]=useState(false),[error,fail]=useState('');
  useEffect(()=>{
    let alive=true;
    const load=()=>api<Status>('/news/settings').then(s=>{if(alive)set(s)}).catch(()=>{if(alive)fail('local')});
    void load();const timer=setInterval(()=>{if(!document.hidden)void load()},15000);
    return ()=>{alive=false;clearInterval(timer)};
  },[]);
  const save=async(value:string)=>{
    if(busy)return;
    lock(true);fail('');
    try{set(await send('/news/settings',{key:value}));edit('');window.dispatchEvent(new Event('coink-news-change'))}
    catch(e){fail(e instanceof ApiError ? e.data?.code||'offline':'offline')}finally{lock(false)}
  };
  const messages:Record<string,string>={
    local:t('请从本机直接打开设置。','Open settings on the local server.'),
    invalid:t('请输入官网签发的新闻专用密钥。','Enter a dedicated CoinK news key.'),
    expired:t('密钥已过期或撤销，请重新创建。','Expired or revoked. Create another key.'),
    denied:t('请核对内测资格及新闻权限。','Check beta access and news permission.'),
    limit:t('已达连接上限，请关闭其他连接。','Connection limit reached. Close another connection.'),
    disabled:t('推送服务暂未开放，继续定时更新。','Streaming is not available yet. Polling continues.')
  };
  const mode=(on?:boolean)=>on?t('实时推送','Live'):t('定时更新 · 30 秒','Polling · 30s');
  const issue=error||state?.reason;
  return <section className="field"><h3>{t('新闻数据','News')}</h3>
    <p>1ms · {mode(state?.states?.latest)}　{t('方程式','Equation')} · {mode(state?.states?.equation)}</p>
    <p className="note">{state?.configured?t('已配置 · 进入新闻页面后连接','Configured · connects while reading news'):t('未配置 · 无需账户即可定时更新','Not configured · polling requires no account')}</p>
    <label>CoinK API Key<input type="password" value={key} autoComplete="off" maxLength={64} onChange={e=>edit(e.target.value)} onKeyDown={e=>{if(e.key==='Enter'){e.preventDefault();if(key.trim())void save(key.trim())}}}/></label>
    <div><button className="button primary" type="button" disabled={busy||!key.trim()} onClick={()=>void save(key.trim())}>{t('验证并保存','Verify & save')}</button>
    {state?.configured&&<button type="button" className="button" disabled={busy} onClick={()=>void save('')}>{t('删除密钥','Remove key')}</button>}</div>
    <a target="_blank" rel="noreferrer" href="https://coink.si/?view=developer">{t('前往 coink.si → 账户 → API 与智能体获取密钥','Get a key on coink.si → Account → API & agents')}</a>
    {issue&&<p role="status">{messages[issue]||t('服务暂不可用，保留原设置。','Unavailable. Previous configuration retained.')}</p>}
  </section>;
}
