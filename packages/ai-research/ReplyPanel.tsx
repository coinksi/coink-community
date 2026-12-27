import { useMemo, useState } from 'react';
import { calculate, parsePanel, type ReplyPanelSpec } from './reply-panel';
import './reply-panel.css';

const format = new Intl.NumberFormat('en-US', { maximumSignificantDigits: 10 });
const number = (v?: number) => v === undefined ? '—' : format.format(v);

type Knob = ReplyPanelSpec['inputs'][number];

function Parameter({ input, value, onChange }: { input: Knob; value: number; onChange: (next: number) => void }) {
  const [, label, min, max, step] = input;
  const [draft, edit] = useState<string>();
  return (
    <div className="rp-control">
      <span>{label}</span>
      <div>
        <input type="range" aria-label={label} min={min} max={max} step={step} value={value}
          onChange={e => { edit(undefined); onChange(e.currentTarget.valueAsNumber); }} />
        <input type="number" aria-label={label} min={min} max={max} step={step} value={draft ?? value}
          onChange={e => {
            const field = e.currentTarget;
            edit(field.value);
            if (field.validity.valid && Number.isFinite(field.valueAsNumber)) onChange(field.valueAsNumber);
          }}
          onBlur={() => edit(undefined)}
          onKeyDown={e => { if (e.key === 'Enter') e.currentTarget.blur(); }} />
      </div>
    </div>
  );
}

function ScenarioPanel({ spec, zh }: { spec: ReplyPanelSpec; zh: boolean }) {
  const [selected, select] = useState(0);
  const [params, setParams] = useState<Record<string, number>>(() =>
    Object.fromEntries(spec.inputs.map(([id, , , , , value]) => [id, value])));
  const cases = spec.cases;
  const vars = { ...params, ...cases?.[selected]?.[1] };
  return (
    <section className="reply-panel" aria-label={spec.title}>
      <header>
        <strong>{spec.title}</strong>
        <span>{zh ? '本地试算' : 'Local scenario'}</span>
      </header>
      <p>{spec.basis}</p>
      {cases && <label className="rp-case">
        {zh ? '选择方案' : 'Scenario'}
        <select value={selected} onChange={e => select(Number(e.currentTarget.value))}>
          {cases.map(([name], i) => <option key={name} value={i}>{name}</option>)}
        </select>
      </label>}
      {spec.inputs.length > 0 && <div className="rp-grid">
        {spec.inputs.map(input => <Parameter key={input[0]} input={input} value={params[input[0]]}
          onChange={n => setParams(prev => ({ ...prev, [input[0]]: n }))} />)}
      </div>}
      <div className="rp-grid rp-results" aria-live="polite">
        {spec.metrics.map(([name, expr, unit, limit], index) => {
          const result = calculate(expr, vars);
          const cap = calculate(limit, vars);
          const ratio = result !== undefined && cap !== undefined && cap > 0 ? result / cap * 100 : undefined;
          const exceeded = ratio !== undefined && ratio > 100;
          return (
            <div key={index} className={exceeded ? 'rp-over' : undefined}>
              <span>{name}</span>
              <div className="rp-value">
                <strong>{number(result)}</strong>
                {result !== undefined && unit}
              </div>
              {limit !== undefined && (ratio === undefined || !Number.isFinite(ratio)
                ? <small>{zh ? '占比不可用' : 'Ratio unavailable'}</small>
                : <>
                    <small>
                      {zh ? '上限' : 'Limit'} {number(cap)} {unit} · {zh ? '已用' : 'Used'} {number(+ratio.toFixed(2))}%
                      {exceeded && (zh ? ' · 超额' : ' · Over limit')}
                    </small>
                    <div className="rp-bar" aria-hidden="true">
                      <i style={{ width: Math.max(0, Math.min(100, ratio)) + '%' }} />
                    </div>
                  </>)}
            </div>
          );
        })}
      </div>
      {cases && <details open>
        <summary>{zh ? '相同条件下比较' : 'Compare at these settings'}</summary>
        <div className="rp-scroll" role="region" tabIndex={0} aria-label={zh ? '方案对比' : 'Scenario comparison'}>
          <table>
            <thead><tr><th scope="col">{zh ? '方案' : 'Scenario'}</th>
              {spec.metrics.map(([name,,unit], i) => <th key={i} scope="col">{name}{unit && ' · '+unit}</th>)}
            </tr></thead>
            <tbody>{cases.map(([name, values], i) => (
              <tr key={name} aria-current={i === selected}>
                <th scope="row">{i === selected && '✓ '}{name}</th>
                {spec.metrics.map(([label,expr,unit], j) =>
                  <td key={j} data-label={label+(unit?' · '+unit:'')}>{number(calculate(expr, { ...params, ...values }))}</td>)}
              </tr>
            ))}</tbody>
          </table>
        </div>
      </details>}
    </section>
  );
}

export function ReplyPanel({ raw, zh }: { raw: string; zh: boolean }) {
  const spec = useMemo(() => parsePanel(raw), [raw]);
  return spec ? <ScenarioPanel key={raw} spec={spec} zh={zh} /> : null;
}
