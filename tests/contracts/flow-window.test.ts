import assert from 'node:assert/strict';
import test from 'node:test';
import {observations} from '../../server/study-observations.ts';
import type {MarketStudy} from '../../shared/market-study.ts';
import {bucketFlow, lastRecordedMinute} from '../../shared/study-window.ts';
import {pageSchema, type Challenge} from '../../shared/study-inspection.ts';
import {burst} from '../../third-party/liquidity-mapper-fast/src/app/cvd/burst.ts';
import {inspect} from '../../third-party/liquidity-mapper-fast/src/app/coink-inspect.ts';
import type {DataSource} from '../../third-party/liquidity-mapper-fast/src/app/source.ts';
import {FlowSeries} from '../../third-party/liquidity-mapper-fast/src/shared/flow.ts';

const id = 'binance:BTCUSDT';
const to = Date.UTC(2026, 11, 26, 14, 32, 17);
const from = to - 60_000;
const study = {language: 'zh', venues: [{market: {id}}]} as MarketStudy;

test('a burst and the last research bin close on the same second', () => {
  const second = to / 1000;
  const series = new FlowSeries();
  series.set(second - 1800, 0, 0);
  series.set(second, 3_000_000, 0);
  const tape = {id, t0: from, buy: new Float32Array(71), sell: new Float32Array(71)};
  tape.buy[60] = 3_000_000;
  for (const [offset, expected] of [[500, 0], [1000, 3_000_000], [1500, 3_000_000], [11000, 0]]) {
    const now = to + offset;
    const window = lastRecordedMinute(now, now);
    const last = bucketFlow(tape, undefined, window).bins.find(bin => bin.to === window.to);
    assert.equal(burst(series, Math.floor(now / 1000))?.delta ?? 0, expected);
    assert.equal(last?.buy ?? 0, expected);
  }
});

const request: Challenge = {
  id: crypto.randomUUID(), snapshot: crypto.randomUUID(), base: 'BTC', cut: to, observed: to,
  task: {tool: 'inspect', metric: 'sizes', market: id, tf: '1m', from, to, offset: 0, take: 20},
};

test('rolling size bands use recorded orders in [14:31:17, 14:32:17) only', async () => {
  const print = {id, t: from, side: 'sell', price: 100_000, usd: 25_000};
  const buy = new Float32Array(120), sell = new Float32Array(120);
  sell[17] = print.usd;
  buy[18] = 500;
  buy[76] = 3_000_000;
  buy[77] = 6_000_000;
  const source = {
    studyEvents: async () => [[print, {...print, t: to - 1, side: 'buy', usd: 3_000_000},
      {...print, t: from - 1}, {...print, t: to}, {...print, id: 'other'}], []],
    flow: async () => ({instruments: [{id, t0: from - 17_000, buy, sell}]}),
    coverage: async () => ({instruments: [{id, spans: [[from, to]], recovered: []}]}),
  } as unknown as DataSource;
  const read = async () => pageSchema.parse(await inspect(source, request, 0.1, [], new AbortController().signal));
  const page = await read();
  assert.equal(page.rows.length, 6);
  assert.ok(page.rows.every(r => r.from === from && r.to === to));
  assert.deepEqual(page.rows.map(r => r.v[4]), [500, -25_000, 0, 0, 3_000_000, 0]);
  assert.deepEqual(page.rows[4].v.slice(5), [1, 0, 3_000_000, 0, 3_000_000]);
  const facts = observations(study, request.task, page);
  assert.match(facts[0].value, /0–25000 USD（差额估计）/);
  assert.ok(facts[4].value.includes('Delta 3000000'));
  assert.ok(facts[4].value.includes('60 s · 50000 USD/s'));
  buy[76] = 0;
  assert.equal((await read()).note, 'partial');
  buy[76] = 3_000_000;
  delete source.coverage;
  const partial = await read();
  assert.equal(partial.note, 'partial');
  assert.deepEqual(partial.rows.map(r => r.v[4]), [-25_000, 3_000_000]);
  source.flow = async () => { throw Error('missing flow'); };
  assert.deepEqual(await read(), partial);
  source.studyEvents = async () => [[], []];
  assert.equal((await read()).note, 'unrecorded');
});

test('an aligned minute still uses recorded footprint statistics', async () => {
  const start = from - 17_000;
  const task = {...request.task, from: start, to: start + 60_000};
  const stats = {buy: [10, 0, 0, 0, 0, 0, 0, 0], sell: Array(8).fill(0)};
  const source = {footprint: async () => ({bars: [{t: start, stats}]})} as unknown as DataSource;
  const page = await inspect(source, {...request, task}, 0.1, [], new AbortController().signal);
  assert.equal(page.rows.length, 6);
  const [small] = observations(study, task, page);
  assert.ok(small.value.includes('0–25000 USD · 买/卖 10/0'));
  assert.ok(small.value.includes('1 min'));
});
