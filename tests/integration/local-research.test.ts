import assert from 'node:assert/strict';
import { once } from 'node:events';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

// A local installation can share a machine with other deployments.
test('the local application ignores hosted settings and keeps its own research routes', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'coink-local-research-'));
  const previous = process.env;
  process.env = { ...previous, DATA_DIR: dir, COINK_CLOUDFLARE: '1', COINK_RUNTIME_PRODUCTION: '1' };
  t.after(() => {
    process.env = previous;
    rmSync(dir, { recursive: true, force: true });
  });
  const { createApp } = await import('../../server/app.ts');
  const { Store } = await import('../../server/store.ts');
  const app = createApp(new Store(join(dir, 'workspace.json')), {}, undefined, undefined, {
    COINK_TURNSTILE_SITE_KEY: 'example', COINK_TURNSTILE_SECRET: 'example',
  });
  const server = app.listen(0, '127.0.0.1');
  t.after(() => { server.close(); server.closeAllConnections(); });
  await once(server, 'listening');
  const address = server.address();
  assert.ok(address && typeof address !== 'string');
  const base = 'http://127.0.0.1:' + address.port + '/api/';
  async function read(path: string) {
    const response = await fetch(base + path);
    assert.equal(response.status, 200, path);
    assert.doesNotMatch(response.headers.get('content-security-policy') ?? '', /challenges[.]cloudflare[.]com/);
    return response.json();
  }
  assert.equal((await read('edition')).accountRequired, false);
  assert.equal((await read('health')).mode, 'local-research');
  assert.equal((await read('automations')).runtime.mode, 'local');
  assert.equal((await read('news/articles')).siteKey, undefined);
  const models = await read('study/models');
  assert.equal(models.agentV4, true);
  assert.equal(models.research.team, false);
  assert.equal(models.research.quant, false);
  assert.equal(models.research.classifier, false);
  const catalog = await read('v1/catalog');
  assert.equal(catalog.edition, 'community');
  assert.equal(catalog.mcp.auth, 'loopback');
  assert.ok(catalog.mcp.tools.includes('coink_analysis'));
  assert.equal((await fetch(base+'v1/catalog', { headers: { 'x-forwarded-for': '192.0.2.1' } })).status, 403);
});
