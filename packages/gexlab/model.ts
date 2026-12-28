import { z } from 'zod';
export const series = 'gex.snapshot.v1';
export function isUsTicker(symbol: string) {
  return (
    /^[A-Z][A-Z0-9]{0,5}(?:[.-][A-Z])?$/.test(symbol) &&
    !/^(BTC|ETH|XBT|DOGE|XRP|BNB|USDT|USDC)$|(?:USDT|USDC|USD)$/.test(symbol)
  );
}
const eastern = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'America/New_York',
  hourCycle: 'h23',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
});
export function et(ms: number) {
  return eastern.format(ms);
}
export const minute = 60_000;
export const day = 1440 * minute;
const ms = z.int().min(1e11).max(1e13);
const positive = z.number().positive().max(1e12);
const size = z.number().nonnegative().max(1e15).nullable();
const option = z.object({
  id: z.string().min(1).max(128),
  side: z.enum(['C', 'P']),
  strike: positive,
  expiry: ms,
  cycle: z.enum(['daily', 'weekly', 'monthly', 'quarterly']).optional(),
  multiplier: positive,
  oi: size,
  volume: size,
  iv: z.number().nullable(),
  bid: size,
  ask: size,
  quoteMs: ms.nullable(),
  forward: positive.optional(),
});
const bar = z
  .object({ time: ms, open: positive, high: positive, low: positive, close: positive, volume: size })
  .refine((b) => b.high >= Math.max(b.close, b.open) && b.low <= Math.min(b.close, b.open));
const snapshot = z
  .object({
    source: z.string().trim().min(1).max(128),
    unit: z.literal('USD'),
    asOfMs: ms,
    gaps: z.array(z.string().max(256)).max(128),
    data: z.object({
      symbol: z.string().min(1).max(32),
      kind: z.enum(['observed', 'reconstructed', 'demo']),
      receivedMs: ms.optional(),
      zone: z.literal('America/New_York'),
      spot: positive,
      spotMs: ms,
      oiMs: ms.nullable(),
      openMs: ms,
      closeMs: ms,
      delayMs: z.int().nonnegative().nullable(),
      volumeWindow: z.literal('session'),
      adv20: positive.optional(),
      priceType: z.enum(['ohlc', 'samples']),
      bars: z.array(bar).max(10000),
      contracts: z.array(option).max(20000),
    }),
  })
  .refine(
    ({ asOfMs, data: d }) =>
      d.openMs <= d.spotMs &&
      d.spotMs <= d.closeMs &&
      d.spotMs <= asOfMs &&
      (d.receivedMs ?? 0) <= asOfMs &&
      (d.oiMs ?? 0) <= asOfMs &&
      d.bars.every((b, i) => b.time <= asOfMs && (!i || d.bars[i - 1].time < b.time)) &&
      new Set(d.contracts.map((c) => c.id)).size === d.contracts.length &&
      d.contracts.every((c) => (c.quoteMs ?? 0) <= asOfMs),
  );
export type Snapshot = z.infer<typeof snapshot>;
export type Option = z.infer<typeof option>;
export type Bar = z.infer<typeof bar>;
export type Translate = (zh: string, en: string) => string;
export function parse(name: string, input: unknown, symbol: string) {
  if (name !== series) throw new Error('series');
  const result = snapshot.parse(input);
  if (!isUsTicker(symbol) || result.data.symbol !== symbol) throw new Error('symbol');
  return result;
}
export function readFile(raw: string, symbol: string) {
  const input = JSON.parse(raw);
  const list: unknown[] = Array.isArray(input) ? input : [input];
  if (!list.length || list.length > 500) throw new Error('count');
  const records = list.map((r) => parse(series, r, symbol)).sort((a, b) => a.asOfMs - b.asOfMs);
  if (
    records.some(
      (r, i) =>
        r.source !== records[0].source ||
        r.data.kind !== records[0].data.kind ||
        r.asOfMs === records[i - 1]?.asOfMs,
    )
  )
    throw new Error('mixed');
  return records;
}
const dates = {
  'America/New_York': new Intl.DateTimeFormat('en-CA', { timeZone: 'America/New_York', dateStyle: 'short' }),
};
export function localDate(s: Snapshot, ms: number) {
  return dates[s.data.zone].format(ms);
}
export function stamp(ms?: number | null) {
  return ms ? new Date(ms).toISOString().slice(0, 19).replace('T', ' ') : '—';
}
export function clock(ms: number) {
  return et(ms).slice(0, 5);
}
export function easternStamp(ms: number) {
  return dates['America/New_York'].format(ms) + ' ' + et(ms) + ' ET';
}
export type Selection = { mode: string; dates: number[]; from: string; to: string };
export const all: Selection = { mode: 'all', dates: [], from: '', to: '' };
export function expirations(s: Snapshot, filter = all) {
  const d = s.data,
    today = localDate(s, d.spotMs);
  const start = Date.parse(today),
    weekday = (new Date(start).getUTCDay() + 6) % 7;
  const contracts = new Map(d.contracts.filter((c) => c.expiry > d.spotMs).map((c) => [c.expiry, c.cycle]));
  return [...contracts.keys()]
    .sort((a, b) => a - b)
    .filter((expiry, i) => {
      const date = localDate(s, expiry),
        offset = (Date.parse(date) - start) / day + weekday;
      switch (filter.mode) {
        case '0DTE':
          return date === today;
        case 'next':
          return i === 0;
        case 'week':
          return offset < 7;
        case 'later':
          return offset >= 7 && offset < 14;
        case 'monthly':
        case 'quarterly':
          return contracts.get(expiry) === filter.mode;
        case 'single':
        case 'pick':
          return filter.dates.includes(expiry);
        case 'range':
          return (!filter.from || date >= filter.from) && (!filter.to || date <= filter.to);
        default:
          return true;
      }
    });
}
export function number(v?: number | null, digits = 2) {
  return v == null || !Number.isFinite(v)
    ? '—'
    : v.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: digits });
}
export function short(v?: number | null) {
  if (v == null || !Number.isFinite(v)) return '—';
  const index = Math.min(4, Math.max(0, Math.floor(Math.log10(Math.abs(v) || 1) / 3)));
  return (
    number(v / 1000 ** index, Math.abs(v) >= 100 * 1000 ** index ? 1 : 2) + ['', 'K', 'M', 'B', 'T'][index]
  );
}
export function pct(v?: number | null) {
  return v == null ? '—' : number(v * 100) + '%';
}
export function distance(v: number | undefined, spot: number) {
  return v == null ? '—' : (v > spot ? '+' : '') + pct((v - spot) / spot);
}
