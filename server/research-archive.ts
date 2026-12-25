import { createHash } from 'node:crypto';
import type { Application } from 'express';
import type { Store } from './store.ts';
import { serializeStoredObject } from './store.ts';
import { API_CONTRACT_VERSION } from '../shared/api-contract.ts';
import { workspaceStorageUsage } from './storage-budget.ts';
import { storageUsageSchema } from '../shared/storage-budget.ts';

/** A user's research export; deliberately not an authentication or site disaster backup. */
export function attachResearchArchive(app: Application, store: Store) {
  app.get('/api/data/storage', (_req, res) => {
    store.assertAvailable();
    const memory = storageUsageSchema.parse(app.locals.exportResearchMemoryStorage());
    res.set('Cache-Control', 'no-store').json({ workspace: workspaceStorageUsage(store), memory });
  });
  app.get('/api/data/export', async (_req, res) => {
    store.assertAvailable();
    const { settings: _settings, exchangeConfig: _exchange, ...research } = structuredClone(store.data);
    const payload = { settings: store.publicSettings(), research, memory: app.locals.exportResearchMemory(),
      exportedAt: Math.floor(Date.now() / 1000), apiContract: API_CONTRACT_VERSION };
    // Public community settings may include a model URL; its credentials are never part of an archive.
    payload.settings = { ...payload.settings, baseUrl: '', apiKey: undefined, hasApiKey: false } as typeof payload.settings;

    res.set({ 'Cache-Control': 'no-store', 'Content-Disposition': 'attachment; filename="coink-research-archive.json"' });
    const metadata = { product: 'Coink', format: 'research-archive', schema: 1,
      boundaries: { includes: ['saved chats and chart snapshots', 'plans, manual ledger and reviews', 'reports, alerts, strategies and task records', 'all research memory entries and preferences'],
        excludes: ['system login sessions and credentials', 'configured API keys and exchange secrets; user-authored content is preserved as saved', 'credits and payment ledger', 'browser-only favorites, drawings, chart settings and unsaved drafts'],
        restore: 'No online import or overwrite. Site account and disaster recovery backups require a separate operator workflow.' } };
    const hash = createHash('sha256');
    const read = app.locals.archiveRecord as undefined | ((collection:string, row:{id:string})=>Promise<unknown>);
    if (!read) {
      const value = hash.update(serializeStoredObject(payload)).digest('hex');
      res.json({ ...metadata, payload, digest: { algorithm: 'sha256', value, scope: 'JSON.stringify(payload)' } });
      return;
    }
    // Stream one record at a time while preserving the canonical payload digest.
    res.type('json');
    const write = async (part:string) => {
      if (res.destroyed) throw Error('Export disconnected');
      if (!res.write(part)) await new Promise<void>((resolve,reject)=>{
        const onClose = () => { res.off('drain',onDrain); reject(Error('Export disconnected')); };
        const onDrain = () => { res.off('close',onClose); resolve(); };
        res.once('drain',onDrain);
        res.once('close',onClose);
      });
    };
    const emit = (part:string) => { hash.update(part); return write(part); };
    try {
      await write(JSON.stringify(metadata).slice(0,-1) + ',"payload":');
      await emit('{"settings":' + JSON.stringify(payload.settings) + ',"research":{');
      let separator = '';
      for (const [name, rows] of Object.entries(research)) {
        if (rows === undefined) continue;
        await emit(separator + JSON.stringify(name) + ':');
        separator = ',';
        if (Array.isArray(rows) && ['sessions','reports','automationRuns'].includes(name)) {
          await emit('[');
          for (const [index,row] of rows.entries()) {
            const value = await read(name,row);
            await emit((index ? ',' : '') + serializeStoredObject(value as object));
          }
          await emit(']');
        } else await emit(JSON.stringify(rows));
      }
      const {memory, exportedAt, apiContract} = payload;
      await emit('},' + JSON.stringify({memory, exportedAt, apiContract}).slice(1));
      const digest = {algorithm:'sha256', value:hash.digest('hex'), scope:'JSON.stringify(payload)'};
      await write(',"digest":' + JSON.stringify(digest) + '}');
      res.end();
    } catch (error) {
      if (!res.headersSent) throw error;
      res.destroy();
    }
  });
}
