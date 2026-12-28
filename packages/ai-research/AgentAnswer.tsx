import { createPortal } from 'react-dom';
import { useLayoutEffect, useState } from 'react';
import { ResearchChart } from '../../src/ui/terminal/ResearchChart';
import { ReplyPanel } from './ReplyPanel';
import { Check, CircleAlert } from 'lucide-react';
import { formatMarketTime, marketTimeZoneLabel } from '../../shared/market-time';
import { toolLabel } from '../../shared/tool-labels';
import { QuoteInvitation } from '../../src/ui/terminal/QuoteInvitation';
import { useMemo, useRef } from 'react';
import type { AgentRecord } from '../../shared/agent';
import type { StudyFocus } from '../../shared/market-study';
import Markdown from '../../src/components/Markdown';
import { getLanguage } from '../../src/language';
import '../../src/components/AgentAnswer.css';
function EvidenceSummary({ item, zh }: { item: AgentRecord['evidence'][number]; zh: boolean }) {
  if (!item.data.startsWith('{')) return null;
  try {
    const data = JSON.parse(item.data);
    if (item.name === 'get_quote' && Number.isFinite(data.price) && typeof data.unit === 'string')
      return (
        <p>
          {zh ? '最新成交价' : 'Last price'} ·{' '}
          <strong>
            {data.price} {data.unit}
          </strong>
          {Number.isFinite(data.observed) &&
            ' · ' + formatMarketTime(data.observed / 1000, 'snapshot') + ' ' + marketTimeZoneLabel}
        </p>
      );
    if (['get_news', 'get_article'].includes(item.name) && Array.isArray(data.untrusted))
      return (
        <ul>
          {data.untrusted.map((r: Record<string, unknown>, i: number) =>
            typeof r.title === 'string' && typeof r.source === 'string' && typeof r.time === 'number' ? (
              <li key={i}>
                {r.title}{' '}
                <small>
                  {r.source} · {formatMarketTime(r.time / 1000)} · {marketTimeZoneLabel}
                </small>
              </li>
            ) : null,
          )}
        </ul>
      );
    if (Array.isArray(data.values) && item.name.startsWith('get_'))
      return (
        <div>
          {data.values.slice(0, 5).map((f: Record<string, unknown>, i: number) =>
            typeof f.label === 'string' && typeof f.value === 'string' ? (
              <p key={i}>
                {f.label} · <strong>{f.value}</strong>
                {typeof f.from === 'number' && ' · ' + formatMarketTime(f.from / 1000) + ' ' + marketTimeZoneLabel}
              </p>
            ) : null,
          )}
        </div>
      );
  } catch {
    return null;
  }
  return null;
}
export function AgentAnswer({
  agent: a,
  content,
  locate,
  onSelect,
}: {
  onSelect?: (compare: boolean) => void;
  agent: AgentRecord;
  content: string;
  locate: (s: StudyFocus) => void;
}) {
  const zh = getLanguage() === 'zh';
  const refs = useRef(new Map<string, HTMLDetailsElement>());
  const [active, show] = useState(''),
    [width, resize] = useState(370),
    root = useRef<HTMLElement>(null),
    opener = useRef<HTMLElement | null>(null);
  const host = root.current?.closest('.rd');
  const close = () => {
    show('');
    opener.current?.focus({ preventScroll: true });
  };
  const citations = useMemo(() => new Set(a.evidence.map((e) => e.id)), [a.evidence]);
  function reveal(id: string) {
    opener.current = document.activeElement as HTMLElement;
    show(id);
  }
  useLayoutEffect(() => {
    if (!active || !host) return;
    const row = refs.current.get(active);
    if (row) {
      row.open = true;
      row.querySelector('summary')?.focus({ preventScroll: true });
      row.scrollIntoView({ block: 'nearest' });
    }
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !e.repeat && !e.isComposing && !document.querySelector('dialog:modal,[aria-modal=true]')) {
        e.stopImmediatePropagation();
        close();
      }
    };
    const hide = () => show('');
    host.dispatchEvent(new Event('sources-open'));
    host.addEventListener('sources-open', hide);
    window.addEventListener('keydown', key, true);
    return () => {
      host.removeEventListener('sources-open', hide);
      window.removeEventListener('keydown', key, true);
    };
  }, [active, host]);
  return (
    <section ref={root} className="agent-result">
      {a.tools.length > 0 && (
        <details className="agent-foot rd-completed">
          <summary>
            {zh ? '调查过程 · 执行成功' : 'Investigation · executed'} {a.tools.filter((tool) => tool.state === 'ok').length}/
            {a.tools.length} · {(a.duration / 1000).toFixed(1)}s
          </summary>
          {a.publicSummary&&<p>{a.publicSummary}</p>}
          <small>{zh?'部分样本':'Partial'} {a.tools.filter(t=>t.quality==='partial').length} · {zh?'无数据':'Empty'} {a.tools.filter(t=>t.quality==='missing').length} · {zh?'复用':'Reused'} {a.tools.filter(t=>t.reused).length}</small>
          {a.tools.map((t,i)=><details key={i} className="rd-query"><summary>{i+1}. {toolLabel(t.name,zh,t.params,marketTimeZoneLabel)} · {t.source??a.market} · {t.quality==='missing'?(zh?'无可用数据':'No data'):t.quality==='partial'?(zh?'部分样本':'Partial'):t.state==='invalid_arguments'?(zh?'参数超出范围':'Invalid arguments'):t.reused?(zh?'复用':'Reused'):t.state==='ok'?(zh?'完成':'Done'):t.state==='refused'?(zh?'拒绝':'Refused'):(zh?'未完成':'Incomplete')} · {t.ms} ms</summary><small>{t.at&&new Date(t.at).toLocaleString()}</small><pre>{t.params}</pre><pre>{t.result??(t.state==='ok'?a.evidence.filter(x=>x.name===t.name)[a.tools.slice(0,i).filter(x=>x.name===t.name&&x.state==='ok').length]?.data:'')}</pre></details>)}
        </details>
      )}
      {a.stopReason==='length'&&<p className="agent-warn" role="status">{zh?'回答未完成 · 已达到输出上限':'Incomplete answer · Output limit reached'}</p>}
      {a.verification==='unverified'&&<p className="agent-warn" role="status">
        {zh?'部分数字或引用未通过核对，请查看下方资料。':'Some figures or references could not be verified. Check the sources below.'}
      </p>}
      {a.verification==='quote-matched'&&<small>{zh?'已核对引用的现价':'Cited last price checked'}</small>}
      <div className="study-answer markdown sd-prose">
        <Markdown sourceLinksOnly citations={citations} onCitation={reveal}>
          {content}
        </Markdown>
      </div>
      {a.replyPanel && <ReplyPanel key={a.requestId} raw={a.replyPanel} zh={zh} />}
      <ResearchChart agent={a} reveal={reveal} locate={locate} />
      {a.notes.map((n, i) => (
        <small key={i}>
          {zh ? '本会话已记录：' : 'Saved in this chat: '}
          {n.text}
        </small>
      ))}
      {a.offer && <QuoteInvitation key={a.requestId} id={a.requestId} offer={a.offer} />}
      {a.warnings.map((w, i) => (
        <p key={i} className="agent-warn">
          {w}
        </p>
      ))}
      {a.evidence.length > 0 && (
        <>
          <button
            className="ck-sources"
            aria-expanded={!!active}
            onClick={() => (active ? close() : reveal(a.evidence[0].id))}
          >
            {zh ? '研究资料' : 'Sources'} · {a.evidence.length} ↗
          </button>
          {active &&
            host &&
            createPortal(
              <div role="region" aria-label={zh ? '研究资料' : 'Sources'} className="ck-rail" style={{ width }}>
                <div
                  role="separator"
                  tabIndex={0}
                  aria-orientation="vertical"
                  aria-label={zh ? '调整宽度' : 'Resize'}
                  onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)}
                  onPointerMove={(e) => {
                    if (e.currentTarget.hasPointerCapture(e.pointerId))
                      resize(Math.max(285, Math.min(720, host.getBoundingClientRect().right - e.clientX)));
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'ArrowLeft' || e.key === 'ArrowRight')
                      resize(Math.max(285, Math.min(720, width + (e.key === 'ArrowLeft' ? 20 : -20))));
                  }}
                />
                <header>
                  {zh ? '研究资料' : 'Sources'} · {a.evidence.length}
                  <button aria-label={zh ? '关闭' : 'Close'} onClick={close}>
                    ×
                  </button>
                </header>
                <div className="agent-evidence">
                  {a.evidence.map((item, i) => (
                    <details
                      key={item.id}
                      ref={(el) => {
                        if (el) refs.current.set(item.id, el);
                        else refs.current.delete(item.id);
                      }}
                    >
                      <summary>
                        [{i + 1}] {toolLabel(item.name, zh)} · {item.source}
                      </summary>
                      <small>
                        {zh ? '获取时间' : 'Received'} ·{' '}
                        {new Date(item.at).toLocaleString(zh ? 'zh-CN' : 'en-GB', {
                          dateStyle: 'medium',
                          timeStyle: 'long',
                        })}{' '}
                      </small>
                      <EvidenceSummary item={item} zh={zh} />
                      {item.focus && (
                        <small>
                          {formatMarketTime(item.focus.from / 1000)} – {formatMarketTime(item.focus.to / 1000)} ·{' '}
                          {marketTimeZoneLabel}
                        </small>
                      )}
                      {item.focus && (
                        <button type="button" onClick={() => locate(item.focus!)}>
                          {zh ? '定位图表' : 'Locate'}
                        </button>
                      )}
                      <details>
                        <summary>{!item.archive && item.data.startsWith('节选 / Excerpt') ? (zh ? '资料节选 · 无法完整复算' : 'Excerpt · incomplete evidence') : (zh ? '诊断 · 原始资料' : 'Diagnostics · raw data')}</summary>
                        <pre>{item.archive ?? item.data}</pre>
                      </details>
                    </details>
                  ))}
                </div>
              </div>,
              host,
            )}
        </>
      )}
      <details className="agent-foot">
        <summary>
          {zh ? '用量与诊断' : 'Usage & diagnostics'} · {a.calls} {zh ? '次调用' : 'calls'} ·{' '}
          {(a.duration / 1000).toFixed(1)}s{' '}
          {a.transport ? (zh?' · 实扣见账户计算明细':' · See account for charges') : a.cost !== undefined
            ? (zh?' · 模型估算 ¥':' · Model est. ¥') + a.cost.toFixed(4)
            : a.flashCeiling != null
              ? (zh ? ' · 估算上限 ¥' : ' · est. max ¥') + (Math.ceil(a.flashCeiling * 10000) / 10000).toFixed(4)
              : zh
                ? ' · 费用未知'
                : ' · cost unknown'}
        </summary>
        <div>
          {zh ? '输入 / 输出' : 'In / Out'} {a.input ?? '—'} / {a.output ?? '—'} tokens · {a.status}{' '}
          {a.stopReason ?? ''}{' '}
          {a.transport&&<div>{zh?'模型路径':'Model route'} · {a.transport==='direct'?(zh?'研究环境直连':'Direct'):a.transport==='relay'?(zh?'宿主转交':'Relayed'):(zh?'混合':'Mixed')}</div>}
          {a.cachedInput!=null&&a.input!=null&&<div>{zh?'缓存命中 / 未命中':'Cached / uncached'} {a.cachedInput} / {a.input-a.cachedInput} tokens</div>}
          {a.review&&<div>{zh?'团队复核':'Team review'} · {a.review.status} · {a.review.sources} {zh?'份资料，节选':'sources, excerpts'} {a.review.excerpts}</div>}
          {a.firstMs != null && (
            <span>
              {' '}
              · {zh ? '首字' : 'First text'} {(a.firstMs / 1000).toFixed(1)}s
            </span>
          )}
        </div>
        <div>
          {a.reuse ? (zh ? '原快照' : 'Snapshot') + ' · ' : ''}
          {a.market}{' '}
          {a.cutoff &&
            new Date(a.cutoff).toLocaleString(zh ? 'zh-CN' : 'en-GB', {
              dateStyle: 'medium',
              timeStyle: 'long',
            })}
        </div>
      </details>
      {onSelect && a.evidence.length > 0 && (
        <div className="agent-next">
          <button type="button" onClick={() => onSelect(false)}>
            {zh ? '继续研究原快照' : 'Continue with snapshot'}
          </button>
          <button type="button" onClick={() => onSelect(true)}>
            {zh ? '对比现在' : 'Compare now'}
          </button>
        </div>
      )}
    </section>
  );
}
