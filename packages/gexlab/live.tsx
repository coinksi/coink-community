import React, { useState } from 'react';
import { Search } from 'lucide-react';
import { markets } from './demo';
import { isUsTicker, number, short, pct, type Translate, type Snapshot } from './model';
import type { Analysis, Row } from './engine';
import { colors, names, tone, useWidth } from './charts';

export function TickerBar({
  symbol,
  change,
  t,
}: {
  symbol: string;
  change?: (symbol: string) => void;
  t: Translate;
}) {
  const [query, write] = useState('');
  const ticker = query.trim().toUpperCase();
  if (!change) return <b>{symbol}</b>;
  const pins = ['SPY', 'QQQ', 'SPX', 'NDX'];
  if (!pins.includes(symbol)) pins.push(symbol);
  return (
    <div className="gx-tickers">
      {pins.map((v) => (
        <button key={v} aria-pressed={v === symbol} onClick={() => change(v)}>
          {v}
        </button>
      ))}
      <form
        onSubmit={(event) => {
          event.preventDefault();
          if (isUsTicker(ticker)) change(ticker);
        }}
      >
        <Search />
        <input
          type="search"
          aria-label={t('美股代码', 'US ticker')}
          placeholder={t('搜索美股代码', 'Optionable ticker')}
          value={query}
          list="gx-stocks"
          maxLength={8}
          onChange={(e) => write(e.target.value)}
          onInput={(e) => e.currentTarget.setCustomValidity('')}
          onInvalid={(e) => e.currentTarget.setCustomValidity(t('请输入美股代码', 'Enter a US ticker'))}
          pattern="[A-Za-z][A-Za-z0-9]{0,5}([.\-][A-Za-z])?"
        />
        <datalist id="gx-stocks">
          {markets.map((v) => (
            <option key={v} value={v} />
          ))}
        </datalist>
      </form>
      {ticker && !isUsTicker(ticker) && <span role="alert">{t('仅限美股', 'US options only')}</span>}
    </div>
  );
}
export function Lead({ s, m, t }: { s: Snapshot; m: Analysis; t: Translate }) {
  const side = (k: number) =>
    m.spot === k ? t('位于', 'at') : m.spot > k ? t('高于', 'above') : t('低于', 'below');
  const wall =
    m.call != null && m.spot >= m.call
      ? m.call
      : m.put != null && m.spot <= m.put
        ? m.put
        : (m.call ?? m.put);
  const name = wall === m.call ? 'Call Wall' : 'Put Wall';
  return (
    <div className="gx-lead">
      <h2>
        {s.data.symbol} <b>{number(m.spot)}</b>{' '}
        {m.coverage < 0.9 ? (
          t('数据覆盖不足，暂停结构解读。', 'Insufficient coverage for interpretation.')
        ) : (
          <>
            {m.flip != null ? (
              <>
                {side(m.flip)} Gamma Flip ({number(m.flip)})
              </>
            ) : (
              t('±10% 内无 Gamma 变号', 'No flip within ±10%')
            )}
            {wall != null && (
              <>
                {t('，', ' and ')}
                {side(wall)} {name} ({number(wall)})
              </>
            )}
            {t('。有效合约占比 ', '. Valid contracts ')}
            {pct(m.coverage)}
            {t('。', '.')}
          </>
        )}
      </h2>
      <small>
        {t('美股期权', 'US OPTIONS')} · BSM
        <br />
        {m.valid.length} / {m.legs.length} {t('份合约', 'contracts')}
      </small>
    </div>
  );
}
export type Display = 'net' | 'sides' | 'gross' | 'charm';
function exposure(r: Row, mode: Display) {
  if (mode === 'charm') return r.charm;
  if (mode === 'gross') return r.call - r.put;
  return r.net;
}
function formatStrike(k: number) {
  return number(k, Number.isInteger(k) ? 0 : 2);
}
export function StrikeMap({
  m,
  range,
  mode,
  t,
  focus,
  onPick,
  anchor,
  comparison,
}: {
  m: Analysis;
  range: number;
  mode: Display;
  t: Translate;
  focus: number;
  onPick: (k: number) => void;
  anchor?: Analysis;
  comparison?: Analysis;
}) {
  const { ref, width } = useWidth();
  const [hover, set] = useState<{ x: number; y: number; k: number } | null>(null);
  const compact = width < 560;
  const left = compact ? 47 : 66,
    right = width - (compact ? 87 : 147),
    mid = (left + right) / 2;
  const top = 34,
    bottom = compact ? 435 : 535;
  const low = m.spot * (1 - range / 100),
    high = m.spot * (1 + range / 100);
  const strikes = [...new Set([...m.rows, ...(comparison?.rows ?? [])].map((r) => r.strike))]
    .filter((k) => k >= low && k <= high)
    .sort((a, b) => b - a);
  const y = (k: number) => top + ((high - k) / (high - low)) * (bottom - top);
  const max =
    strikes.reduce((v, k) => {
      const r = m.byStrike.get(k),
        p = comparison?.byStrike.get(k);
      const current = r ? (mode === 'sides' ? Math.max(r.call, -r.put) : Math.abs(exposure(r, mode))) : 0;
      return Math.max(v, current, p ? Math.abs(exposure(p, mode)) : 0);
    }, 0) || 1;
  const length = (v: number) => (v / max) * (right - mid - 4);
  const nearest = (px: number) =>
    strikes.reduce((a, k) => (Math.abs(y(k) - px) < Math.abs(y(a) - px) ? k : a), strikes[0]);
  const labels = [
    { key: 'spot', value: m.spot, name: t('现价', 'SPOT'), color: colors.spot },
    ...(['call', 'put'] as const).map((key) => ({
      key,
      value: m[key],
      name: names[key].toUpperCase(),
      color: colors[key],
    })),
    ...m.flips.map((k, i) => ({ key: 'flip' + i, value: k, name: 'FLIP', color: colors.flip })),
  ]
    .filter((l) => l.value != null && l.value >= low && l.value <= high)
    .slice(0, Math.floor((bottom - top) / 21))
    .sort((a, b) => b.value! - a.value!);
  // Reflow tags only. Lines always pass through their model prices.
  let next = top;
  const positions = labels.map((l, i) => {
    const pos = Math.min(Math.max(next, y(l.value!)), bottom - 21 * (labels.length - i - 1));
    next = pos + 21;
    return pos;
  });
  const selected = hover?.k ?? focus;
  const row = m.byStrike.get(selected),
    other = comparison?.byStrike.get(selected);
  const step = Math.max(1, Math.ceil((strikes.length * (compact ? 16 : 14)) / (bottom - top)));
  function locate(e: React.MouseEvent<SVGSVGElement>) {
    const box = e.currentTarget.getBoundingClientRect(),
      x = e.clientX - box.left,
      py = e.clientY - box.top;
    return py >= top - 6 && py <= bottom + 6 && strikes.length ? { x, y: py, k: nearest(py) } : null;
  }
  const caption = mode === 'sides' ? ['PUTS −', '+ CALLS'] : mode === 'gross' ? ['', 'GROSS Γ'] : ['−', '+'];
  return (
    <div ref={ref} className="gx-plot gx-live">
      <svg
        width="100%"
        height={bottom + 40}
        role="img"
        aria-label={t('行权价双向分布', 'Exposure by strike')}
        onPointerMove={(e) => set(locate(e))}
        onPointerLeave={() => set(null)}
        onClick={(e) => {
          const point = locate(e);
          if (point) onPick(point.k);
        }}
      >
        <text x={left - 7} y={15} textAnchor="end">
          {t('行权价', 'STRIKE')}
        </text>
        <text x={left + 6} y={15}>
          {caption[0]}
        </text>
        <text x={right - 5} y={15} textAnchor="end">
          {caption[1]}
        </text>
        <line x1={mid} x2={mid} y1={top - 7} y2={bottom + 6} stroke="var(--muted)" opacity={0.5} />
        {strikes.map((k, i) => {
          const r = m.byStrike.get(k),
            past = comparison?.byStrike.get(k),
            py = y(k);
          const h = Math.max(
            1,
            Math.min(
              18,
              Math.abs(py - y(strikes[i - 1] ?? high + 1)) * 0.78,
              Math.abs(py - y(strikes[i + 1] ?? low - 1)) * 0.78,
            ),
          );
          const bars = !r ? [] : mode === 'sides' ? [r.put, r.call] : [exposure(r, mode)];
          return (
            <g key={k} transform={'translate(0 ' + py + ')'}>
              <line
                x1={left}
                x2={right}
                stroke={k === selected ? 'var(--text-primary)' : 'var(--line)'}
                opacity={k === selected ? 0.22 : 0.38}
                strokeWidth={k === selected ? h : 1}
              />
              {i % step === 0 && (
                <text x={left - 8} y={4} textAnchor="end">
                  {formatStrike(k)}
                </text>
              )}
              {bars.map((v, j) => {
                const size = length(v),
                  wall = k === (v > 0 ? m.call : m.put);
                return (
                  <rect
                    key={j}
                    x={mid + Math.min(size, 0)}
                    y={-h / 2}
                    height={h}
                    width={Math.abs(size)}
                    fill={tone(v)}
                    opacity={wall || selected === k ? 1 : 0.7}
                    rx={1.4}
                  />
                );
              })}
              {past && (
                <circle
                  cx={mid + length(exposure(past, mode))}
                  r={3.3}
                  fill="var(--zero)"
                  stroke="var(--bg-panel)"
                />
              )}
            </g>
          );
        })}
        {anchor &&
          (['call', 'put', 'flip'] as const).map((key) => {
            const k = anchor[key];
            return k && k >= low && k <= high ? (
              <line
                key={key}
                x1={left}
                x2={right}
                y1={y(k)}
                y2={y(k)}
                stroke={colors[key]}
                strokeDasharray="2 4"
              >
                <title>
                  10:00 ET · {names[key]} {number(k)}
                </title>
              </line>
            ) : null;
          })}
        {labels.map(({ key, value, name, color }, i) => {
          const py = y(value!),
            ty = positions[i],
            w = width - right - 11;
          return (
            <g key={key}>
              <path
                d={'M' + left + ' ' + py + 'H' + (right - 9) + 'L' + (right + 4) + ' ' + ty}
                stroke={color}
                strokeDasharray={key === 'spot' ? '5 4' : ''}
                opacity={key === 'spot' ? 1 : 0.64}
                fill="none"
              />
              <rect x={right + 4} width={w} y={ty - 9} height={18} rx={2} fill={color} />
              <text x={right + 8} y={ty + 3.5} className="gx-tag">
                {compact ? name.split(' ')[0] : name}
              </text>
              <text x={width - 11} y={ty + 3.5} textAnchor="end" className="gx-tag">
                {formatStrike(value!)}
              </text>
            </g>
          );
        })}
        <line x1={left} x2={right} y1={bottom + 10} y2={bottom + 10} stroke="var(--line)" />
        {(compact ? [-1, 0, 1] : [-1, -0.5, 0, 0.5, 1]).map((x) => (
          <text
            key={x}
            x={mid + length(x * max)}
            y={bottom + 28}
            textAnchor={x === 1 ? 'end' : x === -1 ? 'start' : 'middle'}
          >
            {x === 0 ? '0' : (x > 0 ? '+$' : '−$') + short(Math.abs(x * max))}
          </text>
        ))}
      </svg>
      {hover && (
        <div
          className="gx-tip"
          style={{
            left: hover.x > width / 2 ? Math.max(0, hover.x - 162) : hover.x + 10,
            top: Math.min(hover.y, bottom - 116),
          }}
        >
          <strong>{number(selected)}</strong>
          <div>Call {short(row?.call)}</div>
          <div>Put {short(row?.put)}</div>
          <div>Net {short(row?.net)}</div>
          <div>OI {short(row?.oi)}</div>
          <div>Charm {short(row?.charm)}</div>
          {other && row && <div>Δ {short(exposure(row, mode) - exposure(other, mode))}</div>}
        </div>
      )}
      {!strikes.length && (
        <div className="gx-empty">{t('范围内无行权价，请扩大范围', 'No strikes in range. Zoom out.')}</div>
      )}
    </div>
  );
}
