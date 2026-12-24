import { join } from 'node:path';
import { RuntimeError as ResearchError } from '../agent-api/research-mcp.ts';
import { createResearchService } from '../agent-api/research-api.ts';
import type {publicSpot, publicOrderFlow, publicDerivatives} from '../market-data/public-market.ts';

// The optional CLI dependency is installed with the connector, outside the terminal build.
type Page = {
  isClosed():boolean;
  addScriptTag(options:{path:string}):Promise<unknown>;
  evaluate<T>(fn:(input:Invocation)=>Promise<T>,input:Invocation):Promise<T>;
};
type Browser = {newPage():Promise<Page>;close():Promise<void>;isConnected():boolean};
type Invocation={method:'publicSpot'|'publicDerivatives'|'publicOrderFlow';args:unknown[]};

export function browserMarket() {
  let instance:Promise<{browser:Browser;page:Page}>|undefined;
  let revoked=false;
  let activeReads=0;
  let timer:ReturnType<typeof setTimeout>|undefined;
  async function launch() {
    const {chromium}=require('playwright-core');
    const executablePath=process.env.COINK_BROWSER_PATH;
    const browser:Browser=await chromium.launch({
      headless:true, executablePath, channel:executablePath?undefined:'chrome',chromiumSandbox:true,
      env:Object.fromEntries(Object.entries(process.env).filter(([key])=>
        /^(PATH|SYSTEMROOT|WINDIR|TEMP|TMP|TMPDIR|HOME|USERPROFILE|LOCALAPPDATA|LANG|DISPLAY|XDG_RUNTIME_DIR)$/i.test(key))),
    });
    try {
      const page=await browser.newPage();
      await page.addScriptTag({path:join(__dirname,'market.js')});
      return {browser,page};
    } catch(error) {
      await browser.close();
      throw error;
    }
  }
  async function close() {
    clearTimeout(timer);
    const prior=instance;
    instance=undefined;
    if(prior) await prior.then(({browser})=>browser.close()).catch(()=>{});
  }
  function scheduleIdleClose() {
    if (activeReads || !instance || revoked) return;
    clearTimeout(timer);
    timer=setTimeout(()=>void close(),90_000);
    timer.unref();
  }
  async function invoke<T>(method:Invocation['method'],args:unknown[],signal?:AbortSignal):Promise<T> {
    signal?.throwIfAborted();
    if(revoked) throw new ResearchError(403,'device_revoked','设备授权已撤销');
    clearTimeout(timer);
    activeReads++;
    const current=instance??=launch();
    try {
      const {page,browser}=await current;
      if(!browser.isConnected() || page.isClosed()) throw Error('Browser closed');
      signal?.throwIfAborted();
      const data=await page.evaluate<T>(async ({method,args})=>{
        const market=(globalThis as unknown as {CoinKMarket:Record<string,(...args:unknown[])=>Promise<T>>}).CoinKMarket;
        return market[method](...args);
      },{method,args});
      signal?.throwIfAborted();
      if (revoked) throw Error('Revoked');
      return data;
    } catch {
      const live=await current.catch(()=>undefined);
      if (current===instance && (!live?.browser.isConnected() || live.page.isClosed())) await close();
      signal?.throwIfAborted();
      throw new ResearchError(503,'browser_market_unavailable','浏览器行情读取失败，请检查浏览器和数据源');
    } finally {
      activeReads--;
      scheduleIdleClose();
    }
  }
  const spot:typeof publicSpot=(symbol,interval,limit,options)=>invoke('publicSpot',[symbol,interval,limit],options?.signal);
  const orderFlow:typeof publicOrderFlow=(symbol,source,at,signal,options,identity)=>
    invoke('publicOrderFlow',[symbol,source,at,undefined,options,identity],signal);
  const derivatives:typeof publicDerivatives=(symbol,signal)=>invoke('publicDerivatives',[symbol],signal);
  return {
    service:createResearchService(spot,undefined,orderFlow,derivatives),
    revoke(){ revoked=true;return close(); },
  };
}
