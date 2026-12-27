import type { AppState } from './store.ts';
import { chartPages } from './candle-pages.ts';
import type { Fetcher } from '../shared/history.ts';

// Only the embedded phone layout uses this preset. Its first persisted heat
// preference also marks the migration from layouts with automatic overlays.
export function phoneDefaults(state: AppState): void {
  if (typeof state.phoneHeat === 'boolean') return;
  state.phoneHeat = false;
  // The starter script also draws VWAP bands independently of the VWAP switch.
  state.show = {
    candles: true, book: true, script: false, profile: false, traded: false, depth: false,
    oi: false, delta: false, ls: false, funding: false, footprint: false, stats: false,
    lt: false, mirror: false, volume: false, bubbles: false, cvd: false, sizes: false,
  };
  state.absorption = { ...state.absorption, on: false };
  state.liquidations = { ...state.liquidations, on: false };
  state.liqLevels = { ...state.liqLevels, on: false };
  state.keyLevels = { ...state.keyLevels, on: false };
  state.vwap = { ...state.vwap, on: false };
  state.tpo = { ...state.tpo, on: false };
}

const futures = 'https://fapi.binance.com/fapi/v1/klines?';

// The primary candles and the scroll buffer share one reader and cooldown.
// chartPages already handles HTTP 418/429 and 5xx. A mobile connection can
// also end before an HTTP response arrives. Retry only supported pages.
export function phonePages(get: Fetcher, endpoint: string): Fetcher {
  return chartPages(async (url, init) => {
    try {
      return await get(url, init);
    } catch (error) {
      init?.signal?.throwIfAborted();
      if (!endpoint || !(error instanceof TypeError || (error instanceof Error && error.name === 'TimeoutError')) ||
          'status' in error || !url.startsWith(futures)) throw error;
      const query = new URL(url).searchParams;
      if (!['BTCUSDT', 'ETHUSDT'].includes(query.get('symbol') ?? '') ||
          Number(query.get('endTime')) < Date.now() - 7 * 86400000) throw error;
      return get(endpoint + '?' + query, init);
    }
  }, endpoint);
}
