import React, { useEffect, useMemo, useRef, useState } from 'react';

import { type Analysis, type Row } from './engine';
import { atOrBefore, capturedBars, groupBars, type Frame } from './history';
import { number, short, clock, easternStamp, minute, type Translate } from './model';
import type { UTCTimestamp } from 'lightweight-charts';
export const colors = {
  call: 'var(--up)',
  put: 'var(--down)',
  flip: 'var(--zero)',
  spot: 'var(--text-primary)',
};
export const names = { call: 'Call Wall', put: 'Put Wall', flip: 'Gamma Flip' };
export const tone = (n: number) => (n > 0 ? 'var(--up)' : n < 0 ? 'var(--down)' : 'var(--text-secondary)');
const grid = 'var(--line)';
export function useWidth() {
  const ref = useRef<HTMLDivElement>(null),
    [width, set] = useState(800);
  useEffect(() => {
    const observer = new ResizeObserver(([entry]) => set(Math.max(280, Math.floor(entry.contentRect.width))));
    observer.observe(ref.current!);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}
export function Zoom({ value, change }: { value: number; change: (v: number) => void }) {
  return (
    <div className="gx-group">
      {[2, 5, 10].map((n) => (
        <button key={n} aria-pressed={value === n} onClick={() => change(n)}>
          ±{n}%
        </button>
      ))}
    </div>
  );
}
export function Curve({
  m,
  t,
  comparison,
  focus,
  onPick,
}: {
  m: Analysis;
  t: Translate;
  comparison?: Analysis;
  focus: number;
  onPick: (k: number) => void;
}) {
  const { ref, width } = useWidth(),
    [hover, set] = useState<number>();
  const left = 66,
    right = width - 14,
    mid = 205;
  const lo = m.spot * 0.9,
    hi = m.spot * 1.1;
  const x = (k: number) => left + ((right - left) * (k - lo)) / (hi - lo);
  const points = (a: Analysis) => a.curve.filter((p) => p.x >= lo && p.x <= hi);
  const max = Math.max(1, ...[m, comparison].flatMap((a) => (a ? points(a).map((p) => Math.abs(p.y)) : [])));
  const y = (v: number) => mid - (155 * v) / max;
  const line = (a: Analysis) =>
    points(a)
      .map((p) => x(p.x) + ',' + y(p.y))
      .join(' ');
  const nearest = (a: Analysis, k: number) =>
    a.curve.reduce((best, p) => (Math.abs(p.x - k) < Math.abs(best.x - k) ? p : best));
  function price(e: React.MouseEvent<SVGSVGElement>) {
    const px = e.clientX - e.currentTarget.getBoundingClientRect().left;
    return nearest(m, lo + ((px - left) * (hi - lo)) / (right - left)).x;
  }
  return (
    <div className="gx-plot" ref={ref}>
      <svg
        width="100%"
        height={401}
        role="img"
        aria-label={t('假设价格曲线', 'Hypothetical prices')}
        onPointerMove={(e) => set(price(e))}
        onPointerLeave={() => set(undefined)}
        onClick={(e) => onPick(price(e))}
      >
        {[-1, -0.5, 0, 0.5, 1].map((v) => (
          <g key={v}>
            <line x1={left} x2={right} y1={y(v * max)} y2={y(v * max)} stroke={v ? grid : 'var(--muted)'} />
            <text x={left - 6} y={y(v * max) + 4} textAnchor="end">
              {short(v * max)}
            </text>
            <text
              x={x(m.spot * (1 + v * 0.1))}
              y={383}
              textAnchor={v === 1 ? 'end' : v === -1 ? 'start' : 'middle'}
            >
              {width < 480 ? v * 10 + '%' : number(m.spot * (1 + v * 0.1))}
            </text>
          </g>
        ))}
        <polyline points={line(m)} stroke="var(--blue)" strokeWidth={2} fill="none" />
        {comparison && (
          <polyline
            points={line(comparison)}
            stroke="var(--zero)"
            strokeWidth={2}
            strokeDasharray="5 3"
            fill="none"
          />
        )}
        {m.flips.map((k) => (
          <circle key={k} cx={x(k)} cy={mid} r={4} fill={colors.flip}>
            <title>Flip {number(k)}</title>
          </circle>
        ))}
        <line x1={x(m.spot)} x2={x(m.spot)} y1={30} y2={360} stroke={colors.spot} strokeDasharray="4 4" />
        <line x1={x(hover ?? focus)} x2={x(hover ?? focus)} y1={30} y2={360} stroke={colors.flip} />
        <text x={left} y={18}>
          {number(hover ?? focus)} · Net {short(nearest(m, hover ?? focus).y)}{' '}
          {comparison &&
            ' · Δ ' + short(nearest(comparison, hover ?? focus).y - nearest(m, hover ?? focus).y)}
        </text>
      </svg>
    </div>
  );
}
export interface Column {
  time: number;
  m: Analysis;
}
export function Board({
  columns,
  range,
  m,
  onPick,
  t,
}: {
  columns: Column[];
  range: number;
  m: Analysis;
  onPick: (k: number, date: number) => void;
  t: Translate;
}) {
  const strikes = m.rows
    .map((r) => r.strike)
    .filter((k) => Math.abs(k / m.spot - 1) <= range / 100)
    .reverse();
  const max = columns.reduce((a, c) => Math.max(a, ...c.m.rows.map((r) => Math.abs(r.net))), 1e-10);
  const [hover, set] = useState('');
  return (
    <>
      <div className="gx-readout">
        {hover || t('点击单元格查看合约 · 全表统一色阶', 'Select a cell to inspect contracts · Shared scale')}
      </div>
      <div className="gx-scroll gx-board">
        <table>
          <thead>
            <tr>
              <th>{t('行权价', 'Strike')}</th>
              {columns.map((c) => (
                <th key={c.time} title={easternStamp(c.time)}>
                  {easternStamp(c.time).slice(5, 16)}
                </th>
              ))}
              <th>Net</th>
            </tr>
          </thead>
          <tbody>
            {strikes.map((k) => (
              <tr key={k}>
                <th>{number(k)}</th>
                {columns.map((c) => {
                  const r = c.m.byStrike.get(k);
                  return (
                    <td key={c.time}>
                      {r ? (
                        <button
                          style={{
                            background:
                              'color-mix(in srgb, ' +
                              tone(r.net) +
                              ' ' +
                              Math.sqrt(Math.abs(r.net) / max) * 68 +
                              '%,transparent)',
                          }}
                          onClick={() => onPick(k, c.time)}
                          onMouseEnter={() =>
                            set(
                              number(k) +
                                ' · ' +
                                easternStamp(c.time).slice(5, 16) +
                                ' · Call ' +
                                short(r.call) +
                                ' / Put ' +
                                short(r.put) +
                                ' · OI ' +
                                short(r.oi),
                            )
                          }
                        >
                          {short(r.net)}
                        </button>
                      ) : (
                        '—'
                      )}
                    </td>
                  );
                })}
                <td>{short(m.byStrike.get(k)?.net)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        {!strikes.length && t('请扩大范围', 'Zoom out to see strikes')}
      </div>
    </>
  );
}
export const layerNames = [
  'call',
  'put',
  'flip',
  'nodes',
  'zones',
  'expected',
  'paths',
  'expiry',
  'profile',
] as const;
export type Layer = (typeof layerNames)[number];
export function PricePane({
  frames,
  t,
  interval,
  layers,
  expiry,
  move,
  heat,
  onTime,
  theme,
}: {
  frames: Frame[];
  t: Translate;
  interval: number;
  layers: Layer[];
  expiry: number;
  move: number | null;
  heat: boolean;
  onTime: (ms: number) => void;
  theme: string;
}) {
  const ref = useRef<HTMLDivElement>(null),
    canvas = useRef<HTMLCanvasElement>(null);
  const [info, set] = useState(''),
    [failed, error] = useState(false);
  const { s, m } = frames.at(-1)!;
  const bars = useMemo(() => groupBars(s.data.bars, interval), [s, interval]);
  const has = (l: Layer) => layers.includes(l);
  useEffect(() => {
    if (!bars.length) return;
    let active = true,
      dispose = () => {};
    set('');
    import('lightweight-charts')
      .then((lib) => {
        if (!active) return;
        const el = ref.current!,
          overlay = canvas.current!,
          ctx = overlay.getContext('2d')!;
        const style = getComputedStyle(el),
          color = (name: string) => style.getPropertyValue('--' + name).trim();
        const up = color('up'),
          down = color('down'),
          zero = color('zero'),
          spot = color('text-primary');
        const ts = (ms: number) => Math.floor(ms / 1000) as UTCTimestamp;
        const chart = lib.createChart(el, {
          autoSize: true,
          layout: { background: { color: 'transparent' }, textColor: color('text-secondary') },
          grid: { vertLines: { color: color('border') }, horzLines: { color: color('border') } },
          localization: {
            timeFormatter: (time: unknown) =>
              typeof time === 'number' ? easternStamp(time * 1000) : String(time),
          },
          timeScale: {
            tickMarkFormatter: (time: unknown) => (typeof time === 'number' ? clock(time * 1000) : null),
            timeVisible: true,
            secondsVisible: false,
            rightOffset: has('profile') ? 12 : 1,
          },
          crosshair: { mode: lib.CrosshairMode.Normal },
        });
        const series = chart.addSeries(lib.CandlestickSeries, {
          upColor: up,
          downColor: down,
          borderVisible: false,
          wickUpColor: up,
          wickDownColor: down,
          priceLineVisible: false,
        });
        series.setData(bars.map((b) => ({ ...b, time: ts(b.time) })));
        if (bars.some((b) => b.volume != null)) {
          const volume = chart.addSeries(lib.HistogramSeries, {
            priceScaleId: 'volume',
            priceLineVisible: false,
            lastValueVisible: false,
          });
          volume.priceScale().applyOptions({ scaleMargins: { top: 0.88, bottom: 0 } });
          volume.setData(
            bars.flatMap((b) =>
              b.volume == null
                ? []
                : [{ time: ts(b.time), value: b.volume, color: (b.close >= b.open ? up : down) + '66' }],
            ),
          );
        }
        const coords = { call: up, put: down, flip: zero };
        function level(value: number | undefined, label: string, color: string) {
          if (value != null)
            series.createPriceLine({
              price: value,
              color,
              lineWidth: 1,
              lineStyle: lib.LineStyle.Dashed,
              title: label,
              axisLabelVisible: false,
            });
        }
        level(m.spot, t('现价', 'Spot'), spot);
        if (has('call')) level(m.call, 'C', up);
        if (has('put')) level(m.put, 'P', down);
        if (has('flip')) m.flips.forEach((k) => level(k, 'Flip', zero));
        if (has('expected') && move) {
          level(m.spot + move, 'EM+', zero);
          level(m.spot - move, 'EM−', zero);
        }
        const tsMap = new Map(bars.map((b) => [ts(b.time), b]));
        const history = capturedBars(frames, bars, interval);
        const max = Math.max(1, ...m.rows.map((r) => Math.abs(r.net)));
        const peak = frames.reduce((v, f) => Math.max(v, ...f.m.rows.map((r) => Math.abs(r.net))), 1);
        function paint() {
          const w = chart.timeScale().width(),
            h = chart.paneSize().height,
            dpr = devicePixelRatio;
          overlay.width = w * dpr;
          overlay.height = h * dpr;
          overlay.style.width = w + 'px';
          overlay.style.height = h + 'px';
          ctx.scale(dpr, dpr);
          const y = (k: number) => series.priceToCoordinate(k) ?? -1e5;
          const xs = bars.map((b) => chart.timeScale().timeToCoordinate(ts(b.time)) ?? -1e5);
          const dx = Math.abs(xs[1] - xs[0]) || 6;
          function band(rows: Row[], i: number) {
            const k = rows[i].strike;
            const gap = Math.min(
              Math.abs(y(k) - y(rows[i + 1]?.strike ?? k * 1.01)),
              Math.abs(y(k) - y(rows[i - 1]?.strike ?? k * 0.99)),
            );
            return Math.min(34, Math.max(2, gap * 0.9));
          }
          if (heat) {
            history.forEach((f, i) => {
              if (!f || xs[i] < -dx || xs[i] > w + dx) return;
              f.m.rows.forEach((r, j) => {
                const pos = y(r.strike);
                if (pos < 0 || pos > h) return;
                const height = band(f.m.rows, j);
                ctx.globalAlpha = 0.62 * Math.sqrt(Math.abs(r.net) / peak);
                ctx.fillStyle = r.net > 0 ? up : down;
                ctx.fillRect(xs[i] - dx / 2, pos - height / 2, dx, height);
              });
            });
          }
          m.rows.forEach((r, i) => {
            const pos = y(r.strike),
              height = band(m.rows, i);
            if (pos < 0 || pos > h) return;
            ctx.fillStyle = r.net > 0 ? up : down;
            if (!heat && has('zones')) {
              ctx.globalAlpha = 0.17 * Math.sqrt(Math.abs(r.net) / max);
              ctx.fillRect(0, pos - height / 2, w, height);
            }
            if (has('profile')) {
              ctx.globalAlpha = 0.7;
              ctx.fillRect(w, pos - height / 2, (-w * 0.22 * r.net) / max, height);
            }
            if (has('nodes') && m.nodes.includes(r)) {
              ctx.globalAlpha = 0.9;
              ctx.fillStyle = spot;
              ctx.fillText(number(r.strike), w - 55, pos - 3);
            }
          });
          ctx.globalAlpha = 0.95;
          ctx.lineWidth = 1.5;
          if (has('paths'))
            for (const key of ['call', 'put', 'flip'] as const) {
              if (!has(key)) continue;
              ctx.beginPath();
              ctx.strokeStyle = coords[key];
              history.forEach((f, i) => {
                const k = f?.m[key];
                if (k == null) return;
                if (history[i - 1]?.m[key] == null || bars[i].time - bars[i - 1].time > interval * minute * 2)
                  ctx.moveTo(xs[i], y(k));
                else ctx.lineTo(xs[i], y(k));
              });
              ctx.stroke();
            }
          if (has('expiry') && expiry) {
            const x = xs.at(-1)! + ((expiry - bars.at(-1)!.time) / (interval * minute)) * dx;
            ctx.fillStyle = zero;
            ctx.fillRect(x, 0, 1, h);
            ctx.fillText('EXP', x + 3, 18);
          }
        }
        let handle = 0;
        const redraw = () => {
          cancelAnimationFrame(handle);
          handle = requestAnimationFrame(paint);
        };
        chart.timeScale().subscribeVisibleLogicalRangeChange(redraw);
        chart.timeScale().subscribeSizeChange(redraw);
        el.addEventListener('pointermove', redraw);
        el.addEventListener('wheel', redraw);
        chart.subscribeCrosshairMove((e) => {
          const b = tsMap.get(e.time as UTCTimestamp);
          if (!b) {
            set('');
            return;
          }
          const f = atOrBefore(frames, b.time);
          set(
            clock(b.time) +
              ' ET' +
              ' · O ' +
              number(b.open) +
              ' H ' +
              number(b.high) +
              ' L ' +
              number(b.low) +
              ' C ' +
              number(b.close) +
              ' V ' +
              short(b.volume) +
              (f
                ? ' · GEX ' +
                  short(f.m.total.net) +
                  ' @ ' +
                  clock(f.s.asOfMs) +
                  ' · C/P ' +
                  number(f.m.call) +
                  ' / ' +
                  number(f.m.put) +
                  ' · Flip ' +
                  number(f.m.flip)
                : ' · ' + t('无同期快照', 'No matching snapshot')),
          );
        });
        chart.subscribeClick((e) => {
          const b = tsMap.get(e.time as UTCTimestamp);
          if (b) {
            const f = atOrBefore(frames, b.time);
            if (f) onTime(f.s.asOfMs);
          }
        });
        chart.timeScale().setVisibleLogicalRange({
          from: Math.max(0, bars.length - 76),
          to: bars.length + (has('profile') ? 16 : 1),
        });
        redraw();
        dispose = () => {
          el.removeEventListener('pointermove', redraw);
          el.removeEventListener('wheel', redraw);
          chart.remove();
          cancelAnimationFrame(handle);
        };
      })
      .catch(() => {
        if (active) error(true);
      });
    return () => {
      active = false;
      dispose();
    };
  }, [bars, frames, theme, layers, move, expiry, heat, interval, t, onTime]);
  if (failed || !bars.length) return <p>{t('缺少可用 K 线', 'Candles unavailable')}</p>;
  return (
    <>
      <div className="gx-readout">
        {info ||
          [
            s.data.priceType === 'samples'
              ? t('指数分钟采样合成 OHLC · 无成交量', 'OHLC from minute index samples · No volume')
              : 'OHLCV',
            heat
              ? t('仅有采集快照的时段着色', 'Color only where captured')
              : t('点击 K 线回放同期快照', 'Pick candle to replay snapshot'),
            expiry ? 'EXP ' + easternStamp(expiry).slice(5, 16) : '',
          ].join(' · ')}
      </div>
      <div style={{ position: 'relative' }}>
        <div ref={ref} style={{ height: 370 }} />
        <canvas
          ref={canvas}
          style={{ position: 'absolute', left: 0, top: 0, zIndex: 3, pointerEvents: 'none' }}
        />
      </div>
    </>
  );
}
