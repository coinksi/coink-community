import type { Candle, MarketData } from '../shared/types.ts';
import type { MethodStudy } from '../shared/research-methods.ts';
import { readOrderFlowAudit } from '../shared/order-flow-audit.ts';

/** POC ties favor the midpoint, then the lower price. Expand around POC by the
 * heavier adjacent row, including both rows on ties, until coverage reaches 70%. */
export function valueArea(rows: number[], low: number, step: number) {
  const total = rows.reduce((a,b) => a+b, 0);
  if (!rows.length || !Number.isFinite(total) || total <= 0 || step <= 0 || !Number.isFinite(step) || rows.some(n=>n<0)) return;
  const center = (rows.length - 1) / 2;
  let poc = 0;
  for (let i=1; i<rows.length; i++) if (rows[i]>rows[poc] || rows[i]===rows[poc] && Math.abs(i-center)<Math.abs(poc-center)) poc=i;
  let first = poc, last = poc, covered = rows[poc];
  while (covered < total * .7 && (first>0 || last<rows.length-1)) {
    const left = rows[first-1] ?? -1, right = rows[last+1] ?? -1;
    if (left >= right) covered += rows[--first];
    if (right >= left) covered += rows[++last];
  }
  return { val:low+first*step, vah:low+(last+1)*step, poc:low+(poc+.5)*step, covered:covered/total, total };
}
const fmt = (n:number)=>Number(n.toPrecision(8));
export function profileStudy(market: MarketData, bars: Candle[], result: MethodStudy) {
  const volume = result.method==='成交量分布';
  const flow = market.orderFlow;
  const audit = flow?.status==='available' ? readOrderFlowAudit(flow) : undefined;
  const fail = (reason:string) => { result.limitations.push(reason); return result; };
  if (volume && (flow?.status!=='available' || flow.source!==market.source || flow.symbol!==market.symbol || flow.idGapDetected ||
      flow.asOfMs>market.updatedAt*1000 || market.updatedAt*1000-flow.lastTradeMs>30000 ||
      audit?.status!=='available' || audit.audit.scope!=='whole-sample'))
    return fail('需要同源、无断档且可逐笔核对的近期成交；不能从 K 线总量还原逐价分布。');
  const trades = volume && audit?.status==='available' ? audit.audit.trades : [];
  const sample = bars.slice(-48);
  if (!volume && sample.length<48) return fail('至少需要 48 根连续已收盘 K 线。');
  const low = volume ? Math.min(...trades.map(t=>t.price)) : Math.min(...sample.map(b=>b.low));
  const high = volume ? Math.max(...trades.map(t=>t.price)) : Math.max(...sample.map(b=>b.high));
  if (!(high > low)) return fail('当前样本没有可分辨的价格区间。');
  const size = 24, step = (high-low)/size;
  const bucket = (p:number)=>Math.min(size-1,Math.max(0,Math.floor((p-low)/step)));
  const empty = () => new Array<number>(size).fill(0);
  const tpo = (period: Candle[]) => {
    const counts = empty();
    for (const b of period) for (let i=bucket(b.low); i<=bucket(b.high); i++) counts[i]++;
    return valueArea(counts,low,step);
  };
  const rows=empty();
  for(const trade of trades) rows[bucket(trade.price)]+=trade.quantity;
  const current = volume ? valueArea(rows,low,step) : tpo(sample.slice(24));
  if (!current) return fail('无法计算价值区。');
  const {val,vah,poc,covered,total} = current;
  const time = volume ? trades.at(-1)!.timeMs / 1000 : sample.at(-1)!.time;
  result.window.from = volume ? trades[0].timeMs / 1000 : sample[0].time;
  result.window.to = time;
  result.values={val,vah,poc,covered,total,priceStep:step,rows:size};
  result.levels = [{label:'VAL',price:val,time},{label:'POC',price:poc,time},{label:'VAH',price:vah,time}];
  result.evidence.push(`VAL ${fmt(val)} · POC ${fmt(poc)} · VAH ${fmt(vah)}，24 档等宽价格区间，实际覆盖 ${fmt(covered*100)}%。`);
  result.limitations.push('价值区从最大权重档开始，向邻近高权重档扩展至至少 70%，并列两侧同时纳入。POC 为档位中点。');
  if (volume && flow?.status==='available') {
    result.values.records = trades.length;
    result.values.unit = flow.unit;
    result.evidence.push(`逐笔价格归档，${trades.length} 条成交共 ${fmt(total)} ${flow.unit}，只代表此次样本。`);
    result.limitations.push('按成交量加权，不能解释为挂单深度。');
  } else {
    const prior=tpo(sample.slice(0,24));
    if (!prior) return fail('前一窗口不可比较。');
    const migration = val>prior.val && vah>prior.vah ? '上移' : val<prior.val && vah<prior.vah ? '下移' : '交错或持平';
    Object.assign(result.values,{ previousVal:prior.val,previousVah:prior.vah,previousPoc:prior.poc,migration });
    result.evidence.push(`前 24 根 VAL ${fmt(prior.val)}，VAH ${fmt(prior.vah)}，POC ${fmt(prior.poc)}；后 24 根价值区${migration}。`);
    result.limitations.push('每根已收盘 K 线覆盖的每个价档计一次 TPO；时间分布按高低区间估算，不是逐笔成交量。');
    if (result.method==='拍卖市场理论') {
      const recent=sample.slice(-2), latest=recent[1];
      const acceptance=recent.every(b=>b.close>prior.vah)?'上方接受候选':recent.every(b=>b.close<prior.val)?'下方接受候选':undefined;
      const inside=latest.close>=prior.val && latest.close<=prior.vah;
      const rejection=inside && latest.high>prior.vah && latest.low<prior.val?'双向越界，先后未知':inside && latest.high>prior.vah?'上方拒绝候选':inside && latest.low<prior.val?'下方拒绝候选':'未满足接受或拒绝条件';
      const state=acceptance??rejection;
      result.values.state=state;
      result.evidence.push(`最近两次收盘 ${recent.map(b=>fmt(b.close)).join('、')}；末根范围 ${fmt(latest.low)}–${fmt(latest.high)}。相对前一价值区：${state}。`);
      result.limitations.push('连续两次收于同侧区外视为接受候选，末根越界后收回区内视为拒绝候选；不是交易者意图或反转确认。');
    }
  }
  result.status='available';
  return result;
}
