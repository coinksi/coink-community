import { test } from 'node:test';
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createResearchMcp } from '../../agent-api/research-mcp.ts';
import { createCommunityResearchService } from '../../agent-api/research-api.ts';
import { localRuntime, publicAccess } from '../runtime.ts';

test('read-only connector filters both discovery and dispatch',async t=>{
  const server = createResearchMcp(createCommunityResearchService(),publicAccess);
  const client = new Client({name:'test',version:'1'});
  const [a,b] = InMemoryTransport.createLinkedPair();
  await Promise.all([server.connect(a),client.connect(b)]);
  t.after(()=>client.close());
  assert.deepEqual((await client.listTools()).tools.map(tool=>tool.name),['coink_market','coink_derivatives','coink_evidence']);
  await assert.rejects(client.callTool({name:'coink_analysis',arguments:{}}), /未知/);
});

test('WebMCP approval page registers only the same three read-only tools',async t=>{
  const {app,code}=localRuntime();
  const server=app.listen(0,'127.0.0.1');
  t.after(()=>{server.close();server.closeAllConnections()});
  await once(server,'listening');
  const address=server.address();
  assert.ok(address && typeof address!=='string');
  const origin='http://127.0.0.1:'+address.port;
  const response=await fetch(origin+'/runtime/approve',{method:'POST',headers:{origin},body:new URLSearchParams({code,web:'1'})});
  const page=await response.text();
  assert.match(page,/navigator.modelContext.registerTool/);
  assert.match(page,/coink_market/);
  assert.match(page,/coink_derivatives/);
  assert.match(page,/coink_evidence/);
  assert.doesNotMatch(page,/coink_analysis/);
});

test('stdio requires explicit approval and never exposes a parallel REST endpoint', async t => {
  const {app, code, permission} = localRuntime(undefined, Date.now, undefined, 'stdio');
  const listener = app.listen(0, '127.0.0.1');
  t.after(() => { listener.close(); listener.closeAllConnections(); });
  await once(listener, 'listening');
  const address = listener.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const approve = () => fetch(origin + '/runtime/approve', {
    method: 'POST', headers: {origin}, body: new URLSearchParams({code,web:'1'}),
  });
  const read = () => permission.allow('market:read');
  assert.throws(read, {code:'device_approval_required'});
  const page = await approve();
  assert.equal(page.status, 200);
  assert.doesNotMatch(await page.text(), /Bearer/);
  await read();
  assert.throws(() => permission.allow('analysis:run'), {code:'scope_denied'});
  assert.equal((await fetch(origin + '/api/v1/catalog')).status, 404);
  assert.equal((await fetch(origin + '/runtime/disconnect', {method:'POST'})).status, 403);
  await read();
  assert.equal((await fetch(origin + '/runtime/disconnect', {method:'POST', headers:{origin}})).status, 200);
  assert.throws(read, {code:'device_approval_required'});
  assert.equal((await approve()).status, 410);
});

for (const end of ['expiry','revoke','code expiry']) {
  test('loopback connector · '+end, async t=>{
    let now = Date.now();
    const {app,code} = localRuntime(undefined,()=>now);
    const server = app.listen(0,'127.0.0.1');
    t.after(()=>{server.close();server.closeAllConnections()});
    await once(server,'listening');
    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const origin = 'http://127.0.0.1:' + address.port;
    const approve = (source:string, value:string)=>fetch(origin+'/runtime/approve',{
      method:'POST', headers:{origin:source}, body:new URLSearchParams({code:value})
    });
    const catalog = origin+'/api/v1/catalog';
    assert.equal((await fetch(catalog)).status,401);
    assert.equal((await approve('https://example.com',code)).status,403);
    assert.equal((await approve(origin,'wrong')).status,403);
    if (end==='code expiry') {
      now += 300000;
      assert.equal((await approve(origin,code)).status,410);
      return;
    }
    const auth = await approve(origin,code);
    assert.equal(auth.status,200);
    const headers = {authorization:(await auth.text()).slice('Authorization: '.length)};
    assert.equal((await approve(origin,code)).status,410);
    assert.equal((await fetch(catalog,{headers})).status,200);
    const spec = await (await fetch(origin+'/api/v1/openapi.json',{headers})).json();
    assert.equal(spec.paths['/api/v1/analysis'],undefined);
    assert.equal((await fetch(origin+'/api/v1/analysis',{headers,method:'POST'})).status,403);
    if (end==='expiry') now+=8*3600_000;
    else assert.equal((await fetch(origin+'/runtime/revoke',{headers,method:'POST'})).status,204);
    assert.equal((await fetch(catalog,{headers})).status,401);
  });
}

test('HTTP devices have separate engines, codes, revocation and in-flight cancellation',async t=>{
  const closed:number[]=[];
  let count=0;
  let ready!:()=>void;
  const started=new Promise<void>(done=>{ready=done});
  const runtime=localRuntime(undefined,Date.now,undefined,'http',()=>{
    const id=++count;
    return {revoke:async()=>{closed.push(id)},service:{...createCommunityResearchService(),async run(_kind,_raw,signal){
      if(id===1){
        ready();
        await new Promise<void>(resolve=>signal!.addEventListener('abort',()=>resolve(),{once:true}));
      }
      return {id} as never;
    }}};
  });
  const server=runtime.app.listen(0,'127.0.0.1');
  t.after(async()=>{await runtime.revoke();server.close();server.closeAllConnections()});
  await once(server,'listening');
  const address=server.address();
  assert.ok(address && typeof address!=='string');
  const origin='http://127.0.0.1:'+address.port;
  async function approve(code:string){
    const response=await fetch(origin+'/runtime/approve',{method:'POST',headers:{origin},body:new URLSearchParams({code})});
    assert.equal(response.status,200);
    return {authorization:(await response.text()).slice('Authorization: '.length)};
  }
  const first=await approve(runtime.code);
  const second=await approve(runtime.pair()!);
  assert.notEqual(first.authorization,second.authorization);
  assert.deepEqual(runtime.list().map(item=>item.id),[1,2]);
  assert.doesNotMatch(JSON.stringify(runtime.list()),/token/);
  const url=origin+'/api/v1/market';
  const pending=fetch(url,{headers:first});
  await started;
  assert.equal(await runtime.remove(1),true);
  assert.equal((await pending).ok,false);
  assert.equal((await fetch(url,{headers:first})).status,401);
  assert.deepEqual(await (await fetch(url,{headers:second})).json(),{id:2});
  assert.deepEqual(closed,[1]);
  assert.equal((await fetch(origin+'/runtime/revoke',{method:'POST',headers:second})).status,204);
  assert.deepEqual(closed,[1,2]);
  assert.deepEqual(runtime.list(),[]);
});
