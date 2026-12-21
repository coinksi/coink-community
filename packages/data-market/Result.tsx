import { useMemo, useState } from 'react';
import { useText } from '@coink/ui/language';
import { savePurchase } from './SavedPurchases';
import { describe, formatValue, isRow, label, readResult } from './result-reader';
import './results.css';

type Receipt = {
  row: { id: string; title: string; source: string };
  state: { submitted?: Record<string, string> };
  result: { id: string };
};

function Cell({ name, value }: { name: string; value: unknown }) {
  const t = useText();
  if (!isRow(value) && !Array.isArray(value)) return <>{formatValue(name, value, t)}</>;
  const parts = Object.entries(value);
  const caption = name === 'market' && isRow(value) && typeof value.symbol === 'string'
    ? value.symbol : parts.length + t(' 项', ' entries');
  return (
    <details className="result-cell">
      <summary>{caption}</summary>
      {parts.slice(0, 30).map(([k, v]) => (
        <div key={k}>
          <span title={k}>{label(k, t)}: </span>
          {v && typeof v === 'object'
            ? t('展开原始 JSON 查看', 'See raw JSON')
            : formatValue(name === 'factorDirections' ? name : k, v, t)}
        </div>
      ))}
      {parts.length > 30 && <small>{t('更多见 JSON', 'More in JSON')}</small>}
    </details>
  );
}

type ResultProps = {
  value: unknown;
  save: boolean;
  entry?: Receipt;
  route?: string;
  insight?: (result: ReturnType<typeof readResult>, t: ReturnType<typeof useText>) => string;
};

export function Result({ value, save, entry, route, insight }: ResultProps) {
  const t = useText();
  const [mode, setMode] = useState(0);
  const [status, setStatus] = useState('');
  const result = useMemo(() => readResult(value, entry?.row.id ?? route), [value, entry?.row.id, route]);
  const detail = result.ambiguous ? undefined : insight?.(result, t);
  const { rows, keys, metadata } = result;
  const raw = useMemo(() => save || mode === 1 ? JSON.stringify(value, null, 2) : '', [value, save, mode]);
  const csv = () => {
    const cell = (v: unknown) => {
      const x = typeof v === 'object' ? JSON.stringify(v) : String(v ?? '');
      return '"' + (/^[=+@\-\s]/.test(x) && typeof v === 'string' ? "'" : '') + x.replaceAll('"', '""') + '"';
    };
    return [keys, ...rows.map((r) => keys.map((k) => Object.hasOwn(r,k) ? r[k] : null))].map((line) => line.map(cell).join(',')).join('\r\n');
  };
  const [field, select] = useState('');
  const numbers = keys.filter((k) => rows.length > 1 && rows.every((r) => typeof r[k] === 'number'));
  const chosen = numbers.includes(field) ? field : numbers[0];
  const series = chosen ? rows.map(r => Number(r[chosen])) : [],
    lo = Math.min(...series),
    hi = Math.max(...series);
  return (
    <div className="dm-result">
      <div className="result-summary">
        <strong>{describe(result, t)}</strong>
        {detail && <p>{detail}</p>}
        {result.radar && !result.ambiguous && rows.length > 0 && <small>{t(
          '方向分数是供应商的指标，不代表涨跌概率。持仓量排名按未平仓合约规模计算。',
          'Direction scores are provider indicators, not probabilities. OI rank compares outstanding contracts.',
        )}</small>}
        {metadata.length > 0 && <div className="result-meta">
          {metadata.map(([k,v], i) => <div key={i}><span title={k}>{label(k,t)}: </span><Cell name={k} value={v}/></div>)}
        </div>}
        {keys.length === 0 && rows.length > 0 && <small>{t('没有可展示的字段，请查看原始 JSON。','No tabular fields. See raw JSON.')}</small>}
      </div>
      <div className="dm-inline">
        {[t('表格', 'Table'), t('高级 · JSON', 'Advanced · JSON'), t('曲线', 'Chart')].map((name, i) => (
          <button
            key={i}
            disabled={i === 2 && !numbers.length}
            aria-pressed={mode === i}
            onClick={() => setMode(i)}
          >
            {name}
          </button>
        ))}
        {save && (
          <>
            <button
              onClick={() =>
                void navigator.clipboard
                  .writeText(raw)
                  .then(() => setStatus(t('已复制', 'Copied')))
                  .catch(() => setStatus(t('复制失败', 'Copy failed')))
              }
            >
              {t('复制', 'Copy')}
            </button>
            <button
              onClick={() => {
                try {
                  if(!entry)return;
                  savePurchase(entry.result.id,{value,route:entry.row.id,title:entry.row.title,params:entry.state.submitted});
                  setStatus(t('已保存 24 小时', 'Saved for 24 hours'));
                } catch {
                  setStatus(t('空间不足，请下载 JSON，或清理我的查询中的本机副本', 'Download JSON or remove saved copies in History'));
                }
              }}
            >
              {t('保存到本机', 'Save locally')}
            </button>
            {keys.length > 0 && (
              <a
                download="coink-preview.csv"
                href={'data:text/csv;charset=utf-8,' + encodeURIComponent('\uFEFF' + csv())}
              >
                {t('导出预览 CSV', 'Preview CSV')}
              </a>
            )}
            <a download="coink.json" href={'data:application/json;charset=utf-8,' + encodeURIComponent(raw)}>
              {t('下载', 'Download')}
            </a>
          </>
        )}
        {status}
      </div>
      {mode === 0 && keys.length > 0 && (
        <>
          {(result.total > rows.length || result.columns > keys.length) && (
            <small>{t('仅预览 ', 'Preview: ')}{rows.length} / {result.total} {t('行', 'rows')} · {keys.length} / {result.columns} {t('列，完整数据见 JSON', 'columns · full data in JSON')}</small>
          )}
          <div className="result-scroll" tabIndex={0} role="region" aria-label={t('数据表格','Results table')}>
            <table>
              <thead>
                <tr>{keys.map(k => <th scope="col" title={k} key={k}>{label(k, t)}</th>)}</tr>
              </thead>
              <tbody>
                {rows.map((r, i) => (
                  <tr key={i}>
                    {keys.map(k => (
                      <td key={k} data-bias={k === 'bias' && typeof r[k] === 'string' ? r[k] : undefined}>
                        <Cell name={k} value={Object.hasOwn(r, k) ? r[k] : null} />
                      </td>
                    ))}
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
      {mode === 1 && <pre>{raw}</pre>}
      {mode === 2 && chosen && (
        <>
          <p>{t('曲线按返回记录的顺序绘制。跨市场排名不代表时间走势。',
            'Plotted in response order. A ranking across markets is not a time series.')}</p>
          <select aria-label={t('曲线字段','Chart field')} value={chosen} onChange={(e) => select(e.target.value)}>
            {numbers.map((k) => (
              <option key={k} value={k}>{label(k, t)}</option>
            ))}
          </select>{' '}
          {lo} – {hi}
          <svg viewBox="0 0 600 180">
            <polyline
              stroke="currentColor"
              fill="none"
              points={series
                .map((v, i) => `${(i * 596) / (series.length - 1) + 2},${175 - ((v - lo) * 170) / (hi - lo || 1)}`)
                .join(' ')}
            />
          </svg>
        </>
      )}
    </div>
  );
}
