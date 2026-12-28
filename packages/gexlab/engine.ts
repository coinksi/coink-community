import { day, minute, expirations, type Option, type Snapshot } from './model';
const year = 365 * day;
const density = (x: number) => Math.exp(-0.5 * x * x) / Math.sqrt(2 * Math.PI);
// Standard normal CDF, absolute error below 8e-8.
function normal(x: number) {
  const t = 1 / (1 + 0.2316419 * Math.abs(x));
  const tail =
    density(x) *
    t *
    (0.31938153 + t * (-0.356563782 + t * (1.781477937 + t * (-1.821255978 + 1.330274429 * t))));
  return x < 0 ? tail : 1 - tail;
}
export function greeks(s: number, k: number, t: number, iv: number, side: Option['side']) {
  const width = iv * Math.sqrt(t),
    d1 = Math.log(s / k) / width + width / 2,
    d2 = d1 - width;
  const delta = side === 'C' ? normal(d1) : -normal(-d1);
  const price = s * delta - k * (side === 'C' ? normal(d2) : -normal(-d2));
  return {
    price,
    gamma: density(d1) / (s * width),
    delta,
    charm: (density(d1) * d2) / (2 * t * 8760),
    vanna: (-density(d1) * d2) / iv / 100,
  };
}
export function solve(s: number, k: number, t: number, mid: number, side: Option['side']) {
  if (t <= 0 || mid <= Math.max(0, side === 'C' ? s - k : k - s)) return null;
  let low = 0.001,
    high = 5;
  const price = (v: number) => greeks(s, k, t, v, side).price;
  if (mid < price(low) || mid > price(high)) return null;
  for (let i = 0; i < 44; i++) {
    const v = (low + high) / 2;
    if (price(v) < mid) low = v;
    else high = v;
  }
  return (low + high) / 2;
}
export const base = { move: 0, vol: 0, minutes: 0, calls: 100, puts: 100, exclude: 0 };
export type Scenario = typeof base;
function mid(c: Option) {
  if (c.bid == null || c.ask == null || c.bid <= 0 || c.ask < c.bid) return null;
  const value = (c.ask + c.bid) / 2;
  return (c.ask - c.bid) / value <= 0.25 ? value : null;
}
export function prepare(s: Snapshot) {
  const d = s.data;
  return d.contracts
    .filter((c) => c.expiry > d.spotMs)
    .map((c) => {
      const sync = c.quoteMs != null && Math.abs(c.quoteMs - d.spotMs) <= 3 * minute && c.quoteMs < c.expiry;
      const quote = sync ? mid(c) : null;
      const iv =
        c.iv ??
        (quote === null
          ? null
          : solve(
              c.forward ?? d.spot,
              c.strike,
              (c.expiry - d.spotMs) / year,
              (quote * (c.forward ?? d.spot)) / d.spot,
              c.side,
            ));
      const reason = !sync ? 'time' : iv == null || iv < 0.001 || iv > 5 ? 'iv' : c.oi == null ? 'oi' : null;
      return { ...c, usedIV: iv, quote, reason, ratio: (c.forward ?? d.spot) / d.spot };
    });
}
export type Leg = ReturnType<typeof prepare>[number];
function priceLeg(c: Leg, spot: number, time: number, scenario: Scenario, volume: boolean) {
  const iv = (c.usedIV ?? 0) + scenario.vol / 100;
  if (c.reason || iv < 0.001 || iv > 5 || (volume && c.volume == null)) return null;
  const size =
    (((c.oi ?? 0) + (volume ? (c.volume ?? 0) : 0)) *
      c.multiplier *
      (c.side === 'C' ? scenario.calls : scenario.puts)) /
    100;
  const sign = c.side === 'C' ? 1 : -1;
  const t = (c.expiry - time) / year,
    forward = spot * c.ratio;
  const { delta, gamma: forwardGamma, charm, vanna } = greeks(forward, c.strike, t, iv, c.side);
  const gamma = forwardGamma * c.ratio;
  // A fixed F/S models proportional shocks. Convert forward gamma to spot gamma under fixed carry.
  return {
    leg: c,
    iv,
    gamma,
    size,
    dex: delta * size * spot,
    gex: sign * gamma * size * spot ** 2 * 0.01,
    charm: sign * charm * size * spot,
    vanna: sign * vanna * size * spot,
    width: iv * Math.sqrt(t),
    logK: Math.log(c.strike / c.ratio),
    weight: sign * size * 0.01,
  };
}
export type Priced = NonNullable<ReturnType<typeof priceLeg>>;
export function sweep(legs: Priced[], center: number) {
  const netAt = (s: number) => {
    const log = Math.log(s);
    let total = 0;
    for (const c of legs) total += (density((log - c.logK) / c.width + c.width / 2) * c.weight) / c.width;
    return total * s;
  };
  const grid = new Set(Array.from({ length: 201 }, (_, i) => center * (1 + (i - 100) / 1000)));
  // Additional samples around narrow 0DTE peaks can expose two crossings in a single grid cell.
  for (const c of legs)
    if (c.width < 0.003) {
      for (const n of [-2, -1, 0, 1, 2]) {
        const x = Math.exp(c.logK + n * c.width);
        if (x >= center * 0.9 && x <= center * 1.1) grid.add(x);
      }
    }
  const curve = [...grid].sort((a, b) => a - b).map((x) => ({ x, y: netAt(x) }));
  return { curve, flips: crossings(curve, netAt) };
}
export function crossings(points: { x: number; y: number }[], value?: (x: number) => number) {
  const roots: number[] = [];
  let prev = -1;
  for (const [i, p] of points.entries()) {
    if (p.y === 0) continue;
    const a = points[prev];
    if (a && Math.sign(a.y) !== Math.sign(p.y)) {
      let lo = a.x,
        hi = p.x;
      if (i - prev > 1) roots.push((points[prev + 1].x + points[i - 1].x) / 2);
      else if (!value) roots.push(lo + ((hi - lo) * a.y) / (a.y - p.y));
      else {
        for (let j = 0; j < 32; j++) {
          const m = (lo + hi) / 2,
            y = value(m);
          if (y === 0) {
            lo = hi = m;
            break;
          }
          if (Math.sign(y) === Math.sign(a.y)) lo = m;
          else hi = m;
        }
        roots.push((lo + hi) / 2);
      }
    }
    prev = i;
  }
  return roots;
}
export type Row = {
  strike: number;
  call: number;
  put: number;
  net: number;
  charm: number;
  dex: number;
  vanna: number;
  oi: number;
  volume: number;
  n: number;
};
function empty(strike: number): Row {
  return { strike, call: 0, put: 0, net: 0, charm: 0, dex: 0, vanna: 0, oi: 0, volume: 0, n: 0 };
}
function add(r: Row, c: Priced) {
  if (c.leg.side === 'C') r.call += c.gex;
  else r.put += c.gex;
  r.net = r.call + r.put;
  r.charm += c.charm;
  r.dex += c.dex;
  r.vanna += c.vanna;
  r.oi += c.leg.oi ?? 0;
  r.volume += c.leg.volume ?? 0;
  r.n++;
}
function wall(rows: Row[], side: 'call' | 'put', spot: number) {
  return rows
    .filter((r) => r[side] !== 0)
    .sort(
      (a, b) =>
        Math.abs(b[side]) - Math.abs(a[side]) ||
        Math.abs(a.strike - spot) - Math.abs(b.strike - spot) ||
        a.strike - b.strike,
    )[0]?.strike;
}
export function atm(legs: Leg[], spot: number, expiry: number) {
  const pairs = new Map<number, Partial<Record<Option['side'], Leg>>>();
  for (const leg of legs)
    if (leg.expiry === expiry) {
      const pair = pairs.get(leg.strike) ?? {};
      pair[leg.side] = leg;
      pairs.set(leg.strike, pair);
    }
  const keys = [...pairs.keys()].sort((a, b) => a - b);
  const lo = keys.filter((k) => k <= spot).at(-1),
    hi = keys.find((k) => k >= spot);
  const read = (k: number, metric: 'quote' | 'usedIV') => {
    const p = pairs.get(k)!,
      a = p.C?.[metric],
      b = p.P?.[metric];
    if (a == null || b == null) return null;
    if (metric === 'quote') return a + b;
    if ([p.C, p.P].some((c) => c?.reason === 'time' || c?.reason === 'iv')) return null;
    return (a + b) / 2;
  };
  function interpolate(metric: 'quote' | 'usedIV') {
    if (!lo || !hi) return null;
    const a = read(lo, metric),
      b = read(hi, metric);
    if (a == null || b == null) return null;
    return lo === hi ? a : a + ((b - a) * (spot - lo)) / (hi - lo);
  }
  return { iv: interpolate('usedIV'), move: interpolate('quote'), lo, hi };
}
export function analyze(
  s: Snapshot,
  dates = expirations(s),
  scenario = base,
  volume = false,
  book = prepare(s),
) {
  const spot = s.data.spot * (1 + scenario.move / 100),
    time = s.data.spotMs + minute * scenario.minutes;
  const selected = new Set(dates);
  const legs = book.filter((c) => selected.has(c.expiry) && c.expiry > time && c.expiry !== scenario.exclude);
  const total = empty(0),
    byStrike = new Map<number, Row>(),
    valid: Priced[] = [];
  for (const leg of legs) {
    const c = priceLeg(leg, spot, time, scenario, volume);
    if (!c) continue;
    valid.push(c);
    const row = byStrike.get(leg.strike) ?? empty(leg.strike);
    add(row, c);
    add(total, c);
    byStrike.set(leg.strike, row);
  }
  const rows = [...byStrike.values()].sort((a, b) => a.strike - b.strike);
  const wallRows = rows.filter((r) => Math.abs(r.strike / spot - 1) <= 0.1 + 1e-12);
  const { curve, flips } = sweep(valid, spot);
  const flip = [...flips].sort((a, b) => Math.abs(a - spot) - Math.abs(b - spot))[0] as number | undefined;
  const gross = total.call - total.put;
  const nodes = [...rows].sort((a, b) => b.call - b.put - (a.call - a.put)).slice(0, 3);
  const concentration = gross ? nodes.reduce((sum, r) => sum + r.call - r.put, 0) / gross : null;
  const regime = !gross || Math.abs(total.net) < 0.02 * gross ? 0 : Math.sign(total.net);
  return {
    spot,
    time,
    legs,
    valid,
    total,
    rows,
    byStrike,
    curve,
    flips,
    flip,
    nodes,
    concentration,
    gross,
    regime,
    call: wall(wallRows, 'call', spot),
    put: wall(wallRows, 'put', spot),
    coverage: legs.length ? valid.length / legs.length : 0,
  };
}
export type Analysis = ReturnType<typeof analyze>;
