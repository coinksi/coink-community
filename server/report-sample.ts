import {nextCandleTime,isCandleTimeAligned} from '../shared/market-intervals.ts';
import {marketRequestMatches} from '../shared/market-symbol.ts';
import {liveSnapshotIssue} from '../shared/market-time.ts';
import type {Interval,MarketData} from '../shared/types.ts';
import {RuntimeError} from './runtime-error.ts';
import { computeIndicators } from './engine.ts';
import { savedMarketIdentitySchema, savedMarketProvenanceSchema, savedMarketQualitySchema } from '../shared/market-metadata.ts';

const now=()=>Math.floor(Date.now()/1000);
export const parseMarket = async (get: (symbol: string, interval: Interval, limit: number) => Promise<MarketData>, symbol: string, interval: Interval) => {
  const market = await get(symbol, interval, 1000);
  // Use the returned snapshot's capture time. A request started before a bar
  // closes can return after it closes; request-start time would drop that bar.
  const observedThrough = Math.min(market.updatedAt, now());
  return { market, candles: market.candles.filter(c => nextCandleTime(c.time, interval) <= observedThrough) };
};
export function requireClosedMarket(market: MarketData, candles: MarketData['candles'], symbol: string, interval: Interval, minimum: number, allowDemo = false, requireFresh = true) {
  if (!marketRequestMatches(market, symbol) || market.interval !== interval) throw new RuntimeError(502, 'runtime_market_invalid', '行情交易对或周期不匹配。');
  if (market.market && (market.market.type !== 'spot' || market.market.exchange !== market.source || market.market.active === false))
    throw new RuntimeError(502, 'runtime_market_invalid', '行情来源、市场类型或交易状态不一致。');
  if (!allowDemo && (market.isDemo || market.source === 'demo')) throw new RuntimeError(502, 'runtime_market_unavailable', '真实行情不可用，本次未生成行情摘要或策略信号。');
  if (requireFresh) {
    const issue = liveSnapshotIssue({ capturedAt: market.updatedAt, interval, candles: market.candles }, now());
    if (issue) throw new RuntimeError(502, 'runtime_market_stale', issue);
  }
  if (candles.some((c, i) => !Number.isSafeInteger(c.time) || !isCandleTimeAligned(c.time, interval) || i > 0 && c.time !== nextCandleTime(candles[i - 1].time, interval)
    || ![c.open, c.high, c.low, c.close, c.volume].every(Number.isFinite) || c.low <= 0 || c.high < Math.max(c.open, c.close)
    || c.low > Math.min(c.open, c.close) || c.volume < 0))
    throw new RuntimeError(502, 'runtime_market_invalid', '行情存在缺口或无效K线，本次结果不可用。');
  if (candles.length < minimum) throw new RuntimeError(502, 'runtime_history_insufficient', `已收盘K线不足${minimum}根。`);
  if (requireFresh && now() >= nextCandleTime(nextCandleTime(candles.at(-1)!.time, interval), interval) + 30)
    throw new RuntimeError(502, 'runtime_market_stale', '最新已收盘行情滞后，请等待行情恢复后重试。');
}

export function prepareReport(market:MarketData, candles:MarketData['candles'],job:{symbol:string;interval:Interval}){
  requireClosedMarket(market, candles, job.symbol, job.interval, 30);
  const rows = candles.slice(-30), first = rows[0], last = rows.at(-1)!, high = Math.max(...rows.map(x => x.high)), low = Math.min(...rows.map(x => x.low));
  const summary = `${job.symbol} ${job.interval} 公开现货行情观察：最近30根收盘 ${first.close} → ${last.close}（${((last.close/first.close-1)*100).toFixed(2)}%），样本区间最低 ${low}、最高 ${high}。来源：${market.source}。最近收盘时间：${new Date((nextCandleTime(last.time,job.interval)) * 1000).toISOString()}。`;
  const identity = savedMarketIdentitySchema.safeParse(market.market), provenance = savedMarketProvenanceSchema.safeParse(market.provenance), quality = savedMarketQualitySchema.safeParse(market.quality);
  if (!identity.success || !provenance.success || !quality.success || identity.data.exchange !== market.source || identity.data.active === false
    || provenance.data.verification !== 'server-fetched' || !['live','partial'].includes(quality.data.status) || quality.data.mode !== 'live'
    || quality.data.observedAt !== market.updatedAt || provenance.data.fetchedAt !== market.updatedAt)
    throw new RuntimeError(502, 'research_market_identity_missing', '行情缺少一致的市场身份、采集来源或实时状态，未请求模型。');
  if (candles.length < 50) throw new RuntimeError(502, 'research_data_missing', '连续已收盘行情不足50根，未生成 AI 行情研究。');
  const evidenceBars = candles.slice(-120), indicator = computeIndicators(evidenceBars);
  const indicatorDetail = `${identity.data.exchange.toUpperCase()} 现货 ${identity.data.unifiedSymbol}（计价 ${identity.data.quote}）· ${job.interval}；以 A3 的 ${evidenceBars.length} 根已收盘K线计算：EMA20=${indicator.ema20}；EMA50=${indicator.ema50}；RSI14=${indicator.rsi}。指标仅描述这个冻结窗口，不含形成中K线，不代表方向概率。${market.warning ?? ''}`;
  return {snapshotAt:market.updatedAt,evidence:[
    { id: 'A1', label: '最近30根已收盘K线统计', detail: summary },
    { id: 'A2', label: '同一冻结窗口的已收盘指标', detail: indicatorDetail },
    { id: 'A3', label: '冻结市场身份与原始已收盘K线', detail: JSON.stringify({market:identity.data,source:market.source,interval:job.interval,capturedAt:market.updatedAt,provenance:provenance.data,quality:quality.data,candles:evidenceBars}) },
  ]};
}
