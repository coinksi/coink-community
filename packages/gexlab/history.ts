import { minute, type Snapshot, type Bar } from './model';
import { atm, type Analysis } from './engine';
export interface Frame {
  s: Snapshot;
  m: Analysis;
}
export function atOrBefore(frames: Frame[], ms: number, maxAge = 6 * minute) {
  const frame = frames.findLast((f) => f.s.asOfMs <= ms);
  if (frame && ms - frame.s.asOfMs <= maxAge) return frame;
}
export function groupBars(raw: Bar[], interval: number) {
  const bars: Bar[] = [];
  let last = -1;
  for (const b of raw) {
    const key = Math.floor(b.time / (interval * minute));
    if (key !== last) {
      bars.push({ ...b });
      last = key;
      continue;
    }
    const prev = bars.at(-1)!;
    prev.time = b.time;
    prev.high = Math.max(prev.high, b.high);
    prev.low = Math.min(prev.low, b.low);
    prev.close = b.close;
    prev.volume = prev.volume == null || b.volume == null ? null : prev.volume + b.volume;
  }
  return bars;
}
// A heat cell represents observations in its own bucket. A past value is only used for cursor inspection.
export function capturedBars(frames: Frame[], bars: Bar[], interval: number) {
  return bars.map((b) => {
    const f = atOrBefore(frames, b.time, interval * minute);
    if (f && Math.floor(f.s.asOfMs / (interval * minute)) === Math.floor(b.time / (interval * minute)))
      return f;
  });
}
export const levels = ['call', 'put', 'flip'] as const;
export type Level = (typeof levels)[number];
export function events(frames: Frame[], level: Level, horizon: number) {
  const result = [];
  for (let i = 1; i < frames.length; i++) {
    const a = frames[i - 1],
      b = frames[i],
      k = a.m[level];
    if (
      k == null ||
      !b.m.valid.length ||
      b.s.data.spotMs <= a.s.asOfMs ||
      a.s.data.openMs !== b.s.data.openMs ||
      b.s.asOfMs - a.s.asOfMs > 6 * minute
    )
      continue;
    const dir = Math.sign(k - a.m.spot);
    if (!dir || dir * (b.m.spot - k) < 0) continue;
    const target = b.s.asOfMs + horizon * minute;
    const end = frames.find((f) => f.s.asOfMs >= target);
    const valid =
      end &&
      end.s.asOfMs - target < minute &&
      end.s.data.spotMs > b.s.asOfMs &&
      end.s.data.openMs === b.s.data.openMs;
    const expiry = b.m.legs.reduce((v, c) => Math.min(v, c.expiry), Infinity);
    const iv = atm(b.m.legs, b.m.spot, expiry).iv;
    const finalIV = valid ? atm(end.m.legs, end.m.spot, expiry).iv : null;
    const ivChange = iv != null && finalIV != null ? 100 * (finalIV - iv) : null;
    result.push({
      time: b.s.asOfMs,
      k,
      spot: b.m.spot,
      regime: a.m.regime,
      ivChange,
      change: valid ? end.m.spot / b.m.spot - 1 : null,
      held: valid ? dir * (end.m.spot - k) > 0 : null,
    });
  }
  return result;
}
export const alerts = ['call', 'put', 'flip', 'regime', 'walls', 'strike', 'move', 'node'] as const;
export type Alert = (typeof alerts)[number];
export function signals(
  prev: Frame | undefined,
  current: Frame,
  threshold: number,
  strike: number,
  expiry: number,
) {
  const result: Alert[] = [],
    { m } = current;
  if (!m.valid.length) return result;
  for (const key of ['call', 'put'] as const) {
    const k = m[key];
    if (k != null && Math.abs(k / m.spot - 1) <= threshold / 100) result.push(key);
  }
  if (
    !prev ||
    prev.s.data.openMs !== current.s.data.openMs ||
    prev.m.coverage < 0.9 ||
    !prev.m.valid.length ||
    prev.s.asOfMs >= current.s.asOfMs ||
    current.s.asOfMs - prev.s.asOfMs > 6 * minute
  )
    return result;
  const p = prev.m;
  if (p.flips.some((k) => (p.spot - k) * (m.spot - k) <= 0 && p.spot !== m.spot)) result.push('flip');
  if (p.total.net * m.total.net < 0) result.push('regime');
  const moved = (a?: number, b?: number) =>
    a != null && b != null && a !== b && Math.abs(a - b) / Math.abs(a) >= threshold / 100;
  if (moved(p.call, m.call) || moved(p.put, m.put)) result.push('walls');
  if (moved(p.byStrike.get(strike)?.net, m.byStrike.get(strike)?.net)) result.push('strike');
  const move = atm(p.legs, p.spot, expiry).move;
  if (move != null && Math.abs(m.spot - p.spot) > move) result.push('move');
  if (moved(p.nodes[0]?.strike, m.nodes[0]?.strike)) result.push('node');
  return result;
}
export function mapFuture(level: number, index: number, spot: number, future: number) {
  if (!(spot > 0 && index > 0 && future > 0)) return undefined;
  return Math.round(((level * index) / spot + future - index) * 4) / 4;
}
