import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readPreview, savePreview } from '../../third-party/liquidity-mapper-fast/src/app/candle-preview.ts';
import { Engine } from '../../third-party/liquidity-mapper-fast/src/shared/engine.ts';
import type { BrowserVenue } from '../../third-party/liquidity-mapper-fast/src/shared/venues.ts';
import { feedsWorker, warmRaster, takeRaster, stopStartupWorker } from '../../third-party/liquidity-mapper-fast/src/app/startup-workers.ts';
import { milestone, timingSummary } from '../../third-party/liquidity-mapper-fast/src/app/startup-timing.ts';
import type { CandleRow } from '../../third-party/liquidity-mapper-fast/src/app/types.ts';

const minute = 60_000;
const base = Date.UTC(2026, 11, 27, 12);
const key = 'binance:BTCUSDT|1m';
const row = (offset: number): CandleRow => [base + offset * minute, 101, 105, 100, 104, 10];

test('only recent closed, contiguous bars from this market and interval are previewed', () => {
  const data = new Map<string, string>();
  const location = { search: '' };
  Object.assign(globalThis, { window: {}, location });
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: {
    getItem: (name: string) => data.get(name),
    setItem: (name: string, value: string) => data.set(name, value),
  } });
  try {
    const now = base + 5000;
    savePreview(key, [-6,-5,-2,-1,0].map(row), minute, now);
    assert.deepEqual(readPreview(key, minute, now), [row(-2), row(-1)]);
    for (const other of ['binance:ETHUSDT|1m', 'binancespot:BTCUSDT|1m', 'binance:BTCUSDT|5m']) {
      assert.equal(readPreview(other, minute, now), undefined);
    }
    assert.equal(readPreview(key, minute, now + 4 * minute), undefined);
    assert.equal(readPreview(key, minute, now - minute), undefined);
    for (const search of ['?persist=0', '?history=off']) {
      location.search = search;
      assert.equal(readPreview(key, minute, now), undefined);
    }
    location.search = '';
    const name = [...data.keys()][0]!;
    for (const rows of [[row(-3),row(-1)], [row(-1),row(0)], [row(-2),[base-minute,101,100,102,103,10]]]) {
      data.set(name, JSON.stringify({ key, requestedAt: now, rows }));
      assert.equal(readPreview(key, minute, now), undefined);
    }
    data.set(name, 'bad data');
    assert.equal(readPreview(key, minute, now), undefined);
    Object.defineProperty(globalThis,'localStorage',{ configurable:true, get() { throw Error('unavailable'); } });
    assert.doesNotThrow(() => savePreview(key, [row(-2),row(-1)], minute, now));
    assert.equal(readPreview(key, minute, now), undefined);
    milestone('quote');
    milestone('quote');
    assert.match(timingSummary(), /^quote \d+ms$/);
  } finally {
    for (const name of ['window','localStorage','location']) Reflect.deleteProperty(globalThis, name);
  }
});

test('preferred exchange connects first, preserving selection, aggregate order and connection count', () => {
  const starts: string[] = [];
  const venues = ['binance','bybit','okx'].map(id => ({
    id, listed:true, recommended:true, name:id, kind:'perp',
    make: () => ({ book: { start: () => starts.push(id), stop() {}, instrumentId:id + ':BTCUSDT' }, feeds:[] }),
  }));
  const engine = new Engine({ venues: venues as unknown as BrowserVenue[] });
  engine.select(['binance', 'okx'], 'okx:BTC-USDT-SWAP');
  engine.select(['binance', 'okx'], 'bybit:BTCUSDT');
  assert.deepEqual(starts, ['okx', 'binance']);
  assert.deepEqual(engine.selected, ['binance', 'okx']);
});

test('boot hands off one worker per role even when raster is ready before main', () => {
  const workers: StubWorker[] = [];
  class StubWorker extends EventTarget {
    onmessage?: (event: { data: { type: string } }) => void;
    stopped = false;
    constructor() { super(); workers.push(this); }
    terminate() { this.stopped = true; }
  }
  Object.assign(globalThis, { Worker: StubWorker });
  try {
    const feeds = feedsWorker();
    warmRaster();
    workers[1]!.onmessage?.({data: { type: 'ready' }});
    assert.equal(feedsWorker(), feeds);
    const active = takeRaster();
    assert.equal(active.worker, workers[1]);
    assert.equal(active.ready, true);
    assert.equal(workers.length, 2);
    stopStartupWorker();
    assert.equal(workers[0]!.stopped, true);
    assert.equal(workers[1]!.stopped, false);
  } finally {
    stopStartupWorker();
    Reflect.deleteProperty(globalThis, 'Worker');
  }
});
