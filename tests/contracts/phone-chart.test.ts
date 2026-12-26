import { test } from 'node:test';
import assert from 'node:assert/strict';
import { phoneDefaults, phonePages } from '../../third-party/liquidity-mapper-fast/src/app/phone-chart.ts';
import type { AppState } from '../../third-party/liquidity-mapper-fast/src/app/store.ts';

test('phone preset migrates automatic overlays once and preserves later choices', () => {
  const state = {
    show: { bubbles: true, volume: true, footprint: true, traded: true, profile: true, script: true, depth: true },
    absorption: { on: true, sdMinutes: 30 }, vwap: { on: true }, liqLevels: { on: true },
    keyLevels: { on: true }, liquidations: { on: true }, tpo: { on: true },
  } as AppState;
  phoneDefaults(state);
  assert.equal(state.phoneHeat, false);
  assert.deepEqual(Object.keys(state.show).filter(k => state.show[k as keyof AppState['show']]), ['candles', 'book']);
  for (const option of [state.absorption, state.vwap, state.liqLevels, state.keyLevels, state.liquidations, state.tpo]) {
    assert.equal(option.on, false);
  }
  assert.equal(state.absorption.sdMinutes, 30);
  state.absorption.on = true;
  state.show.script = true;
  phoneDefaults(state);
  assert.equal(state.show.script, true);
  assert.equal(state.absorption.on, true);
});

test('phone candle requests share a reader, recover network and rate errors, and respect refusals', async () => {
  const end = Math.floor(Date.now()/60000)*60000;
  const query = '?symbol=BTCUSDT&interval=1m&endTime='+end+'&limit=1';
  const native = 'https://fapi.binance.com/fapi/v1/klines'+query;
  const endpoint = 'https://example.org/chart';
  const data = [[end,1,2,1,1,4,end+59999,4,1,1,1,0]];
  for (const error of [new TypeError('network'), Object.assign(Error(), {status:429}), Object.assign(Error(), {status:451})]) {
    const calls: string[] = [];
    const read = phonePages(async url => {
      calls.push(url);
      if (url===native) throw error;
      return data;
    }, endpoint);
    if ('status' in error && error.status===451) {
      await assert.rejects(read(native), error);
      assert.deepEqual(calls, [native]);
    } else {
      assert.deepEqual(await Promise.all([read(native), read(native)]), [data, data]);
      assert.deepEqual(calls, [native, endpoint+query]);
    }
  }
});
