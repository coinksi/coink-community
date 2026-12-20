import {useEffect, useRef, useState} from 'react';
import {useText} from '../../../src/language';
import {scopedStorageKey, setScopedItem, storageScopeVersion} from '../../../src/storage';
import {observe, type Hit, type Observation, type Rule} from './engine';
import {readPreferences, scannerKey, type Preferences} from './preferences';
import {scan, type Snapshot} from './source';

export function useScanner(open:boolean,active:boolean,toast:(message:string)=>void) {
  const t=useText();
  const [prefs,setPrefs]=useState(readPreferences);
  const [scope]=useState(storageScopeVersion);
  const [data,setData]=useState<Snapshot>();
  const [busy,setBusy]=useState(false), [stale,setStale]=useState(false), [unsaved,warn]=useState(false);
  const [online,setOnline]=useState(navigator.onLine);
  const baseline=useRef(new Map<string,Observation>());
  const [status,updateStatus]=useState(new Map<string,Observation>());
  const running=open || active && prefs.rules.length>0;
  const refresh=useRef(()=>{});
  function save(next:Preferences){
    if(scope!==storageScopeVersion())return;
    setPrefs(next);
    try{setScopedItem(scannerKey,JSON.stringify(next));warn(false);}catch{warn(true);}
  }
  function changeRules(rules:Rule[]){
    const keep=new Set(rules.filter(r=>prefs.rules.includes(r)).map(r=>r.key));
    for(const key of baseline.current.keys())if(!keep.has(key))baseline.current.delete(key);
    // The user may be arming before a crossing. The visible, fresh snapshot
    // counts as the first observation, but never as a notification itself.
    if(active&&!document.hidden&&!stale&&online&&data){
      for(const rule of rules){
        if(keep.has(rule.key))continue;
        const first=observe(rule,data.quotes.find(q=>q.key===rule.key),Date.now());
        if(first)baseline.current.set(rule.key,first.sample);
      }
    }
    updateStatus(new Map(baseline.current));
    save({...prefs,rules});
  }
  const latest=useRef({prefs,t,toast,save});
  latest.current={prefs,t,toast,save};
  useEffect(()=>{
    const sync=(event:StorageEvent)=>{
      if(event.key!==null && event.key!==scopedStorageKey(scannerKey))return;
      const next=readPreferences();
      if(JSON.stringify(latest.current.prefs.rules)!==JSON.stringify(next.rules)){
        baseline.current.clear();updateStatus(new Map());
      }
      setPrefs(next);
    };
    window.addEventListener('storage',sync);
    return ()=>window.removeEventListener('storage',sync);
  },[]);
  useEffect(()=>{
    let controller:AbortController|undefined, timer=0;
    const pause=()=>{
      clearTimeout(timer);
      controller?.abort();controller=undefined;
      baseline.current.clear();
    };
    const read=async()=>{
      if(controller || document.hidden || !running || !navigator.onLine)return;
      clearTimeout(timer);
      const current=controller=new AbortController();
      setBusy(true);
      try {
        const next=await scan(current.signal);
        if(current.signal.aborted || scope!==storageScopeVersion() || document.hidden || !navigator.onLine)return;
        if(next.quotes.length)setData(next);
        setStale(!next.quotes.length);
        if(!active)return;
        const {prefs,t,toast,save}=latest.current;
        const quotes=new Map(next.quotes.map(q=>[q.key,q]));
        const hits:Hit[]=[];
        for(const rule of prefs.rules){
          const q=quotes.get(rule.key);
          const event=observe(rule,q,next.checked,baseline.current.get(rule.key));
          if(!event){baseline.current.delete(rule.key);continue;}
          baseline.current.set(rule.key,event.sample);
          if(q&&event.fired)hits.push({key:q.key,price:q.price,time:q.observed,rule});
        }
        updateStatus(new Map(baseline.current));
        if(hits.length){
          save({...prefs,hits:[...hits,...prefs.hits].slice(0,20)});
          toast(`${t('扫描提醒','Scanner alerts')} · ${hits.length} · ${hits[0].key} @ ${hits[0].price}`);
        }
      } catch {
        if(!current.signal.aborted){setStale(true);baseline.current.clear();updateStatus(new Map());}
      } finally {
        if(!current.signal.aborted){
          setBusy(false);controller=undefined;
          timer=window.setTimeout(read,60_000);
        }
      }
    };
    const reset=()=>{
      pause();updateStatus(new Map());setBusy(false);setOnline(navigator.onLine);
      if(!document.hidden && navigator.onLine && running)void read();
      else setStale(true);
    };
    refresh.current=read;
    reset();
    window.addEventListener('online',reset);
    window.addEventListener('offline',reset);
    document.addEventListener('visibilitychange',reset);
    return ()=>{
      pause();refresh.current=()=>{};
      window.removeEventListener('online',reset);
      window.removeEventListener('offline',reset);
      document.removeEventListener('visibilitychange',reset);
    };
  },[running,active,scope]);
  return {prefs, save, changeRules, status, data, busy, online, stale, unsaved, refresh:()=>refresh.current()};
}
