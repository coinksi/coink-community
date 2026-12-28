import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Bell,
  ChartCandlestick,
  ChartNoAxesColumn,
  Clock3,
  Database,
  Download,
  FlaskConical,
  Grid3X3,
  History,
  Layers,
  RefreshCw,
  RotateCcw,
  ScanLine,
  Upload,
  X,
  SlidersHorizontal,
} from 'lucide-react';
import type { ModuleProps } from './contract';
import { useFeed } from './feed';
import {
  all,
  day,
  et,
  localDate,
  isUsTicker,
  minute,
  readFile,
  stamp,
  easternStamp,
  short,
  pct,
  number,
  expirations,
  type Selection,
  type Snapshot,
  type Translate,
} from './model';
import { analyze, atm, base, prepare } from './engine';
import { alerts, signals, atOrBefore, type Alert, type Frame } from './history';
import { demo, markets } from './demo';
import { Curve, PricePane, Zoom, Board, layerNames, type Layer } from './charts';
import { Lead, StrikeMap, TickerBar } from './live';
import { Method, Research, ScenarioControls, Structure, Tables } from './panels';
import { css } from './style';

function usePref<T>(key: string, initial: T) {
  const [value, set] = useState<T>(() => {
    try {
      return JSON.parse(localStorage.getItem('gex.1.' + key) ?? 'null') ?? initial;
    } catch {
      return initial;
    }
  });
  useEffect(() => {
    try {
      localStorage.setItem('gex.1.' + key, JSON.stringify(value));
    } catch {}
  }, [key, value]);
  return [value, set] as const;
}
function download(s: Snapshot, payload: unknown = s, suffix = '') {
  const link = document.createElement('a');
  link.href = URL.createObjectURL(new Blob([JSON.stringify(payload)], { type: 'application/json' }));
  link.download = 'gex-' + s.data.symbol + '-' + s.asOfMs + suffix + '.json';
  link.click();
  setTimeout(() => URL.revokeObjectURL(link.href), 1000);
}
export default function Workspace(props: ModuleProps) {
  const { symbol, venue, interval } = props.market;
  return (
    <main className="gx" data-theme={props.theme}>
      <style>{css}</style>
      {isUsTicker(symbol) && !/(deribit|binance|coinbase|okx|crypto|bybit|kraken)/i.test(venue) ? (
        <Station key={JSON.stringify([symbol, venue, interval])} {...props} />
      ) : (
        <section className="gx-panel gx-blank">
          <h2>{props.language === 'zh' ? 'GEX Lab 仅支持美股期权' : 'GEX Lab supports US options only'}</h2>
          {props.host.openMarket && <button onClick={() => props.host.openMarket?.('SPY')}>SPY</button>}
        </section>
      )}
    </main>
  );
}
function Station(props: ModuleProps) {
  const { language, market, host } = props;
  const t = useMemo<Translate>(() => (zh, en) => (language === 'zh' ? zh : en), [language]);
  const hasDemo = markets.includes(market.symbol);
  const [mode, set] = useState<'host' | 'demo' | 'file'>(
    market.venue === 'demo' && hasDemo ? 'demo' : 'host',
  );
  const [file, load] = useState<Snapshot[]>([]),
    [badFile, invalid] = useState(false),
    [auto, toggle] = usePref('auto', true);
  const feed = useFeed(props, mode === 'host', auto);
  const synthetic = useMemo(() => (mode === 'demo' ? demo(market.symbol) : []), [mode, market.symbol]);
  const records = mode === 'host' ? feed.records : mode === 'demo' ? synthetic : file;
  const status = mode === 'host' ? feed.status : 'ok';
  const messages: Record<string, string> = {
    loading: t('正在读取期权链…', 'Loading chain…'),
    disconnected: t('未连接行情源', 'Feed disconnected'),
    offline: t('行情连接中断', 'Feed unavailable'),
    invalid: t('快照格式或时间异常', 'Invalid snapshot or timestamp'),
    stale: t('忽略较旧快照', 'Older update ignored'),
  };
  const picker = <TickerBar symbol={market.symbol} change={host.openMarket} t={t} />;
  const [time, replay] = useState(0),
    [drawer, open] = useState('');
  const snapshot = records.find((r) => r.asOfMs === time) ?? records.at(-1);
  useEffect(() => {
    if (time && time !== snapshot?.asOfMs) replay(0);
  }, [time, snapshot]);
  const demoMode = snapshot?.data.kind === 'demo';
  const fileRef = useRef<HTMLInputElement>(null);
  const setMode = (value: typeof mode) => {
    set(value);
    replay(0);
    invalid(false);
    open('');
  };
  return (
    <>
      <header className="gx-tools">
        <h1>
          <span className="gx-logo">
            <ChartNoAxesColumn />
          </span>
          GEX Lab
        </h1>
        <span className="gx-area">Live Map</span>
        <div className="gx-fill" />
        <select
          aria-label={t('数据模式', 'Source')}
          value={mode}
          onChange={(e) => setMode(e.target.value as typeof mode)}
        >
          <option value="host">{t('宿主行情', 'Host feed')}</option>
          {hasDemo && <option value="demo">{t('合成演示', 'Synthetic demo')}</option>}
          {file.length > 0 && <option value="file">{t('本地文件', 'Local file')}</option>}
        </select>

        {snapshot && (
          <button className="gx-source" onClick={() => open('method')}>
            <i />
            {demoMode ? t('模拟数据', 'Synthetic') : snapshot.source} · {et(snapshot.data.spotMs)} ET · OI{' '}
            {snapshot.data.oiMs ? localDate(snapshot, snapshot.data.oiMs) : '—'}
          </button>
        )}
        <div className="gx-wrap">
          {mode === 'host' && (
            <>
              <button aria-pressed={auto} onClick={() => toggle(!auto)}>
                <Clock3 />
                {auto ? '60 s' : t('手动', 'Manual')}
              </button>
              <button aria-label={t('刷新', 'Refresh')} disabled={!host.query} onClick={feed.refresh}>
                <RefreshCw className={status === 'loading' ? 'gx-spin' : ''} />
              </button>
            </>
          )}
          <input
            hidden
            ref={fileRef}
            type="file"
            accept=".json"
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              try {
                if (f.size > 100000000) throw Error();
                load(readFile(await f.text(), market.symbol));
                setMode('file');
              } catch {
                invalid(true);
              }
            }}
          />
          <button
            title={t('导入同标的 JSON 快照', 'Import JSON for active symbol')}
            onClick={() => fileRef.current?.click()}
          >
            <Upload />
            {t('导入', 'Import')}
          </button>
          {snapshot && (
            <>
              <button title={t('导出当前快照', 'Export snapshot')} onClick={() => download(snapshot)}>
                <Download />
              </button>
              <button onClick={() => open('method')}>
                <Database />
                {t('数据与口径', 'Method')}
              </button>
              <button aria-label={t('提醒', 'Alerts')} onClick={() => open('alerts')}>
                <Bell />
              </button>
            </>
          )}
        </div>
      </header>
      {badFile && (
        <p className="gx-warn" role="alert">
          {t(
            '文件无效，请检查标的、来源、时间和 JSON 结构（上限 100 MB）。',
            'Invalid import. Check symbol, source, timestamps and JSON schema (100 MB max).',
          )}
        </p>
      )}
      {feed.cacheFailed && mode === 'host' && (
        <p className="gx-warn">
          {t('本地存储不可用，仅保留本次历史。', 'Local cache unavailable. History kept in memory.')}
        </p>
      )}
      {mode === 'host' && !host.query && snapshot && <p className="gx-warn">{messages.disconnected}</p>}
      {status !== 'ok' && snapshot && status !== 'disconnected' && (
        <p role="status" className="gx-warn">
          {messages[status]} · {t('显示上次快照', 'Showing last snapshot')}
        </p>
      )}
      {!snapshot ? (
        <section className="gx-panel gx-blank">
          {picker}
          <Database size={30} />
          <h2>{messages[status]}</h2>
          <p>
            {market.symbol} ·{' '}
            {t(
              '请导入同标的美股期权链 JSON，或选择 SPY 体验演示。',
              'Import a matching US option chain in JSON or choose SPY for a demo.',
            )}
          </p>
          {hasDemo && <button onClick={() => setMode('demo')}>{t('打开演示', 'Open demo')}</button>}
        </section>
      ) : (
        <Desk
          key={mode + snapshot.source + file[0]?.asOfMs}
          {...{ records, s: snapshot, t, drawer, open, time, replay }}
          picker={picker}
          theme={props.theme}
          connected={status === 'ok' && mode === 'host'}
          symbol={market.symbol}
          interval={market.interval}
        />
      )}
    </>
  );
}
const tabs = ['map', 'board', 'session', 'profiles', 'price', 'lab', 'history'] as const;
const icons = [ChartNoAxesColumn, Grid3X3, ScanLine, Layers, ChartCandlestick, FlaskConical, History];
interface DeskProps {
  picker: React.ReactNode;
  s: Snapshot;
  records: Snapshot[];
  t: Translate;
  drawer: string;
  open: (v: string) => void;
  time: number;
  replay: (v: number) => void;
  theme: string;
  connected: boolean;
  symbol: string;
  interval: string;
}
function Desk({
  picker,
  s,
  records,
  t,
  drawer,
  open,
  time,
  replay,
  theme,
  connected,
  symbol,
  interval,
}: DeskProps) {
  const [tab, view] = usePref<(typeof tabs)[number]>('us.view', 'map'),
    [filter, choose] = usePref<Selection>('us.expiry.' + s.data.kind + '.' + symbol, {
      ...all,
      mode: 'next',
    });
  const [range, zoom] = usePref('us.range.' + symbol, 2),
    [volume, stress] = useState(false),
    [mode, plot] = usePref<'net' | 'gross' | 'sides'>('us.mode', 'sides');
  const [layers, setLayers] = usePref<Layer[]>('layers', [...layerNames]),
    [tf, setTf] = usePref(
      'tf.' + interval,
      interval === '1h' ? 60 : [1, 5, 15, 30].includes(parseInt(interval)) ? parseInt(interval) : 5,
    );
  const [scenario, change] = useState(base),
    [date, setDate] = useState(0),
    [compare, against] = useState('15'),
    [charm, showCharm] = useState(false);
  const [focus, select] = useState(0),
    [cell, byDate] = useState(0);
  const [enabled, enable] = usePref<Alert[]>('alerts.' + symbol, []),
    [threshold, limit] = usePref('threshold', 0.1),
    [pause, cool] = usePref('cooldown', 10),
    [strike, target] = usePref('strike.' + symbol, 0);
  const [notice, notify] = useState(''),
    sent = useRef(new Map<string, number>());
  const allDates = useMemo(() => expirations(s), [s]),
    dates = useMemo(() => expirations(s, filter), [s, filter]);
  const expiry = dates.includes(date) ? date : dates[0];
  const cache = useMemo(() => new WeakMap<Snapshot, Frame>(), [filter, volume]);
  const frames = useMemo(
    () =>
      records.map((item) => {
        let f = cache.get(item);
        if (!f) {
          f = { s: item, m: analyze(item, expirations(item, filter), base, volume) };
          cache.set(item, f);
        }
        return f;
      }),
    [records, cache, filter, volume],
  );
  const past = useMemo(() => frames.filter((f) => f.s.asOfMs <= s.asOfMs), [frames, s]);
  const session = useMemo(() => past.filter((f) => f.s.data.openMs === s.data.openMs), [past, s]);
  const { m } = past.at(-1)!,
    { data: d } = s;
  const book = useMemo(() => prepare(s), [s]),
    computed = useMemo(() => Date.now(), [m]);
  const columns = useMemo(
    () => dates.map((time) => ({ time, m: analyze(s, [time], base, volume, book) })),
    [s, dates, book, volume],
  );
  const sim = useMemo(() => analyze(s, dates, scenario, volume, book), [s, dates, scenario, volume, book]);
  const { iv, move } = atm(m.legs, m.spot, expiry);
  const first = session[0],
    startIV = atm(first.m.legs, first.m.spot, expiry).iv;
  const prior =
    compare === 'open'
      ? first
      : compare === 'close'
        ? past.findLast(
            (f) => f.s.data.closeMs < d.openMs && Math.abs(f.s.data.spotMs - f.s.data.closeMs) < minute,
          )
        : atOrBefore(past, +compare > 10000 ? +compare : s.asOfMs - Number(compare) * minute, minute - 1);
  const labels = [
    t('分布图', 'Live Map'),
    t('到期热图', 'Board'),
    t('盘中热图', 'Session'),
    t('分布对比', 'Profiles'),
    t('行情图', 'Price pane'),
    t('情景模拟', 'Scenarios'),
    t('历史验证', 'History'),
  ];
  const alertLabels = [
    t('接近 Call Wall', 'Near Call Wall'),
    t('接近 Put Wall', 'Near Put Wall'),
    t('穿越原 Flip', 'Crossed prior Flip'),
    t('净额变号', 'Net sign change'),
    t('墙位移动', 'Wall shift'),
    t('行权价净额变化', 'Strike net shift'),
    t('超出上一帧预期范围', 'Outside prior expected move'),
    t('首要节点迁移', 'Top node moved'),
  ];
  const layerLabels = [
    'Call Wall',
    'Put Wall',
    'Flip',
    t('节点', 'Nodes'),
    t('区域', 'Zones'),
    t('预期范围', 'Expected move'),
    t('历史轨迹', 'Paths'),
    t('到期', 'Expiry'),
    t('右侧分布', 'Profile'),
  ];
  const [overlay, setOverlay] = useState(false);
  const capture = session.find(
    (f) =>
      et(f.s.data.spotMs).startsWith('10:00:') &&
      f.m.valid.length &&
      expirations(f.s, filter).join() === dates.join(),
  )?.m;
  const latest = frames.at(-1)!;
  useEffect(() => {
    if (
      !connected ||
      volume ||
      time ||
      d.kind !== 'observed' ||
      Math.abs(Date.now() - d.spotMs) > 3 * minute ||
      m.coverage < 0.9
    )
      return;
    const hits = signals(frames.at(-2), latest, threshold, strike, expiry).filter(
      (a) => enabled.includes(a) && s.asOfMs - (sent.current.get(a) ?? 0) >= pause * minute,
    );
    if (hits.length) {
      hits.forEach((a) => sent.current.set(a, s.asOfMs));
      notify(easternStamp(s.asOfMs) + ' · ' + hits.map((a) => alertLabels[alerts.indexOf(a)]).join(' / '));
    }
  }, [latest, enabled, threshold, pause, strike, expiry, connected, time, volume]);
  function pick(k: number, date = 0) {
    select(k);
    byDate(date);
  }
  const currentStrike =
    focus === -1 || m.legs.some((leg) => leg.strike === focus)
      ? focus
      : m.rows.reduce(
          (prev, r) => (Math.abs(r.strike - m.spot) < Math.abs(prev - m.spot) ? r.strike : prev),
          m.rows[0]?.strike,
        );
  const isPrice = tab === 'session' || tab === 'price';
  const ready = m.valid.length > 0;
  const modes = [
    ['all', t('全部到期', 'All expiries')],
    ['0DTE', '0DTE'],
    ['next', t('最近到期', 'Nearest')],
    ['week', t('本周', 'This week')],
    ['later', t('下周', 'Next week')],
    ['monthly', t('月度', 'Monthly')],
    ['quarterly', t('季度', 'Quarterly')],
    ['pick', t('多选', 'Choose dates')],
    ['range', t('自定义范围', 'Date range')],
  ];
  return (
    <>
      {notice && (
        <button className="gx-warn" role="alert" onClick={() => notify('')}>
          {notice} <X />
        </button>
      )}
      <div className="gx-filter gx-wrap">
        {picker}
        <span className="gx-divider" />
        <div className="gx-expiries">
          {allDates.slice(0, 6).map((date, i) => {
            const offset = (Date.parse(localDate(s, date)) - Date.parse(localDate(s, d.spotMs))) / day;
            return (
              <button
                title={localDate(s, date) + ' ' + et(date) + ' ET'}
                key={date}
                aria-pressed={
                  filter.mode === 'next'
                    ? i === 0
                    : filter.mode !== 'all' && dates.length === 1 && dates[0] === date
                }
                onClick={() => {
                  choose({ ...all, mode: 'single', dates: [date] });
                  pick(0);
                }}
              >
                {offset ? '+' + offset + 'd' : '0DTE'}
              </button>
            );
          })}
          <button
            aria-pressed={filter.mode === 'all'}
            onClick={() => {
              choose(all);
              pick(0);
            }}
          >
            {t('全部', 'All')}
          </button>
          <select
            aria-label="Expiry"
            value={filter.mode === 'single' ? '' : filter.mode}
            onChange={(e) => {
              choose({ ...filter, mode: e.target.value });
              pick(0);
            }}
          >
            <option disabled value="">
              {t('到期日', 'Expiry')}
            </option>
            {modes.map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <span className="gx-divider" />
        <button aria-pressed={overlay} disabled={!capture} onClick={() => setOverlay(!overlay)}>
          {t('叠加 10:00', 'Overlay 10:00')}
        </button>
        <select aria-label="Position basis" value={+volume} onChange={(e) => stress(!!+e.target.value)}>
          <option value={0}>{t('未平仓量', 'Open interest')} · OI</option>
          <option value={1}>OI + {t('成交量', 'Volume')}</option>
        </select>
        <div className="gx-fill" />
        <label>
          <History />{' '}
          <select
            className="gx-replay"
            aria-label="Replay"
            value={time}
            onChange={(e) => replay(+e.target.value)}
          >
            <option value={0}>{t('最新快照', 'Latest snapshot')}</option>
            {records
              .slice()
              .reverse()
              .map((r) => (
                <option value={r.asOfMs} key={r.asOfMs}>
                  {easternStamp(r.asOfMs)}
                </option>
              ))}
          </select>
        </label>
      </div>
      {filter.mode === 'pick' && (
        <div className="gx-wrap gx-filter">
          {allDates.map((d) => (
            <button
              key={d}
              aria-pressed={dates.includes(d)}
              onClick={() =>
                choose({ ...filter, dates: dates.includes(d) ? dates.filter((x) => x !== d) : [...dates, d] })
              }
            >
              {easternStamp(d).slice(0, 16)} ET
            </button>
          ))}
        </div>
      )}
      {filter.mode === 'range' && (
        <div className="gx-filter gx-wrap">
          {d.zone}
          {(['from', 'to'] as const).map((k) => (
            <input
              key={k}
              type="date"
              aria-label={k}
              value={filter[k]}
              onChange={(e) => choose({ ...filter, [k]: e.target.value })}
            />
          ))}
        </div>
      )}
      {time > 0 && (
        <button className="gx-warn" onClick={() => replay(0)}>
          {t('历史回放 · 返回最新', 'Replay · Return to latest')} <X />
        </button>
      )}
      {volume && (
        <p className="gx-warn">
          {t(
            '压力情景 · 假定所有成交均为新增仓位。含平仓和重复交易，可能高估持仓，提醒暂停。',
            'Stress case · All volume treated as new positions. Closures and repeat trades may inflate exposure. Alerts paused.',
          )}
        </p>
      )}
      {d.kind === 'observed' && Math.abs(Date.now() - d.spotMs) > 3 * minute && (
        <p className="gx-warn">
          {t('标的报价距今超过 3 分钟 · 仅供回看', 'Spot timestamp >3 min from now · Review only')}
        </p>
      )}
      {d.kind === 'reconstructed' && (
        <p className="gx-warn">{t('历史重算数据', 'Reconstructed historical data')}</p>
      )}
      {!ready ? (
        <div className="gx-panel gx-blank">
          <h3>{t('当前筛选没有有效合约', 'No valid contracts in this selection')}</h3>
          <button onClick={() => choose(all)}>{t('显示全部到期', 'All expiries')}</button>
        </div>
      ) : (
        <>
          {d.kind === 'demo' && (
            <strong className="gx-demo">
              {t('演示 · 合成期权链与模拟价格', 'DEMO · Synthetic options and prices')} ·{' '}
              {localDate(s, d.spotMs)}
            </strong>
          )}
          <Lead {...{ m, s, t }} />
          <div className="gx-layout">
            <section className="gx-panel gx-main">
              <nav>
                {tabs.map((v, i) => {
                  const Icon = icons[i];
                  return (
                    <button key={v} aria-pressed={tab === v} onClick={() => view(v)}>
                      <Icon />
                      {labels[i]}
                    </button>
                  );
                })}
              </nav>
              <div className="gx-between gx-charthead">
                <h3>
                  {tab === 'map' ? t('行权价 GEX', 'GEX BY STRIKE') : labels[tabs.indexOf(tab)]}
                  <small>{tab === 'profiles' && charm ? 'USD / h' : 'USD / 1%'}</small>
                </h3>
                {tab === 'map' && (
                  <div className="gx-group">
                    {(['sides', 'net', 'gross'] as const).map((v, i) => (
                      <button key={v} aria-pressed={v === mode} onClick={() => plot(v)}>
                        {['Calls + / Puts −', t('净额', 'Net'), t('绝对值', 'Gross')][i]}
                      </button>
                    ))}
                  </div>
                )}
                {['map', 'board', 'profiles'].includes(tab) && <Zoom value={range} change={zoom} />}
                {tab === 'lab' && (
                  <button onClick={() => change(base)}>
                    <RotateCcw />
                    {t('恢复基准', 'Reset')}
                  </button>
                )}
              </div>
              {tab === 'profiles' && (
                <div className="gx-wrap gx-pad">
                  <select aria-label="Compare" value={compare} onChange={(e) => against(e.target.value)}>
                    {[5, 15, 30, 60].map((v) => (
                      <option value={v} key={v}>
                        −{v} min
                      </option>
                    ))}
                    <option value="open">{t('时段首帧', 'First capture')}</option>
                    <option value="close">{t('前收盘', 'Prior close')}</option>
                    {past.slice(0, -1).map((f) => (
                      <option key={f.s.asOfMs} value={f.s.asOfMs}>
                        {easternStamp(f.s.asOfMs)}
                      </option>
                    ))}
                  </select>
                  <button aria-pressed={charm} onClick={() => showCharm(!charm)}>
                    Charm
                  </button>
                  <span style={{ color: 'var(--zero)' }}>
                    ●{' '}
                    {prior && prior !== past.at(-1)
                      ? easternStamp(prior.s.asOfMs)
                      : t('缺少对比快照', 'Comparison unavailable')}
                  </span>
                </div>
              )}
              {tab === 'lab' && <ScenarioControls {...{ m, t, scenario, dates, change, sim }} />}
              {tab === 'lab' && (
                <>
                  <div className="gx-legend">
                    <span style={{ color: 'var(--blue)' }}>━ {t('基准', 'Base')}</span>
                    <span style={{ color: 'var(--zero)' }}>┅ {t('情景', 'Scenario')}</span>
                  </div>
                  <Curve
                    m={m}
                    t={t}
                    comparison={sim.valid.length ? sim : undefined}
                    focus={sim.spot}
                    onPick={(k) => change({ ...scenario, move: +((k / m.spot - 1) * 100).toFixed(2) })}
                  />
                </>
              )}
              {(tab === 'map' || tab === 'profiles') && (
                <StrikeMap
                  {...{ m, range, t }}
                  anchor={overlay ? capture : undefined}
                  focus={currentStrike}
                  onPick={pick}
                  mode={tab === 'profiles' ? (charm ? 'charm' : 'net') : mode}
                  comparison={tab === 'profiles' && prior !== past.at(-1) ? prior?.m : undefined}
                />
              )}
              {tab === 'board' && <Board {...{ columns, range, m, t }} onPick={pick} />}
              {isPrice && (
                <>
                  <div className="gx-wrap gx-pad">
                    <select aria-label="Interval" value={tf} onChange={(e) => setTf(+e.target.value)}>
                      {[1, 5, 15, 30, 60].map((v) => (
                        <option key={v} value={v}>
                          {v}m
                        </option>
                      ))}
                    </select>
                    <details>
                      <summary>
                        <SlidersHorizontal />
                        {t('图层', 'Layers')}
                      </summary>
                      <div className="gx-wrap">
                        {layerNames.map((v, i) => (
                          <label key={v}>
                            <input
                              type="checkbox"
                              checked={layers.includes(v)}
                              onChange={() =>
                                setLayers(layers.includes(v) ? layers.filter((x) => x !== v) : [...layers, v])
                              }
                            />
                            {layerLabels[i]}
                          </label>
                        ))}
                      </div>
                    </details>
                  </div>
                  <PricePane
                    frames={session}
                    interval={tf}
                    {...{ theme, layers, move, expiry, t }}
                    heat={tab === 'session'}
                    onTime={replay}
                  />
                </>
              )}
              {tab === 'history' && <Research frames={past} t={t} replay={replay} />}
              <div className="gx-foot">
                <button onClick={() => open('method')}>
                  <Database />
                  {m.valid.length}/{m.legs.length} · {pct(m.coverage)}
                </button>
                <span>OI {stamp(d.oiMs).slice(0, 16)} UTC</span>
                <span>{t('假设', 'Assumed')} +Call / −Put</span>
              </div>
            </section>
            <Structure
              {...{ s, m, t, dates, expiry, capture }}
              change={setDate}
              pick={(k) => {
                view('map');
                pick(k);
                if (Math.abs(k / m.spot - 1) > range / 100) zoom(Math.abs(k / m.spot - 1) <= 0.05 ? 5 : 10);
              }}
              simulate={() => view('lab')}
            />
          </div>
          <div className="gx-foot gx-panel">
            <span>DEX USD {short(m.total.dex)}</span>
            <span>Charm USD {short(m.total.charm)}/h</span>
            <span>Vanna USD {short(m.total.vanna)}/pp</span>
            <span>
              ATM IV {pct(iv)} · Δ{' '}
              {iv && startIV && first !== past.at(-1) ? number((iv - startIV) * 100) + ' pp' : '—'}
            </span>
            <span>|Net| / ADV20 {d.adv20 ? pct(Math.abs(m.total.net) / d.adv20) : '—'}</span>
            <span>
              OI {short(m.total.oi)} · Vol{' '}
              {m.valid.some((c) => c.leg.volume == null) ? '—' : short(m.total.volume)}
            </span>
          </div>
          <Tables
            {...{ s, t, m, columns }}
            focus={currentStrike === -1 ? 0 : currentStrike}
            expiry={dates.includes(cell) ? cell : 0}
            select={(x) => {
              choose({ ...all, mode: 'pick', dates: [x] });
              pick(0);
            }}
            clear={() => pick(-1)}
          />
        </>
      )}
      {drawer && (
        <div
          className="gx-back"
          onMouseDown={(e) => {
            if (e.target === e.currentTarget) open('');
          }}
        >
          <section
            className="gx-panel gx-drawer"
            role="dialog"
            aria-modal="true"
            onKeyDown={(e) => {
              if (e.key === 'Escape') open('');
            }}
          >
            <div className="gx-between">
              <h2>
                {drawer === 'alerts' ? t('本地提醒', 'Local alerts') : t('数据与口径', 'Data and method')}
              </h2>
              <button autoFocus aria-label="Close" onClick={() => open('')}>
                <X />
              </button>
            </div>
            {drawer === 'method' ? (
              <>
                <Method {...{ s, m, t, computed }} />
                <div className="gx-wrap">
                  <button
                    onClick={() =>
                      download(
                        s,
                        {
                          version: 1,
                          snapshot: s,
                          computed,
                          dates,
                          volume,
                          expiry,
                          spot: m.spot,
                          total: m.total,
                          rows: m.rows,
                          call: m.call,
                          put: m.put,
                          flips: m.flips,
                          coverage: m.coverage,
                          curve: m.curve,
                          scenario,
                          simulation: { spot: sim.spot, total: sim.total, flips: sim.flips },
                        },
                        '-analysis',
                      )
                    }
                  >
                    <Download />
                    {t('导出分析', 'Export analysis')}
                  </button>
                  <button
                    onClick={() =>
                      download(
                        s,
                        past.map((f) => f.s),
                        '-history',
                      )
                    }
                  >
                    <Download />
                    {t('导出快照序列', 'Export snapshot history')}
                  </button>
                </div>
              </>
            ) : (
              <div className="gx-alerts">
                <p>
                  {t(
                    '当前标的 · 页面运行且行情新鲜时生效。覆盖低于 90%、演示、回放和压力情景暂停。',
                    'For this symbol while open with fresh observations. Paused below 90% coverage and for demos, replay and stress cases.',
                  )}
                </p>
                {alerts.map((a, i) => (
                  <label key={a}>
                    <input
                      type="checkbox"
                      checked={enabled.includes(a)}
                      onChange={() =>
                        enable(enabled.includes(a) ? enabled.filter((x) => x !== a) : [...enabled, a])
                      }
                    />
                    {alertLabels[i]}
                  </label>
                ))}
                <label>
                  {t('距离或变化阈值 %', 'Distance or change %')}
                  <input
                    type="number"
                    min={0}
                    step={0.1}
                    value={threshold}
                    onChange={(e) => limit(Math.max(0, +e.target.value))}
                  />
                </label>
                <label>
                  {t('关注行权价', 'Watched strike')}
                  <input type="number" value={strike} onChange={(e) => target(+e.target.value)} />
                </label>
                <label>
                  {t('重复间隔（分钟）', 'Cooldown (min)')}
                  <input
                    type="number"
                    min={1}
                    value={pause}
                    onChange={(e) => cool(Math.max(1, +e.target.value))}
                  />
                </label>
              </div>
            )}
          </section>
        </div>
      )}
    </>
  );
}
