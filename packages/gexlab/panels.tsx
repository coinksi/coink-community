import React, { useState } from 'react';
import { ArrowUpRight, Layers3, Activity, ChevronsUpDown, SquareArrowOutUpRight } from 'lucide-react';
import { colors, names, tone, type Column } from './charts';
import { atm, base, type Analysis, type Scenario } from './engine';
import { events, levels, mapFuture, type Frame, type Level } from './history';
import {
  et,
  stamp,
  easternStamp,
  number,
  short,
  distance,
  pct,
  minute,
  type Snapshot,
  type Translate,
} from './model';
interface Props {
  m: Analysis;
  t: Translate;
  s: Snapshot;
}
export function Spark({ values, color }: { values: number[]; color: string }) {
  const low = Math.min(...values),
    high = Math.max(...values),
    span = high - low;
  if (!span || values.length < 3) return null;
  const pts = values
    .map((v, i) => (i * 100) / (values.length - 1) + ',' + (29 - ((v - low) * 26) / span))
    .join(' ');
  return (
    <svg viewBox="0 0 100 34" preserveAspectRatio="none" className="gx-spark" aria-hidden>
      <polygon points={'0,34 ' + pts + ' 100,34'} fill={color} opacity=".08" />
      <polyline points={pts} stroke={color} fill="none" strokeWidth="1.6" vectorEffect="non-scaling-stroke" />
    </svg>
  );
}
export function Structure({
  s,
  m,
  t,
  pick,
  expiry,
  dates,
  change,
  simulate,
  capture,
}: {
  capture?: Analysis;
  pick: (k: number) => void;
  expiry: number;
  dates: number[];
  change: (x: number) => void;
  simulate: () => void;
} & Props) {
  const { move, lo, hi } = atm(m.legs, m.spot, expiry);
  const min = Math.min(m.put ?? 0, m.call ?? 0),
    max = Math.max(m.put ?? 0, m.call ?? 0);
  const inside = m.spot >= min && m.spot <= max;
  const [future, setFuture] = useState(''),
    [index, setIndex] = useState('');
  const isETF = ['SPY', 'QQQ'].includes(s.data.symbol),
    canMap = isETF || ['SPX', 'NDX'].includes(s.data.symbol);
  const futures = ['SPX', 'SPY'].includes(s.data.symbol) ? 'ES / MES' : 'NQ / MNQ';
  return (
    <aside className="gx-panel gx-side">
      <div className="gx-between">
        <h3>{t('当前关键价位', 'LEVELS NOW')}</h3>
        <small>
          {capture
            ? '10:00 ET · ' +
              number(capture.call, Number.isInteger(capture.call) ? 0 : 2) +
              ' / ' +
              number(capture.put, Number.isInteger(capture.put) ? 0 : 2)
            : '—'}
        </small>
      </div>
      <div className="gx-levels">
        <div>
          <small>{t('现价', 'SPOT')}</small>
          <b>{number(m.spot)}</b>
          <small>{et(s.data.spotMs)} ET</small>
        </div>
        {levels.map((key) => {
          const k = m[key];
          return (
            <button className="gx-level" key={key} disabled={!k} onClick={() => k && pick(k)}>
              <small>
                <i style={{ background: colors[key] }} /> {names[key]}
              </small>
              <b style={{ color: colors[key] }}>{number(k)}</b>
              <small>
                {k != null
                  ? (k >= m.spot ? '+' : '−') + number(Math.abs(k - m.spot)) + ' · ' + distance(k, m.spot)
                  : '—'}
              </small>
            </button>
          );
        })}
        <div>
          <small>{t('Gamma 环境', 'GAMMA REGIME')}</small>
          <b style={{ color: tone(m.regime) }}>
            {m.regime > 0
              ? t('正 Gamma', 'Positive')
              : m.regime < 0
                ? t('负 Gamma', 'Negative')
                : t('中性', 'Neutral')}
          </b>
          <small>
            {t('前三集中度', 'Top 3')} {pct(m.concentration)}
          </small>
        </div>
        <div>
          <small>NET GEX</small>
          <b>
            {m.total.net > 0 ? '+' : ''}
            {short(m.total.net)}
          </b>
          <small>
            Call {short(m.total.call)}
            <br />
            Put {short(m.total.put)}
          </small>
        </div>
      </div>
      {s.data.adv20 && (
        <div className="gx-size">
          <small>{t('净敞口强度', 'NET GEX SIZE')} · USD / 1%</small>
          <div>
            <strong>{pct(Math.abs(m.total.net) / s.data.adv20)}</strong>{' '}
            {t('占近 20 日平均成交额', 'of average daily dollar volume')}
          </div>
          <div className="gx-gauge">
            <i style={{ left: Math.min(100, (Math.abs(m.total.net) / s.data.adv20) * 1000) + '%' }} />
          </div>
          <div className="gx-between">
            <small>0%</small>
            <small>5%</small>
            <small>10%+</small>
          </div>
        </div>
      )}
      {m.flips.length > 1 && (
        <div className="gx-wrap">
          {m.flips.map((k) => (
            <button key={k} className="gx-small" onClick={() => pick(k)}>
              {number(k)}
            </button>
          ))}
        </div>
      )}
      <div className="gx-explain">
        {m.coverage < 0.9 ? (
          t('有效合约不足 90%，结构解读暂停。', 'Below 90% contract coverage. Interpretation paused.')
        ) : (
          <>
            {m.put &&
              m.call &&
              (inside
                ? t('现价在两墙之间。', 'Spot is between the walls. ')
                : m.spot > max
                  ? t('现价高于两墙。', 'Spot is above both walls. ')
                  : t('现价低于两墙。', 'Spot is below both walls. '))}
            {m.regime > 0
              ? t(
                  '若做市商为净多 Gamma，逆向对冲可能抑制波动。',
                  'If dealers are long gamma, hedging against moves may dampen volatility.',
                )
              : m.regime < 0
                ? t(
                    '若做市商为净空 Gamma，顺向对冲可能放大波动。',
                    'If dealers are short gamma, hedging with moves may amplify volatility.',
                  )
                : t(
                    '两侧敞口接近平衡，方向影响较弱。',
                    'Offsetting exposure suggests weak directional influence.',
                  )}
            {m.flip
              ? t(' 穿越最近零点将切换模型符号。', ' Crossing the closest flip changes the model sign.')
              : t(' ±10% 内未检测到变号。', ' No sign change detected within ±10%.')}
          </>
        )}
      </div>
      <div className="gx-rule" />
      <div className="gx-between">
        <h3>
          <Activity />
          {t('预期波动', 'Expected move')}
        </h3>
        <select aria-label="Expected expiry" value={expiry} onChange={(e) => change(+e.target.value)}>
          {dates.map((d) => (
            <option key={d} value={d}>
              {easternStamp(d).slice(5, 16)} ET
            </option>
          ))}
        </select>
      </div>
      {move != null ? (
        <>
          <div className="gx-between gx-em">
            <b>
              ±{number(move)} <small>({pct(move / m.spot)})</small>
            </b>
            <small>
              ATM {number(lo)} / {number(hi)}
            </small>
          </div>
          <div className="gx-band">
            {levels.map((key) => {
              const k = m[key];
              return k && Math.abs(k - m.spot) <= move ? (
                <i
                  key={key}
                  title={names[key]}
                  style={{ left: 50 + ((k - m.spot) * 50) / move + '%', background: colors[key] }}
                />
              ) : null;
            })}
          </div>
          <div className="gx-between">
            <span>{number(m.spot - move)}</span>
            <span>{number(m.spot + move)}</span>
          </div>
        </>
      ) : (
        <p>{t('缺少同步且价差合格的平值跨式报价。', 'No synchronized ATM straddle within spread limits.')}</p>
      )}
      <button className="gx-link gx-between" onClick={simulate}>
        {t('价格情景模拟', 'Price scenarios')}
        <Spark values={m.curve.map((p) => p.y)} color="var(--blue)" />
        <ArrowUpRight />
      </button>
      {canMap && (
        <details>
          <summary>
            {futures} · {t('手动映射', 'Manual mapping')}
          </summary>
          <p>{t('输入同期报价，按 0.25 点取整。', 'Use concurrent quotes. Rounded to 0.25 tick.')}</p>
          <div className="gx-wrap">
            {isETF && (
              <input
                type="number"
                placeholder={t('指数', 'Index')}
                value={index}
                onChange={(e) => setIndex(e.target.value)}
              />
            )}
            <input
              type="number"
              placeholder={futures}
              value={future}
              onChange={(e) => setFuture(e.target.value)}
            />
          </div>
          {levels.map((key) => (
            <p key={key}>
              {names[key]} · {number(mapFuture(m[key] ?? NaN, isETF ? +index : m.spot, m.spot, +future))}
            </p>
          ))}
        </details>
      )}
    </aside>
  );
}
export function ScenarioControls({
  m,
  t,
  scenario,
  change,
  dates,
  sim,
}: {
  m: Analysis;
  t: Translate;
  scenario: Scenario;
  change: (v: Scenario) => void;
  dates: number[];
  sim: Analysis;
}) {
  const targets = [
    { label: t('上破 Call Wall', 'Above Call Wall'), k: m.call, dir: 1 },
    { label: t('下破 Put Wall', 'Below Put Wall'), k: m.put, dir: -1 },
    { label: t('跨越 Flip', 'Across flip'), k: m.flip, dir: m.flip && m.flip < m.spot ? -1 : 1 },
  ];
  const sliders = [
    ['move', t('价格 %', 'Price %'), -10, 10, 0.1],
    ['vol', t('IV 百分点', 'IV points'), -10, 30, 0.5],
    ['minutes', t('推移分钟', 'Minutes'), 0, 1440, 1],
    ['calls', 'Call OI %', 0, 200, 5],
    ['puts', 'Put OI %', 0, 200, 5],
  ] as const;
  return (
    <div className="gx-scenario">
      <div className="gx-wrap">
        {targets.map(({ label, k, dir }) => {
          if (k == null) return null;
          const move = +((k / m.spot - 1) * 100 + dir * 0.1).toFixed(3);
          if (Math.abs(move) > 10 || Math.sign(move) !== dir) return null;
          return (
            <button key={label} onClick={() => change({ ...base, move })}>
              {label} · {number(move, 2)}%
            </button>
          );
        })}
        {dates[0] - m.time > 30 * minute && dates[0] - m.time <= 1470 * minute && (
          <button onClick={() => change({ ...base, minutes: Math.floor((dates[0] - m.time) / minute) - 30 })}>
            {t('距首个到期 30 分钟', '30 min to first expiry')}
          </button>
        )}
      </div>
      <div className="gx-sliders" style={{ marginTop: 14 }}>
        {sliders.map(([key, label, min, max, step]) => (
          <label key={key}>
            {label}
            <b>{number(scenario[key], key === 'move' ? 3 : step < 1 ? 1 : 0)}</b>
            <input
              aria-label={label}
              type="range"
              value={scenario[key]}
              min={min}
              max={max}
              step={step}
              onChange={(e) => change({ ...scenario, [key]: +e.target.value })}
            />
          </label>
        ))}
      </div>
      <div className="gx-wrap">
        <select value={scenario.exclude} onChange={(e) => change({ ...scenario, exclude: +e.target.value })}>
          <option value={0}>{t('保留所有到期', 'Keep expiries')}</option>
          {dates.map((d) => (
            <option key={d} value={d}>
              {t('剔除', 'Exclude')} {easternStamp(d).slice(0, 16)} ET
            </option>
          ))}
        </select>
        <span>
          {t('模拟价', 'Spot')} {number(sim.spot)}
        </span>
        {sim.valid.length ? (
          <>
            <b style={{ color: tone(sim.total.net) }}>Net {short(sim.total.net)}</b>
            <span>Δ {short(sim.total.net - m.total.net)}</span> C / P {number(sim.call)} / {number(sim.put)} ·
            Flip {sim.flips.map((k) => number(k)).join(' / ') || '—'}
          </>
        ) : (
          t('无有效合约', 'No valid contracts')
        )}
      </div>
      <small>
        {t(
          '点击曲线设定价格。固定行权价、远期比率和未调整项，逐约重算，剔除到期合约。',
          'Click curve to set spot. Fixed strikes, F/S and unchanged inputs. Expired legs drop out.',
        )}
      </small>
    </div>
  );
}
export function Research({
  frames,
  t,
  replay,
}: {
  frames: Frame[];
  t: Translate;
  replay: (x: number) => void;
}) {
  const [level, change] = useState<Level>('flip'),
    [minutes, set] = useState(15);
  const list = events(frames, level, minutes),
    valid = list.filter((e) => e.change != null);
  function avg(sign?: number) {
    const group = valid.filter((e) => sign == null || sign === e.regime);
    return group.length
      ? pct(group.reduce((v, e) => v + (sign == null ? e.change! : Math.abs(e.change!)), 0) / group.length) +
          ' (n=' +
          group.length +
          ')'
      : '—';
  }
  return (
    <div className="gx-research">
      <div className="gx-wrap">
        <select value={level} onChange={(e) => change(e.target.value as Level)}>
          {levels.map((l) => (
            <option key={l} value={l}>
              {names[l]}
            </option>
          ))}
        </select>
        <select value={minutes} onChange={(e) => set(+e.target.value)}>
          {[5, 15, 30, 60].map((v) => (
            <option key={v} value={v}>
              {v} min
            </option>
          ))}
        </select>
        {t('触及 / 有效', 'Touches / Valid')} {list.length} / {valid.length} ·{' '}
        {t('维持突破 / 回撤', 'Held / Reverted')} {valid.filter((e) => e.held).length} /{' '}
        {valid.filter((e) => !e.held).length}
      </div>
      <p>
        {t('平均收益', 'Mean return')} {avg()} · {t('平均绝对收益', 'Mean absolute return')} +Γ {avg(1)} / −Γ{' '}
        {avg(-1)}
      </p>
      <p>
        {t(
          '按上一帧价位判断相邻采样价触及或穿越。间隔上限 6 分钟，期末延迟小于 1 分钟，限同一时段。点击时间回放。',
          'Touch or cross of previous level between samples ≤6 min apart. End sample <1 min late, same session. Pick time to replay.',
        )}
      </p>
      <div className="gx-scroll">
        <table>
          <thead>
            <tr>
              <th>ET</th>
              <th>{names[level]}</th>
              <th>{t('现价', 'Spot')}</th>
              <th>Γ</th>
              <th>Δ {minutes}m</th>
              <th>Δ ATM IV · pp</th>
            </tr>
          </thead>
          <tbody>
            {list.map((e) => (
              <tr key={e.time}>
                <td>
                  <button onClick={() => replay(e.time)}>
                    {easternStamp(e.time).slice(5, 19)} <SquareArrowOutUpRight />
                  </button>
                </td>
                <td>{number(e.k)}</td>
                <td>{number(e.spot)}</td>
                <td>{e.regime}</td>
                <td>{pct(e.change)}</td>
                <td>{number(e.ivChange)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {!list.length && <p>{t('当前窗口暂无触及样本', 'No touches in this window')}</p>}
    </div>
  );
}
export function Tables({
  s,
  m,
  t,
  focus,
  expiry,
  columns,
  select,
  clear,
}: {
  focus: number;
  expiry: number;
  columns: Column[];
  select: (d: number) => void;
  clear: () => void;
} & Props) {
  const rows = m.legs.filter((c) => (!focus || c.strike === focus) && (!expiry || c.expiry === expiry));
  const priced = new Map(m.valid.map((p) => [p.leg.id, p]));
  return (
    <div className="gx-tables">
      <section className="gx-panel">
        <h3>
          <Layers3 />
          {t('到期贡献', 'Expiry contribution')} <small>ET</small>
        </h3>
        <div className="gx-scroll">
          <table>
            <thead>
              <tr>
                <th>{t('到期', 'Expiry')}</th>
                <th>Net GEX</th>
                <th>Gross %</th>
                <th>C / P</th>
                <th>Flip</th>
                <th>OI</th>
                <th>{t('前三集中度', 'Top 3 share')}</th>
                <th>{t('剔除后净额', 'Excl. net')}</th>
              </tr>
            </thead>
            <tbody>
              {columns.map((c) => (
                <tr key={c.time}>
                  <td>
                    <button onClick={() => select(c.time)}>{easternStamp(c.time).slice(5, 16)}</button>
                  </td>
                  <td style={{ color: tone(c.m.total.net) }}>
                    {c.m.valid.length ? short(c.m.total.net) : '—'}
                  </td>
                  <td>
                    <span
                      className="gx-meter"
                      style={{ backgroundSize: (m.gross ? (c.m.gross / m.gross) * 100 : 0) + '% 100%' }}
                    >
                      {m.gross ? pct(c.m.gross / m.gross) : '—'}
                    </span>
                  </td>
                  <td>
                    {number(c.m.call)} / {number(c.m.put)}
                  </td>
                  <td>{number(c.m.flip)}</td>
                  <td>{short(c.m.total.oi)}</td>
                  <td>{pct(c.m.concentration)}</td>
                  <td>{short(m.total.net - c.m.total.net)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>
      <section className="gx-panel">
        <div className="gx-between">
          <h3>
            <ChevronsUpDown />
            {s.data.symbol} · {focus ? number(focus) : t('合约明细', 'Contracts')}{' '}
            <small>{rows.length}</small>
          </h3>
          <button onClick={clear}>{t('全部合约', 'All contracts')}</button>
        </div>
        <div className="gx-scroll">
          <table>
            <thead>
              <tr>
                {[
                  'ID',
                  'GEX',
                  'OI',
                  t('量', 'Vol'),
                  'IV',
                  'Γ',
                  'Δ USD',
                  'Charm/h',
                  'Vanna',
                  '×',
                  'F',
                  'Bid',
                  'Ask',
                  'UTC',
                ].map((h) => (
                  <th key={h}>{h}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((c) => {
                const p = priced.get(c.id);
                return (
                  <tr key={c.id}>
                    <td>{c.id}</td>
                    <td style={{ color: p ? tone(p.gex) : 'var(--warn)' }}>
                      {p
                        ? short(p.gex)
                        : c.reason === 'time'
                          ? t('时间偏差', 'Time skew')
                          : c.reason === 'iv'
                            ? 'IV'
                            : c.reason === 'oi'
                              ? 'OI'
                              : t('成交量', 'Volume')}
                    </td>
                    <td>{number(c.oi)}</td>
                    <td>{number(c.volume)}</td>
                    <td>
                      {pct(p?.iv ?? c.iv)}
                      {c.iv == null && p ? '*' : ''}
                    </td>
                    <td>{p?.gamma.toPrecision(5) ?? '—'}</td>
                    <td>{short(p?.dex)}</td>
                    <td>{short(p?.charm)}</td>
                    <td>{short(p?.vanna)}</td>
                    <td>{c.multiplier}</td>
                    <td>{number(c.forward)}</td>
                    <td>{number(c.bid)}</td>
                    <td>{number(c.ask)}</td>
                    <td>{stamp(c.quoteMs)}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
export function Method({ s, m, t, computed }: { computed: number } & Props) {
  const d = s.data;
  return (
    <div className="gx-method">
      <h3>{t('来源与时间', 'Source and timing')} · UTC</h3>
      <p>
        {s.source} · {d.symbol} · {d.zone} ·{' '}
        {d.kind === 'demo'
          ? t('演示', 'Demo')
          : d.kind === 'observed'
            ? t('采集快照', 'Observed')
            : t('历史重算', 'Reconstructed')}
      </p>
      <p>
        {t('价格', 'Spot')} {stamp(d.spotMs)} · {t('采集', 'Captured')} {stamp(s.asOfMs)} ·{' '}
        {t('接收', 'Received')} {stamp(d.receivedMs ?? s.asOfMs)} · {t('计算', 'Computed')} {stamp(computed)}
      </p>
      <p>
        {t('交易时段', 'Session')} {stamp(d.openMs)} — {stamp(d.closeMs)} · OI {stamp(d.oiMs)} ·{' '}
        {t('价格延迟', 'Price lag')} {d.delayMs == null ? '—' : d.delayMs + ' ms'}
      </p>
      <p>{t('成交量统计窗口为当前美股交易时段。', 'Volume covers the current US session.')}</p>
      <p>
        {t('合约数覆盖率', 'Contract count coverage')} {m.valid.length} / {m.legs.length} · {pct(m.coverage)}{' '}
        · {t('已过期', 'Expired')} {d.contracts.filter((c) => c.expiry <= d.spotMs).length} ·{' '}
        {t('已知缺口', 'Reported gaps')} {s.gaps.join(', ') || '—'}
      </p>
      <details>
        <summary>
          {t('排除合约', 'Excluded legs')} ({m.legs.length - m.valid.length})
        </summary>
        <div className="gx-scroll">
          {m.legs
            .filter((c) => !m.valid.some((p) => p.leg === c))
            .map((c) => (
              <div key={c.id}>
                {c.id} · {c.reason ?? 'volume'}
              </div>
            ))}
        </div>
      </details>
      <p>
        {t(
          'IV 变动按当前所选到期与时段首帧同到期比较，单位为百分点。OI 与成交量按合约张数计，统计限有效合约。',
          'IV drift compares the same expiry to the first session capture in percentage points. OI and volume count valid contracts only.',
        )}
      </p>
      <h3>{t('模型与假设', 'Model and assumptions')}</h3>
      <p>
        {t(
          '欧式 BSM 近似，r = q = 0，美式提前行权和分红未建模。ACT/365，按标的报价到实际结算的 UTC 毫秒计时。远期链固定 F/S，以 F 计算 d₁。',
          'European BSM proxy, r = q = 0. No early exercise or dividends. ACT/365 from spot timestamp to settlement. Forward chains hold F/S fixed and use F for d₁.',
        )}
      </p>
      <p>Γ = φ(d₁) / (S σ √T) · GEX = ± Γ × OI × {t('乘数', 'multiplier')} × S² × 0.01 · USD / 1%</p>
      <p>
        {t(
          '假设做市商多 Call、空 Put，实际方向未知。在现价 ±10% 内按侧绝对敞口最大值选墙，同值取近现价再取低行权价。固定 IV，±10% 扫描并二分求变号零点。净额绝对值低于总绝对额 2% 或总额为零标记中性。',
          'Assumed dealer long calls, short puts. Actual positions unknown. Within ±10% walls maximize each side, then closest, then lower strike. Fixed IV, ±10% sweep with bisection at sign changes. Neutral below 2% of gross or zero gross.',
        )}
      </p>
      <p>
        {t(
          'IV 范围 0.1%–500%。缺失时用中价二分反推（*）。报价偏差 ≤180 秒，反推和跨式要求双边正价且相对价差 ≤25%。预期波动按两侧平值跨式中价插值，窗口至所选到期，非概率区间。',
          'IV 0.1%–500%. Missing IV solved by bisection from mid (*). Quote skew ≤180 s. Solves and straddles require positive, uncrossed quotes with spread ≤25% of mid. Expected move interpolates bracketing straddles to ATM through selected expiry. No probability implied.',
        )}
      </p>
      <p>
        {t(
          'DEX 按期权自然 Delta 符号计美元名义额。Charm 和 Vanna 按持仓方向分别估算每小时和每 IV 百分点 Delta 名义额变化。集中度为前三行权价绝对总额占比。强度为净额绝对值 / 前 20 日平均成交额。',
          'DEX uses natural option delta in USD. Signed Charm and Vanna are delta notional sensitivity per hour and IV point. Concentration is the top three strikes’ share of gross. Intensity is absolute net over prior 20-day average dollar volume.',
        )}
      </p>
    </div>
  );
}
