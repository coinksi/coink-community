import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { themes } from '../contract';
import Workspace from '../index';

import { test } from 'node:test';
import { demo } from '../demo';
import { analyze, atm, base, crossings, greeks, prepare, solve } from '../engine';
import {
  all,
  day,
  et,
  isUsTicker,
  expirations,
  localDate,
  minute,
  parse,
  readFile,
  series,
  type Option,
} from '../model';
import { recent, request } from '../feed';
import { atOrBefore, capturedBars, events, groupBars, mapFuture, signals } from '../history';
import type { ModuleProps, Observation } from '../contract';
const samples = demo('SPY'),
  last = samples.at(-1)!,
  time = last.data.spotMs;
const call: Option = {
  id: '1',
  expiry: time + 365 * day,
  quoteMs: time,
  oi: 10,
  iv: 0.2,
  multiplier: 100,
  strike: 100,
  side: 'C',
  volume: 2,
  bid: null,
  ask: null,
};
function chain(...legs: Partial<Option>[]) {
  return {
    ...last,
    data: { ...last.data, spot: 100, contracts: legs.map((leg, i) => ({ ...call, id: String(i), ...leg })) },
  };
}
function close(actual: number, want: number, tolerance = 1e-8) {
  assert.ok(Math.abs(actual - want) < tolerance, actual + ' vs ' + want);
}
for (const theme of themes)
  for (const language of ['zh', 'en'] as const)
    test(language + ' · ' + theme, () => {
      const html = renderToStaticMarkup(
        React.createElement(Workspace, {
          language,
          theme,
          host: {},
          market: { symbol: 'SPY', venue: 'preview', interval: '1h' },
        }),
      );
      assert.ok(
        html.includes('GEX Lab') &&
          html.includes(theme) &&
          html.includes(language === 'zh' ? '未连接行情源' : 'Feed disconnected'),
      );
    });
test('ATM analytical gamma, independent premium and IV round trip', () => {
  const g = greeks(100, 100, 1, 0.2, 'C');
  close(g.gamma, 0.01984762737385059);
  close(g.price, 7.965567455405804, 2e-5);
  close(solve(100, 100, 1, g.price, 'P')!, 0.2);
  close(g.delta - greeks(100, 100, 1, 0.2, 'P').delta, 1);
  const dt = 1e-6;
  close((greeks(100, 100, 1 - dt, 0.2, 'C').delta - g.delta) / dt / 8760, g.charm);
  close((greeks(100, 100, 1, 0.2 + dt, 'C').delta - g.delta) / dt / 100, g.vanna, 1e-6);
  assert.equal(solve(110, 100, 1, 9, 'C'), null);
  assert.equal(solve(100, 100, 0, 9, 'C'), null);
});
test('USD per 1%, side sign, multiplier, aggregate rows, natural put delta', () => {
  const m = analyze(chain({}, { side: 'P', multiplier: 2 }));
  close(m.total.call, 1984.762737385059);
  close(m.total.put, -m.total.call * 0.02);
  assert.equal(m.rows[0].net, m.total.net);
  assert.equal(m.put, 100);
  assert.equal(m.call, 100);
  assert.equal(m.regime, 1);
  assert.ok(m.valid[1].dex < 0);
  close(m.curve.find((p) => p.x === 100)!.y, m.total.net);
  assert.equal(analyze(chain({ side: 'P' })).regime, -1);
  assert.equal(analyze(chain({}, { side: 'P' })).regime, 0);
});
test('forward gamma transformation and model sweep agree', () => {
  const m = analyze(chain({ forward: 104 }));
  close(m.valid[0].gamma, greeks(104, 100, 1, 0.2, 'C').gamma * 1.04);
  close(m.total.net, m.curve.find((p) => p.x === 100)!.y);
});
test('zero OI, missing OI, IV and stale quote coverage', () => {
  const m = analyze(
    chain({ oi: 0 }, { oi: null }, { iv: null }, { iv: 0 }, { iv: 6 }, { quoteMs: time - 181000 }),
  );
  close(m.coverage, 1 / 6);
  assert.equal(m.total.net, 0);
  assert.equal(m.call, undefined);
  assert.deepEqual(
    m.legs.map((c) => c.reason),
    [null, 'oi', 'iv', 'iv', 'iv', 'time'],
  );
  const book = prepare(chain({ iv: null, bid: 7.96, ask: 7.97 }, { iv: null, bid: 1, ask: 9 }));
  close(book[0].usedIV!, 0.2, 0.0001);
  assert.equal(book[1].usedIV, null);
});
test('wall sides, one flip, multiple flips, absent and zero plateau', () => {
  const put: Partial<Option> = { side: 'P', strike: 97, expiry: time + day * 5 },
    upper = { strike: 103, expiry: time + day * 5 };
  const two = analyze(chain(put, upper));
  assert.equal(two.flips.length, 1);
  assert.equal(two.put, 97);
  assert.equal(two.call, 103);
  const multi = analyze(chain({ ...put, side: 'C' }, upper, { ...put, strike: 100, oi: 20 }));
  assert.equal(multi.flips.length, 2);
  assert.ok(multi.flips[0] < 100 && multi.flips[1] > 100);
  assert.deepEqual(analyze(chain({})).flips, []);
  assert.deepEqual(crossings([0, -1, 0, 0, 1, 0, 1, -1, 0].map((y, x) => ({ x, y }))), [2.5, 6.5]);
});
test('early settlement, expiry and stable 1ms remaining without a T floor', () => {
  const s = chain({ expiry: time }, { expiry: time + 1 }, { expiry: time - 1 });
  const m = analyze(s);
  assert.equal(m.legs.length, 1);
  assert.ok(Number.isFinite(m.total.net) && m.valid[0].gamma > 100);
  assert.equal(analyze(s, expirations(s), { ...base, minutes: 1 }).valid.length, 0);
  s.data.closeMs = time - 1;
  assert.throws(() => parse(series, s, 'SPY'));
});
test('trade date, DST midnight, weekly, monthly, custom and disjoint dates', () => {
  assert.equal(localDate(last, Date.UTC(2026, 0, 10, 4, 30)), '2026-01-09');
  assert.equal(localDate(last, Date.UTC(2026, 6, 10, 4, 30)), '2026-07-10');
  const dates = expirations(last);
  for (const [mode, n] of Object.entries({ '0DTE': 1, week: 3, later: 1, monthly: 1, quarterly: 1, next: 1 }))
    assert.equal(expirations(last, { ...all, mode }).length, n);
  assert.deepEqual(expirations(last, { ...all, mode: 'pick', dates: [dates[0], dates[4]] }), [
    dates[0],
    dates[4],
  ]);
  assert.deepEqual(
    expirations(last, { ...all, mode: 'range', from: '2026-01-13', to: '2026-01-16' }),
    dates.slice(1, 3),
  );
  assert.equal(analyze(last, []).legs.length, 0);
});
test('scenario changes frozen vol, OI and time independently', () => {
  const s = chain({}),
    m = analyze(s);
  close(analyze(s, undefined, { ...base, calls: 50 }).total.net, m.total.net / 2);
  close(analyze(s, undefined, { ...base, move: 1 }).total.net, m.curve.find((p) => p.x === 101)!.y);
  assert.ok(analyze(s, undefined, { ...base, vol: 10 }).total.net < m.total.net);
  assert.equal(analyze(s, undefined, { ...base, exclude: call.expiry }).total.net, 0);
  close(analyze(s, undefined, base, true).total.net, m.total.net * 1.2);
  assert.equal(analyze(chain({ volume: null }), undefined, base, true).valid.length, 0);
});
test('ATM pair interpolation, wide and stale straddles suppressed', () => {
  const s = chain(
    { strike: 99, bid: 3, ask: 3 },
    { strike: 99, side: 'P', bid: 2, ask: 2 },
    { strike: 101, bid: 3, ask: 3 },
    { strike: 101, side: 'P', bid: 4, ask: 4 },
  );
  close(atm(prepare(s), 100, call.expiry).move!, 6);
  s.data.contracts[0].ask = 9;
  assert.equal(atm(prepare(s), 100, call.expiry).move, null);
  s.data.contracts[0].quoteMs = time - 181000;
  assert.equal(atm(prepare(s), 100, call.expiry).iv, null);
});
test('no future snapshot, no fabricated missing minutes or forward outcomes', () => {
  const frames = samples.map((s) => ({ s, m: analyze(s) }));
  assert.equal(atOrBefore(frames, time - 1), frames.at(-2));
  assert.equal(atOrBefore(frames, time + 7 * minute), undefined);
  assert.equal(atOrBefore(frames, frames[0].s.asOfMs - 1), undefined);
  const hits = events(frames, 'flip', 15);
  assert.ok(hits.length);
  const cutoff = hits[0].time;
  assert.equal(
    events(
      frames.filter((f) => f.s.asOfMs <= cutoff),
      'flip',
      15,
    )[0].change,
    null,
  );
  const bars = groupBars(last.data.bars, 5);
  assert.equal(bars.at(-1)?.close, last.data.spot);
  assert.equal(bars[0].time, last.data.bars[4].time);
});
test('signals and futures ratio', () => {
  const s = chain({}),
    prev = { s: { ...s, asOfMs: time - minute }, m: analyze(s) },
    current = { s, m: analyze(chain({ side: 'P' })) };
  assert.deepEqual(signals(prev, current, 0.1, 100, call.expiry), ['put', 'regime', 'strike']);
  assert.equal(mapFuture(501, 5000, 500, 5010.11), 5020);
  assert.equal(mapFuture(501, 0, 500, 5000), undefined);
});
test('schema, timestamps, imports and market identity', () => {
  const data = chain({});
  assert.throws(() => parse('unknown', data, 'SPY'));
  assert.throws(() => parse(series, data, 'QQQ'));
  assert.throws(() => parse(series, chain({ quoteMs: time + 1 }), 'SPY'));
  assert.throws(() => parse(series, chain({ oi: -1 }), 'SPY'));
  assert.throws(() => readFile(JSON.stringify([data, data]), 'SPY'));
  assert.deepEqual(readFile(JSON.stringify(data), 'SPY'), [data]);
});
test('abort stops stale resolution even if transport ignores cancellation', async () => {
  const done: ((x: Observation<unknown>) => void)[] = [],
    signals: AbortSignal[] = [],
    seen: string[] = [];
  const host: ModuleProps['host'] = {
    query: (_name, params, signal) =>
      new Promise((resolve) => {
        done.push(resolve);
        signals.push(signal);
      }),
  };
  function start(symbol: string) {
    return request(
      host,
      { symbol, venue: 'preview', interval: '5m' },
      (x) => seen.push(x.data.symbol),
      (code) => seen.push(code),
    );
  }
  const abort = start('SPY');
  abort();
  start('QQQ');
  done[1]({ ...last, data: { ...last.data, symbol: 'QQQ' } });
  done[0](last);
  await Promise.resolve();
  assert.ok(signals[0].aborted);
  assert.deepEqual(seen, ['QQQ']);
});
test('missing host, broken response and network failure', async () => {
  const market = { symbol: 'SPY', venue: 'test', interval: '1m' };
  for (const [host, want] of [
    [{}, 'disconnected'],
    [{ query: async () => ({ ...last, data: null }) }, 'invalid'],
    [
      {
        query: async () => {
          throw Error();
        },
      },
      'offline',
    ],
  ] as const) {
    const code = await new Promise((resolve) => request(host, market, () => resolve('unexpected'), resolve));
    assert.equal(code, want);
  }
});
test('reloading stored history after manual refresh deduplicates capture keys', () => {
  const records = recent([samples[2], samples[0], samples[1], samples[2], samples[1]]);
  assert.deepEqual(
    records.map((s) => s.asOfMs),
    samples.slice(0, 3).map((s) => s.asOfMs),
  );
});
test('a cursor can look back but session colors cannot bridge missing buckets', () => {
  const s = samples[0],
    frame = { s, m: analyze(s) };
  const bars = samples[1].data.bars;
  const history = capturedBars([frame], bars, 1);
  assert.equal(history[0], frame);
  assert.equal(history[1], undefined);
  assert.equal(atOrBefore([frame], bars[1].time), frame);
});

test('US equities, ETFs and cash indices only; non-US snapshots and venues stay out', () => {
  for (const ticker of ['SPY', 'QQQ', 'BRK.B', 'AAPL', 'SPX', 'NDX']) assert.equal(isUsTicker(ticker), true);
  for (const ticker of ['BTC', 'ETH', 'BTCUSDT', 'SOL-USD']) {
    assert.equal(isUsTicker(ticker), false);
    assert.throws(() => demo(ticker));
  }
  assert.throws(() => parse(series, { ...last, data: { ...last.data, zone: 'UTC' } }, 'SPY'));
  const html = renderToStaticMarkup(
    React.createElement(Workspace, {
      language: 'en',
      theme: 'dark',
      host: {},
      market: { symbol: 'SPY', venue: 'Deribit', interval: '5m' },
    }),
  );
  assert.match(html, /US options only/);
});
test('US expiry shortcuts respect eastern session and AM or PM settlement', () => {
  const am = Date.UTC(2026, 0, 13, 14, 30),
    pm = Date.UTC(2026, 0, 13, 21);
  const s = chain({ expiry: am }, { expiry: pm });
  assert.deepEqual(expirations(s, { ...all, mode: 'next' }), [am]);
  assert.deepEqual(expirations(s, { ...all, mode: 'single', dates: [pm] }), [pm]);
  assert.equal(et(am), '09:30:00');
  assert.equal(et(pm), '16:00:00');
  assert.equal(et(Date.UTC(2026, 6, 6, 14)), '10:00:00');
});
test('10% wall band and 2% neutrality match reference conventions', () => {
  const m = analyze(chain({ strike: 111, oi: 100000 }, { strike: 110 }, { strike: 100 }));
  assert.equal(m.call, 100);
  assert.equal(m.valid.length, 3);
  assert.equal(analyze(chain({ oi: 103 }, { oi: 100, side: 'P' })).regime, 0);
  assert.equal(analyze(chain({ oi: 105 }, { oi: 100, side: 'P' })).regime, 1);
});
