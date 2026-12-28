import { isUsTicker, day, minute, type Snapshot, type Bar, type Option } from './model';
import { greeks } from './engine';
export const markets = ['SPY', 'QQQ', 'IWM', 'DIA', 'TSLA', 'NVDA', 'AAPL', 'SPX', 'NDX'];
const levels: Record<string, number> = {
  SPY: 602,
  QQQ: 524,
  IWM: 218,
  DIA: 430,
  TSLA: 380,
  NVDA: 140,
  AAPL: 230,
  SPX: 6050,
  NDX: 21200,
};
const cycles = ['daily', 'daily', 'weekly', 'weekly', 'monthly', 'quarterly'] as const;
export function demo(symbol: string) {
  if (!isUsTicker(symbol) || !markets.includes(symbol)) throw Error('US ticker required');
  const center = levels[symbol],
    step = center >= 10000 ? 25 : center >= 1000 ? 5 : center >= 300 ? 1 : 0.5;
  const start = Date.UTC(2026, 0, 12, 14, 30),
    close = start + 390 * minute;
  const peak = (x: number, width: number) => Math.exp(-((x / width) ** 2));
  const price = (i: number) =>
    center +
    step *
      (1.8 * Math.sin(i / 26) -
        2.4 * Math.cos(i / 55) +
        0.57 * Math.sin(i / 4) +
        0.14 * Math.cos(i * 5) +
        0.16 * Math.sin(i * 2.07));
  const bars: Bar[] = Array.from({ length: 251 }, (_, i) => ({
    time: start + i * minute,
    open: price(i - 1),
    close: price(i),
    high: Math.max(price(i - 1), price(i)) + step * 0.21,
    low: Math.min(price(i - 1), price(i)) - step * 0.18,
    volume: Math.round(130000 + 83000 * Math.cos(i * 1.9)),
  }));
  return Array.from({ length: 51 }, (_, j): Snapshot => {
    const spotMs = start + j * 5 * minute,
      spot = price(j * 5),
      contracts: Option[] = [];
    for (const [e, offset] of [0, 1, 4, 11, 39, 67].entries()) {
      const expiry = close + day * offset - (offset === 67 ? 60 * minute : 0);
      for (let i = -28; i <= 28; i++)
        for (const side of ['C', 'P'] as const) {
          const strike = center + step * i,
            dir = side === 'C' ? 1 : -1;
          const iv =
            (e === 0 ? 0.293 : 0.19) + 0.012 * Math.cos(j / 11) + 0.00012 * i * i - 0.001 * i + 0.005 * e;
          const mark = greeks(spot, strike, (expiry - spotMs) / (365 * day), iv, side).price;
          const offsetPeak = dir * (e ? 7 : 3) + (e % 3);
          const noise = 0.65 + 0.35 * Math.sin(i * 8.3 + dir * 4 + e * 11);
          const oi = Math.round(
            ((1500 +
              peak(i - offsetPeak, 1.12) * 65000 +
              peak(i - dir * 2, 5) * 11000 +
              noise * peak(i - dir * 9, 16) * 13500 +
              (i % 5 === 0 ? 8000 : 0)) *
              (dir === 1 ? 1.22 : 1)) /
              (1 + 0.35 * e),
          );
          contracts.push({
            id: [symbol, offset, strike, side].join('-'),
            expiry,
            cycle: cycles[e],
            strike,
            side,
            iv,
            oi,
            multiplier: 100,
            volume: Math.round(((oi * j) / 85) * noise),
            bid: Math.max(0, mark - 0.01),
            ask: mark + 0.01,
            quoteMs: spotMs,
          });
        }
    }
    return {
      source: 'CoinK Demo',
      unit: 'USD',
      gaps: [],
      asOfMs: spotMs,
      data: {
        symbol,
        spot,
        spotMs,
        kind: 'demo',
        oiMs: start - 3 * day + 390 * minute,
        openMs: start,
        closeMs: close,
        delayMs: 0,
        adv20: symbol === 'SPX' || symbol === 'NDX' ? undefined : 32000000000,
        zone: 'America/New_York',
        volumeWindow: 'session',
        priceType: 'ohlc',
        bars: bars.slice(0, j * 5 + 1),
        contracts,
      },
    };
  });
}
