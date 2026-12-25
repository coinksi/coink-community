import { useEffect, useState, useRef } from 'react';
import { RefreshCw,X } from 'lucide-react';
import { api,type AnalysisEvent } from '../../src/api';
import {onAccountSessionChange,onStorageScopeChange} from '../../src/storage';
import type {Challenge,Page} from '../../shared/study-inspection';
import {activeInspections,pendingInspections} from './reconnect';
import type { AnalysisRecoveryRequest } from '../../src/analysis-recovery';
import type { AnalysisRecoveryState } from '../../src/components/useAnalysisRecovery';
import { useText } from '../../src/language';
export default function AnalysisRecovery({
  inspect,
  request,
  state,
  checking,
  verify,
  finish,
  open,
  resume,
  auto,
}: {
  request: AnalysisRecoveryRequest;
  inspect?: (job:Challenge,signal:AbortSignal)=>Promise<Page>;
  state?: AnalysisRecoveryState;
  checking: boolean;
  verify: () => void;
  finish: () => void;
  open: (result: AnalysisEvent) => Promise<void>;
  resume?: () => void;
  auto?: boolean;
}) {
  const t = useText(),
    [error, set] = useState(''),
    [opening, wait] = useState(false),
    once = useRef(false);
  const s = state?.status ?? 'unknown';
  const inspection=useRef<AbortController|null>(null);
  useEffect(()=>()=>inspection.current?.abort(),[request.requestId]);
  async function reconnect(){
    if(!inspect || inspection.current || !state?.waiting?.length || !('symbol' in request))return;
    const controller=new AbortController();
    inspection.current=controller;
    const cancel=()=>controller.abort();
    const offScope=onStorageScopeChange(cancel);
    const offSession=onAccountSessionChange(cancel);
    const {signal}=controller;
    const id=request.requestId;
    set('');wait(true);
    try{
      const current=await api('/analysis-requests/'+id,{signal});
      if(current.requestId!==id || current.status!=='running')return;
      const jobs=activeInspections(state.waiting,pendingInspections(current.waiting,request.symbol));
      const results=await Promise.allSettled(jobs.map(async job=>{
        const page=await inspect(job,signal);
        signal.throwIfAborted();
        if(!page.rows.length && !page.archive)throw Error('Missing sample');
        await api('/study/'+id+'/read',{method:'POST',signal,body:JSON.stringify({challenge:job,page})});
      }));
      if(results.some(result=>result.status==='rejected'))throw Error('Inspection expired');
    }catch{
      if(!signal.aborted)set(t('部分行情已过期或缺失，请核对任务。','Some samples expired or are missing. Check task status.'));
    }finally{
      offScope();offSession();
      if(!signal.aborted){wait(false);verify();}
      cancel();inspection.current=null;
    }
  }
  const restore = async () => {
    if (!state?.result || opening) return;
    wait(true);
    try {
      await open(state.result);
    } catch (e) {
      set((e as Error).message);
    } finally {
      wait(false);
    }
  };
  useEffect(() => {
    if (auto && s === 'saved' && !once.current && state?.result?.message?.agent) {
      once.current = true;
      void restore();
    }
  }, [s, auto]);
  if (!state || s==='deleted' || s==='not_found') return null;
  if (s==='failed' || s==='interrupted') {
    if (!state.draft && !resume) return null;
    return <div className="research-tail">
      {state.draft && <details><summary>{t('未完成的草稿','Partial answer')}</summary><p>{state.draft}</p></details>}
      {resume && <button type="button" onClick={resume}><RefreshCw size={13}/>{s==='failed'?t('重试','Retry'):t('继续生成','Continue')}</button>}
      <button type="button" onClick={finish} aria-label={t('收起','Dismiss')}><X size={14}/></button>
    </div>;
  }
  if (auto && s==='saved' && !error && state.result?.message?.agent) return null;
  return <div className="research-tail" role="status">
    {error || (s==='running'?t('研究进行中…','Research in progress…'):s==='unknown'?t('正在同步研究…','Syncing research…'):null)}
    {s==='running' && inspect && !!state.waiting?.length && 'symbol' in request && <button disabled={opening} onClick={reconnect}>
      {t('允许本次补交历史行情','Allow this history read')} · {request.symbol} × {state.waiting.length}
    </button>}
    {s==='saved' && <button disabled={opening} onClick={restore}>{t('查看结果','Show result')}</button>}
    {s==='unknown' && state.error && <button disabled={checking} onClick={verify}>{t('重试','Retry')}</button>}
  </div>;
}
