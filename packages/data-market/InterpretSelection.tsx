import { useEffect, useId, useRef, useState } from 'react';
import { useText } from '@coink/ui/language';
import type { DataResult } from '../../shared/providers17';
import { ApiError, send } from '../../src/api';
import { label } from './result-reader';

type Props = { result: DataResult; compare?: DataResult; open: (s: string) => void };
type Scope = 'all' | 'subset' | 'compare';
const expires = (receipt: DataResult) => receipt.at + 600_000;
const usable = (receipt: DataResult, now: number) => receipt.readable && !!receipt.id &&
  receipt.coverage?.rows !== 0 && now < expires(receipt);

export function InterpretSelection({result, compare, open}: Props) {
  const other = compare?.id === result.id ? undefined : compare;
  // Never carry a prior selection or pending request into a different comparison.
  return <Selection key={JSON.stringify([result.id, result.at, other?.id, other?.at])}
    result={result} compare={other} open={open}/>;
}

function Selection({result, compare, open}: Props) {
  const t = useText();
  const panel = useId();
  const [now, tick] = useState(Date.now);
  const [expanded, expand] = useState(false);
  const [mode, choose] = useState<Scope>('all');
  const [prompt, ask] = useState('');
  const [market, includeMarket] = useState(false);
  const [error, notify] = useState('');
  const [busy, wait] = useState(false);
  const pending = useRef<symbol | null>(null);
  const {coverage} = result;
  const count = coverage?.rows ?? 0;
  const fields = coverage?.fields ?? [];
  const [selected, setSelected] = useState(fields);
  const [start, setStart] = useState('1');
  const [end, setEnd] = useState(String(count));
  const from = Number(start), to = Number(end);
  const rangeOK = Number.isSafeInteger(from) && Number.isSafeInteger(to) && from >= 1 && from <= to && to <= count;
  const subset = mode === 'subset';
  const comparing = mode === 'compare';
  const available = usable(result, now);
  const canCompare = compare && usable(compare, now);
  const invalid = !available ? t('解读回执已过期或不可用', 'Receipt expired or unavailable')
    : comparing && !canCompare ? t('对照回执不可用，请重新选择。', 'Comparison receipt unavailable. Choose another scope.')
    : subset && !rangeOK ? t('请输入有效的起止行号。', 'Enter a valid range of row numbers.')
    : subset && !selected.length ? t('请至少选择一个字段。', 'Select at least one field.') : '';

  useEffect(() => {
    const deadline = compare && now < expires(compare) ? Math.min(expires(result), expires(compare)) : expires(result);
    if (now >= deadline || !Number.isFinite(deadline)) return;
    const timer = setTimeout(() => tick(Date.now()), Math.max(0,deadline - Date.now()) + 1);
    return () => clearTimeout(timer);
  }, [now, result.at, compare?.at]);
  useEffect(() => () => { pending.current = null; }, []);

  function toggle() {
    pending.current = null;
    wait(false);
    notify('');
    tick(Date.now());
    expand(!expanded);
  }

  async function submit() {
    if (invalid || pending.current || !expanded) return;
    function fresh() {
      const at = Date.now();
      if (usable(result,at) && (!comparing || (compare && usable(compare,at)))) return true;
      tick(at);
      return false;
    }
    if (!fresh()) return;
    const request = Symbol();
    pending.current = request;
    notify('');
    wait(true);
    let id = result.id;
    const limited = subset && (from !== 1 || to !== count || selected.length !== fields.length);
    const question = [
      prompt.trim(),
      market ? t('结合可用行情，分别标明样本与行情的来源和时间。如缺少对应行情，请说明。',
        'Use available market data. Distinguish its source and time from the sample, and flag missing context.') : '',
    ].filter(Boolean).join('\n');
    if (limited || comparing || question) {
      try {
        const receipt = await send('/data-market/selection', {
          id, question: question || undefined,
          ...(comparing ? {compare:compare!.id} : limited ? {from,to,fields:selected} : {}),
        });
        if (pending.current !== request) return;
        if (!fresh()) { pending.current = null; wait(false); return; }
        if (typeof receipt?.id !== 'string' || !receipt.id.trim()) throw new Error('Missing selection');
        id = receipt.id;
      } catch (e) {
        if (pending.current !== request) return;
        pending.current = null;
        wait(false);
        notify(e instanceof ApiError && e.status === 413 && comparing
          ? t('合计超过 24,000 个字符，请分别解读。', 'Over 24,000 characters. Analyze the two receipts separately.')
          : e instanceof ApiError ? e.message : t('未能准备样本，尚未提交给 AI。请检查网络后重试。',
            'Could not prepare the sample. Nothing was sent to AI. Check your connection and retry.'));
        return;
      }
    }
    pending.current = null;
    wait(false);
    expand(false);
    open('');
    window.dispatchEvent(new CustomEvent('coink:interpret', {detail:id}));
  }

  const deadline = comparing && compare ? Math.min(expires(compare), expires(result)) : expires(result);
  return <div className="market-sample" style={{flexBasis:expanded ? '100%' : undefined}}>
    <button type="button" aria-expanded={expanded} aria-controls={panel} onClick={toggle} disabled={!available && !expanded}>
      {expanded ? t('收起 AI 解读', 'Close AI analysis') : available ? t('选择 AI 解读范围', 'Choose AI analysis scope') : invalid}
    </button>
    {expanded && <div id={panel} style={{display:'grid', minWidth:0, gap:10, marginBlock:12, lineHeight:1.6}}>
      <div role="group" aria-label={t('解读范围','Scope')} className="dm-inline">
        {(['all','subset','compare'] as const).map(option => <button key={option} type="button"
          aria-pressed={mode === option} disabled={busy || !available ||
            (option === 'subset' && (!count || !fields.length)) || (option === 'compare' && !canCompare)}
          onClick={() => { choose(option); notify(''); }}>
          {option === 'all' ? t('全部授权样本','All authorized data')
            : option === 'subset' ? t('按行和字段','Rows and fields') : t('两份回执对照','Compare receipts')}
        </button>)}
      </div>
      <small>{t('AI 只可读取授权样本，不等同于原始回执。','The authorized sample may differ from the full receipt.')}
        {coverage && <> · {count} {t('行','rows')} · {fields.length} {t('个字段','fields')}
          {coverage.truncated && t(' · 样本已截断',' · truncated')}
          {coverage.omitted && t(' · 部分字段未纳入',' · fields omitted')}</>}
      </small>
      {!canCompare && !comparing && <small>{t('对照需同时打开两份有效且允许 AI 解读的回执。',
        'To compare, open two valid receipts that permit AI analysis.')}</small>}
      {subset && <>
        <div style={{display:'grid',gridTemplateColumns:'repeat(2,minmax(0,1fr))',gap:12}}>
          {([true,false] as const).map(first => <label key={String(first)}>{first ? t('起始行','From row') : t('结束行','To row')}
            <input type="number" inputMode="numeric" min={1} max={count} step={1} value={first ? start : end}
              disabled={busy || !available} aria-invalid={!rangeOK} style={{display:'block',width:'100%',minWidth:0}}
              onChange={e => { (first ? setStart : setEnd)(e.target.value); notify(''); }}/>
          </label>)}
        </div>
        <small>{t('按授权样本从 1 开始编号，含首尾行。行号可能与原表不同。',
          'Use one-based sample row numbers, inclusive. Original table numbers may differ.')}</small>
        <div className="dm-inline">
          <strong>{t('已选字段','Selected fields')} · {selected.length}/{fields.length}</strong>
          <button type="button" disabled={busy || !available} onClick={() => {
            setSelected(selected.length === fields.length ? [] : fields); notify('');
          }}>{selected.length === fields.length ? t('清空','Clear') : t('全选','Select all')}</button>
        </div>
        <div style={{display:'flex',gap:'8px 16px',flexWrap:'wrap'}}>
          {fields.map(field => <label key={field}>
            <input type="checkbox" style={{width:'auto'}} checked={selected.includes(field)} disabled={busy || !available}
              onChange={e => {setSelected(e.target.checked ? [...selected,field] : selected.filter(k=>k!==field)); notify('');}}/>
            {' '}{label(field,t)}{label(field,t) !== field && ' · ' + field}
          </label>)}
        </div>
      </>}
      {comparing && compare && <div>
        <div>{t('对照样本：','Compare with: ')}{new Date(compare.at).toLocaleString()} · {compare.id.slice(-8)}
          {compare.coverage && <> · {compare.coverage.rows} {t('行','rows')}
            {compare.coverage.truncated && t(' · 样本已截断',' · truncated')}
            {compare.coverage.omitted && t(' · 部分字段未纳入',' · fields omitted')}</>}</div>
        <small>{t('比较两份完整授权样本。合计超过 24,000 个字符时，请分别解读。',
          'Both full authorized samples are included. Above 24,000 characters combined, analyze separately.')}</small>
      </div>}
      <label>{t('你的问题（可选）','Question (optional)')} · {prompt.length}/500
        <textarea rows={3} style={{width:'100%',minWidth:0,display:'block',resize:'vertical'}} maxLength={500}
          disabled={busy || !available} value={prompt} onChange={e => ask(e.target.value)}
          placeholder={t('例如：哪些变化最明显？现有样本能支持什么结论？','Which changes stand out? What can this sample support?')}/>
      </label>
      <label><input type="checkbox" style={{width:'auto'}} checked={market} disabled={busy || !available}
        onChange={e => includeMarket(e.target.checked)}/> {t('结合可用行情，区分样本与行情时间','Include available market context and distinguish timestamps')}</label>
      <small>{available && (!comparing || canCompare) && <>{t('解读有效至 ','Valid until ')}{new Date(deadline).toLocaleTimeString()} · </>}
        {t('提交后按实际模型用量消耗额度，费用取决于所选模型与输入输出长度。',
          'Submitting consumes model quota based on actual usage. Cost depends on the model and input/output lengths.')}</small>
      {(invalid || error) && <span role="alert">{invalid || error}</span>}
      <div className="dm-inline">
        <button type="button" disabled={!!invalid || busy} onClick={() => void submit()}>
          {busy ? t('正在准备样本…','Preparing sample…') : t('提交 AI 解读 · 消耗额度','Analyze · uses quota')}
        </button>
        <button type="button" onClick={toggle}>{t('取消','Cancel')}</button>
      </div>
    </div>}
  </div>;
}
