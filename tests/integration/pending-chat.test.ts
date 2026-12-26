import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { analyzeEvents, researchHistoryChanges } from '../../src/api.ts';
import { readAnalysisRecord, readAnalysisRecords } from '../../src/analysis-record-responses.ts';

test('a first research question can be reopened before the answer arrives', {timeout: 20000}, async t => {
  const dir = mkdtempSync(join(tmpdir(), 'coink-pending-'));
  const original = process.env;
  process.env = {...original, DATA_DIR: dir};
  const http = globalThis.fetch;
  let answer = Promise.withResolvers<void>();
  t.after(() => {
    answer.resolve();
    globalThis.fetch = http;
    process.env = original;
    rmSync(dir, {recursive: true, force: true});
  });
  const { createApp } = await import('../../server/app.ts');
  const { Store } = await import('../../server/store.ts');
  const path = join(dir, 'workspace.json');
  const store = new Store(path);
  const baseUrl = 'http://127.0.0.1:12345/v1';
  store.data.settings = {...store.data.settings, provider:'openai-compatible', model:'synthetic', baseUrl, apiKey:'synthetic'};
  const server = createApp(store).listen(0, '127.0.0.1');
  t.after(() => { server.close(); server.closeAllConnections(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const origin = 'http://127.0.0.1:' + address.port;
  const headers = {origin, 'Content-Type':'application/json'};
  const sessions = origin + '/api/sessions';
  const read = async (id: string) => readAnalysisRecord(await (await http(sessions + '/' + id)).json(), id);
  globalThis.fetch = async (url, options) => {
    if (url === '/api/analyze') return http(origin + url, options);
    assert.ok(String(url).startsWith(baseUrl));
    await answer.promise;
    return Response.json({choices:[{finish_reason:'stop',message:{role:'assistant',content:'你好，有什么市场问题想了解？'}}]});
  };
  const send = (requestId: string, sessionId?: string, signal = t.signal) => {
    const body = {requestId,sessionId,symbol:'BTCUSDT',interval:'1h',method:'订单流',delivery:'agent-v4',
      message:sessionId?'再说一次':'你好',memoryOptions:{personalDataMode:'exclude-all'},
      agent:{version:4,language:'zh',market:'BTCUSDT',tf:'1h',zone:'UTC',selectedMethod:false,freeOnly:true,observed:Date.now(),preferences:{}}};
    return analyzeEvents(body, signal, () => {});
  };
  const id = randomUUID();
  const started = once(researchHistoryChanges, 'started', {signal: t.signal});
  const stream = send(id);
  await Promise.race([started, stream.then(() => assert.fail('History must update before the reply'))]);
  const list = readAnalysisRecords(await (await http(sessions+'?pageSize=30')).json(),
    {query:'',symbol:'',method:'',pinned:false,page:1,pageSize:30});
  assert.deepEqual(list.items.map(row => [row.id,row.title,row.messageCount]), [[id,'你好',1]]);
  assert.deepEqual((await read(id)).messages.map(m => m.content), ['你好']);
  assert.equal(new Store(path).data.sessions[0].id, id);
  answer.resolve();
  assert.equal((await stream).sessionId, id);
  assert.deepEqual((await read(id)).messages.map(m => m.role), ['user','assistant']);
  assert.equal((await send(randomUUID(),id)).sessionId, id);
  assert.deepEqual((await read(id)).messages.map(m => m.role), ['user','assistant','user','assistant']);

  answer = Promise.withResolvers<void>();
  const removed = randomUUID();
  const deleting = once(researchHistoryChanges, 'started', {signal: t.signal});
  const late = send(removed);
  await deleting;
  const pending = await read(removed);
  const deletion = await http(sessions+'/'+removed,{headers,method:'DELETE',body:JSON.stringify({
    expectedRevision:0,expectedUpdatedAt:pending.updatedAt,expectedMessageCount:1,
  })});
  assert.equal(deletion.status,200);
  answer.resolve();
  await assert.rejects(late, /会话|Session/);
  assert.deepEqual(new Store(path).data.sessions.map(row => row.id), [id]);

  answer = Promise.withResolvers<void>();
  const leaving = once(researchHistoryChanges, 'started', {signal: t.signal});
  const tab = new AbortController();
  const interrupted = randomUUID();
  const request = send(interrupted, undefined, tab.signal);
  await leaving;
  tab.abort();
  await assert.rejects(request, {name:'AbortError'});
  assert.equal((await read(interrupted)).messages[0].content, '你好');
  assert.equal(new Store(path).data.sessions[0].id, interrupted);
});
