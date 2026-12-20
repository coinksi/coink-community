import {useEffect, useState, useSyncExternalStore} from 'react';
import {createPortal} from 'react-dom';
import {useText} from '../../../src/language';
import {loadFeature} from '../../../src/components/LoadFeature';
import {getScopedItem, onStorageScopeChange, scopedStorageKey, storageScopeVersion} from '../../../src/storage';
import type {Kind,Venue} from './source';

export type LauncherProps={active:boolean; toast:(text:string)=>void; onChart:(symbol:string,venue:Venue,kind:Kind)=>void};
const Panel=loadFeature(()=>import('./Scanner'),'市场扫描');
const key='coink:scanner:v1';
function configured(){
  try {return Boolean(JSON.parse(getScopedItem(key)??'null')?.rules?.length);}catch{return false;}
}

export default function ScannerLauncher(props:LauncherProps){
  const scope=useSyncExternalStore(onStorageScopeChange,storageScopeVersion);
  return <Launcher {...props} key={scope}/>;
}
function Launcher(props:LauncherProps){
  const t=useText();
  const [open,show]=useState(false), [enabled,enable]=useState(configured);
  useEffect(()=>{
    const refresh=(event:StorageEvent)=>{if(event.key===scopedStorageKey(key)&&configured())enable(true);};
    window.addEventListener('storage',refresh);
    return ()=>window.removeEventListener('storage',refresh);
  },[]);
  return <>
    <button type="button" onClick={()=>{enable(true);show(true);}}>{t('市场扫描与提醒','Market scanner & alerts')}</button>
    {enabled && createPortal(<Panel {...props} open={open} close={()=>show(false)}/>,document.querySelector('.app')??document.body)}
  </>;
}
