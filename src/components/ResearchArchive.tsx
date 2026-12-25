import {useEffect,useState} from 'react';
import {cacheEnabled,setCacheEnabled} from '../../packages/local-storage/session-cache';
import {automaticCopies,deleteCopy,importCopy,listCopies,saveCopy,setAutomaticCopies,syncCopies,type ResearchCopy} from '../../packages/local-storage/research-archive';
import {useText} from '../language';
import {api,download} from '../api';
import {onStorageScopeChange,storageScopeVersion} from '../storage';
import type {AgentRecord} from '../../shared/agent';

export function SaveResearch({agent,content}:{agent:AgentRecord;content:string}) {
  const [status,setStatus]=useState('');
  const t=useText();
  if (agent.external || agent.offer || agent.tools.some(tool=>/paid|data_source/.test(tool.name))) return null;
  return <button type="button" onClick={()=>{
    saveCopy(agent,content).then(()=>setStatus(t('本机已保存','Saved locally')),()=>setStatus(t('本机保存失败，重试','Retry local save')));
  }}>{status||t('保存到本机','Save locally')}</button>;
}

export function ResearchArchive(){
  const t=useText();
  const [rows,setRows]=useState<ResearchCopy[]>([]);
  const [enabled,setEnabled]=useState(false);
  const [cache,setCache]=useState(cacheEnabled);
  const [failed,setFailed]=useState(false);
  const [busy,setBusy]=useState(false);
  useEffect(()=>onStorageScopeChange(()=>{setRows([]);setEnabled(false);setCache(cacheEnabled())}),[]);
  async function update(action:()=>Promise<ResearchCopy[]>) {
    const version=storageScopeVersion();
    setFailed(false);setBusy(true);
    try {
      const data=await action();
      if (version===storageScopeVersion()) {setRows(data);setEnabled(automaticCopies())}
    } catch {setFailed(true)}
    finally {setBusy(false)}
  }
  return <details onToggle={e=>{if(e.currentTarget.open) void update(listCopies)}}>
    <summary>{t('本机研究副本','Local research copies')}</summary>
    <label><input type="checkbox" checked={cache} disabled={busy} onChange={event=>{
      const value=event.target.checked;
      void update(async()=>{await setCacheEnabled(value);setCache(cacheEnabled());return listCopies()});
    }}/>{t('本机缓存最近打开的 10 个普通研究对话，含提问。打开时联网核对版本，关闭此项清空缓存。',
      'Cache up to 10 standard conversations including questions. Validate online when opening. Disable to clear.')}</label>
    <label><input type="checkbox" disabled={busy} checked={enabled} onChange={e=>{
      try {setAutomaticCopies(e.target.checked);setEnabled(e.target.checked)} catch {setFailed(true)}
    }}/>{t('在此浏览器保留最近 50 份普通研究的正文与证据索引','Keep the latest 50 standard answers and evidence indexes in this browser')}</label>
    <small>{t('本机副本独立于会话，删除会话后仍保留。导入的内容仅供阅读。','Copies survive chat deletion. Imports are read-only.')}</small>
    <button type="button" disabled={busy||rows.length>=50} onClick={()=>void update(()=>syncCopies(known=>
      api('/sessions/copies',{method:'POST',body:JSON.stringify({known})})))}>
      {t('从历史会话补齐普通研究','Sync missing standard reports')} ({rows.length}/50)
    </button>
    <small>{t('优先补齐最新完成的研究。只在点击时同步，已有本机内容优先。','Sync on demand, newest first. Existing local copies take precedence.')}</small>
    <label>{t('导入 JSON','Import JSON')}<input type="file" accept=".json" disabled={busy} onChange={e=>{
      const file=e.target.files?.[0];e.target.value='';if(file)void update(()=>importCopy(file));
    }}/></label>
    {failed&&<p role="alert">{t('操作失败，请检查文件格式、重复编号、50 份上限和浏览器存储权限。','Check format, duplicate IDs, the 50-copy limit and storage permissions.')}</p>}
    {rows.map(row=><details key={row.requestId}>
      <summary>{row.symbol} · {row.interval} · {new Date(row.at).toLocaleString()}</summary>
      <p style={{whiteSpace:'pre-wrap'}}>{row.content}</p>
      {row.evidence.map(e=><small key={e.id}>{e.id} · {e.name} · {e.source}</small>)}
      <button type="button" onClick={()=>download('CoinK-'+row.requestId+'.json',JSON.stringify(row,null,2),'application/json')}>{t('导出','Export')}</button>
      <button type="button" disabled={busy} onClick={()=>void update(()=>deleteCopy(row.requestId))}>{t('删除本机副本','Delete local copy')}</button>
    </details>)}
  </details>;
}
