import express, { type ErrorRequestHandler } from 'express';
import { randomBytes, randomInt } from 'node:crypto';
import { attachCommunityResearch, createCommunityResearchService, researchCatalog } from '../agent-api/research-api.ts';
import { attachResearchMcp, readOnlyWebTools, RuntimeError, type McpAuthorization } from '../agent-api/research-mcp.ts';
import { researchOpenApi } from '../agent-api/research-openapi.ts';

export const publicAccess: McpAuthorization = {
  scopes: ['market:read', 'evidence:read'],
  allow(scope) {
    if (scope === 'analysis:run') throw new RuntimeError(403, 'scope_denied', 'Read-only connection');
  },
};

type Engine={service:ReturnType<typeof createCommunityResearchService>;revoke?:()=>Promise<void>};
type Device={id:number;token:string;expires:number;router:express.Express;timer:ReturnType<typeof setTimeout>;stop:AbortController;close?:()=>Promise<void>};

// Pairing secrets are only printed on the local terminal. Restarting discards all grants.
export function localRuntime(service = createCommunityResearchService(), now = Date.now, onRevoke?:()=>Promise<void>, transport: 'http' | 'stdio' = 'http', createDevice?:()=>Engine) {
  const app = express();
  const devices=new Map<string,Device>();
  let sequence=0;
  let closed=false;
  function challenge(){
    return {code:String(randomInt(100_000_000)).padStart(8,'0'),deadline:now()+300_000,attempts:5};
  }
  let pending=challenge();
  const code=pending.code;
  function pair(){
    if(closed || transport!=='http')return;
    pending=challenge();
    return pending.code;
  }
  async function disconnect(device:Device){
    if(!devices.delete(device.token))return;
    clearTimeout(device.timer);
    device.stop.abort();
    await device.close?.();
  }
  async function revoke(){
    if(closed)return;
    closed=true;
    pending.attempts=0;
    await Promise.allSettled(Array.from(devices.values(),disconnect));
    await onRevoke?.();
  }
  function list(){return Array.from(devices.values(),({id,expires})=>({id,expires}));}
  async function remove(id:number){
    const device=Array.from(devices.values()).find(item=>item.id===id);
    if(device)await disconnect(device);
    return !!device;
  }
  const permission: McpAuthorization = {
    ...publicAccess,
    allow(scope) {
      const session=transport==='stdio'?devices.values().next().value:undefined;
      if (!session || now() >= session.expires) {
        throw new RuntimeError(403, 'device_approval_required', '请在本机浏览器确认 CoinK 连接后重新请求。');
      }
      return publicAccess.allow(scope);
    },
  };
  app.disable('x-powered-by');
  app.use((req, res, next) => {
    const host = '127.0.0.1:' + req.socket.localPort;
    res.set({'Cache-Control':'no-store','X-Content-Type-Options':'nosniff',
      'Content-Security-Policy':"default-src 'none'; form-action 'self'; frame-ancestors 'none'"});
    if (req.headers.host !== host || (req.headers.origin && req.headers.origin !== 'http://' + host)) {
      return void res.sendStatus(403);
    }
    next();
  });
  app.get('/runtime', (_req, res) => {
    const buttons = transport === 'stdio'
      ? '<button>允许本机 Agent 只读访问</button>'
      : '<button>生成本机接口令牌</button><button name="web" value="1">仅授权此页 WebMCP</button>';
    const nonce = randomBytes(18).toString('base64');
    res.set('Content-Security-Policy', "default-src 'none'; form-action 'self'; frame-ancestors 'none'; script-src 'nonce-"+nonce+"'");
    res.type('html').send(`<!doctype html><html lang="zh"><meta charset="utf-8"><title>CoinK 设备授权</title>
      <h1>连接本机 CoinK</h1><p>仅允许读取公开行情、合约和结构证据。连接有效期 8 小时，关闭连接器立即失效。</p>
      <form method="post" action="/runtime/approve"><label>终端中显示的八位设备码
      <input name="code" required pattern="[0-9]{8}" autocomplete="off"></label>
      ${buttons}</form>
      <script nonce="${nonce}">
        if (/^#[0-9]{8}$/.test(location.hash)) {
          document.querySelector('input').value = location.hash.slice(1);
          history.replaceState(null,'',location.pathname);
        }
      </script></html>`);
  });
  app.post('/runtime/approve', express.urlencoded({extended:false,limit:'1kb'}), (req,res) => {
    if (req.headers.origin !== 'http://' + req.headers.host) return void res.sendStatus(403);
    if (!pending.attempts || now() >= pending.deadline) return void res.sendStatus(410);
    pending.attempts--;
    if (req.body?.code !== pending.code) return void res.sendStatus(403);
    pending.attempts=0;
    const engine=createDevice?.()??{service};
    const session:Device={id:++sequence,token:randomBytes(32).toString('base64url'),expires:now()+8*3600_000,
      stop:new AbortController(),router:express(),close:engine.revoke,
      timer:setTimeout(()=>void (transport==='stdio'?revoke():disconnect(session)),8*3600_000).unref()};
    devices.set(session.token,session);
    if(transport==='http')attachDevice(session,engine.service,()=>disconnect(session));
    res.set('X-CoinK-Device',String(session.id));
    if (transport === 'stdio') {
      res.type('html').send(`<!doctype html><html lang="zh"><meta charset="utf-8"><title>CoinK MCP</title>
        <p>本机 Agent 已获只读授权。关闭连接器或点击下方按钮可撤销授权。</p>
        <form method="post" action="/runtime/disconnect"><button>撤销授权</button></form></html>`);
      return;
    }
    if (req.body.web==='1') {
      const nonce=randomBytes(18).toString('base64');
      res.set('Content-Security-Policy',"default-src 'none'; connect-src 'self'; script-src 'nonce-"+nonce+"'; frame-ancestors 'none'");
      res.type('html').send(`<!doctype html><html lang="zh"><meta charset="utf-8"><title>CoinK WebMCP</title>
        <h1>CoinK WebMCP</h1><p id="status">此浏览器暂不支持 WebMCP。请重启连接器，选择生成本机接口令牌。</p>
        <button id="revoke">撤销授权</button>
        <script nonce="${nonce}">
          const headers = {authorization: 'Bearer ${session.token}'};
          const display = document.getElementById('status');
          const controller = new AbortController();
          const stop = () => {controller.abort();display.textContent='授权已结束。'};
          document.getElementById('revoke').onclick = async () => {
            stop();
            await fetch('/runtime/revoke',{method:'POST',headers});
          };
          setTimeout(stop,8*3600000);
          if (navigator.modelContext?.registerTool) {
            for (const tool of ${JSON.stringify(readOnlyWebTools()).replaceAll('<',String.fromCharCode(92)+'u003c')}) {
              const path = '/api/v1/' + tool.name.slice('coink_'.length);
              navigator.modelContext.registerTool({...tool,async execute(args) {
                const response = await fetch(path+'?'+new URLSearchParams(args),{headers,signal:controller.signal});
                if(!response.ok) throw Error('行情读取失败 '+response.status);
                return {content:[{type:'text',text:await response.text()}]};
              }},{signal:controller.signal});
            }
            display.textContent='已连接。当前页面提供公开现货、衍生品和市场结构证据。';
          }
        </script></html>`);
      return;
    }
    res.type('text').send('Authorization: Bearer ' + session.token);
  });
  if (transport === 'stdio') {
    app.post('/runtime/disconnect', async (req,res) => {
      if (req.headers.origin !== 'http://' + req.headers.host) return void res.sendStatus(403);
      await revoke();
      res.type('text').send('授权已撤销。重新连接请重启 MCP。');
    });
    return {app,code,revoke,permission,pair,list,remove};
  }
  app.use((req,res,next) => {
    const auth=req.headers.authorization;
    const session=auth?.startsWith('Bearer ')?devices.get(auth.slice(7)):undefined;
    if(!session || now()>=session.expires)return void res.sendStatus(401);
    session.router(req,res,next);
  });
  return {app,code,revoke,permission,pair,list,remove};
}

function attachDevice(session:Device,source:Engine['service'],disconnect:()=>Promise<void>){
  const app=session.router;
  app.disable('x-powered-by');
  const service:Engine['service']={...source,async run(kind,raw,signal){
    const stop=session.stop.signal;
    stop.throwIfAborted();
    const result=await source.run(kind,raw,signal?AbortSignal.any([signal,stop]):stop);
    stop.throwIfAborted();
    return result;
  }};
  app.post('/runtime/revoke',async(_req,res)=>{
    await disconnect();
    res.sendStatus(204);
  });
  app.use(express.json({limit:'32kb'}));
  app.get('/api/v1/catalog', (_req,res) => {
    const catalog = researchCatalog('community');
    res.json({...catalog,scopes:publicAccess.scopes,endpoints:catalog.endpoints.filter(e=>e.kind!=='analysis'),
      mcp:{...catalog.mcp,auth:'bearer',tools:catalog.mcp.tools.filter(name=>name!=='coink_analysis')}});
  });
  app.get('/api/v1/openapi.json', (_req,res) => {
    const spec = researchOpenApi('community');
    spec.info.description = '在 /runtime 授权后使用 Bearer 令牌读取公开行情、合约和结构证据。';
    delete spec.paths['/api/health'];
    delete spec.paths['/api/v1/analysis'];
    for (const methods of Object.values(spec.paths)) {
      for (const operation of Object.values(methods as Record<string,object>)) {
        Object.assign(operation, {security:[{BearerAuth:[]}]});
      }
    }
    Object.assign(spec.components.securitySchemes,{BearerAuth:{type:'http',scheme:'bearer'}});
    res.json(spec);
  });
  app.all('/api/v1/analysis', (_req,res) => res.sendStatus(403));
  attachCommunityResearch(app,service);
  attachResearchMcp(app,service,()=>publicAccess);
  const handleError: ErrorRequestHandler = (err,_req,res,_next) => {
    if (err instanceof RuntimeError) res.status(err.status).json({error:err.code});
    else res.status(400).json({error:'invalid_request'});
  };
  app.use(handleError);
}
