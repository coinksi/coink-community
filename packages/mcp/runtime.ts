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

// One independent local connector process per application. A server restart revokes the grant.
export function localRuntime(service = createCommunityResearchService(), now = Date.now, onRevoke?:()=>Promise<void>, transport: 'http' | 'stdio' = 'http') {
  const app = express();
  const code = String(randomInt(100_000_000)).padStart(8, '0');
  const deadline = now() + 300_000;
  let attempts = 5;
  let session: {token: string; expires: number} | undefined;
  let expiry:ReturnType<typeof setTimeout>|undefined;
  async function revoke() {
    attempts=0;
    session=undefined;
    clearTimeout(expiry);
    await onRevoke?.();
  }
  const permission: McpAuthorization = {
    ...publicAccess,
    allow(scope) {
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
    if (!attempts || now() >= deadline) return void res.sendStatus(410);
    attempts--;
    if (req.body?.code !== code) return void res.sendStatus(403);
    attempts = 0;
    session = {token:randomBytes(32).toString('base64url'), expires:now()+8*3600_000};
    expiry=setTimeout(()=>void revoke(),8*3600_000);
    expiry.unref();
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
    return {app,code,revoke,permission};
  }
  app.use((req,res,next) => {
    if (!session || now() >= session.expires || req.headers.authorization !== 'Bearer ' + session.token) {
      return void res.sendStatus(401);
    }
    next();
  });
  app.post('/runtime/revoke', async (_req,res) => {
    await revoke();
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
  return {app,code,revoke,permission};
}
