import { z } from 'zod';

export const PROFESSIONAL_METHODS = [
  '拍卖市场理论', '市场轮廓', '成交量分布', '锚定VWAP', '合约持仓与杠杆结构', '现货与永续基差', '波动率与市场状态',
  '一目均衡表', '海龟与唐奇安',
  '相对强弱与板块轮动',
  '期权波动率与偏度',
  '链上成本与资金行为',
] as const;
export type ProfessionalMethod = typeof PROFESSIONAL_METHODS[number];
export const researchRequirements: Record<ProfessionalMethod, string> = {
  拍卖市场理论: '连续已收盘 K 线：前 24 根价值区及后续 24 根的接受/拒绝证据',
  市场轮廓: '两个相邻的 24 根已收盘 K 线窗口；以每根 K 线为一个 TPO 时段',
  成交量分布: '同一市场且连续可追溯的主动成交样本，不按蜡烛高低价摊配成交量',
  锚定VWAP: '有成交量的连续已收盘 K 线，可指定 anchorTime（UTC 秒）',
  合约持仓与杠杆结构: '同品种 USDT 永续的持仓量和资金费率，不能据此反推账户杠杆倍数',
  现货与永续基差: '同一交易所、同一标的的 USDT 现货最新价与永续标记价，时差不超过 30 秒',
  波动率与市场状态: '相邻两个 20 期已收盘对数收益窗口，不年化',
  一目均衡表: '连续 78 根已收盘 K 线；9/26/52 周期，当前云层使用 26 期前计算值',
  海龟与唐奇安: '连续 56 根已收盘 K 线；使用末根之前的 10/20/55 期通道',
  相对强弱与板块轮动: 'benchmark 及可选 peers：相同报价币、周期、按开盘 UTC 秒对齐的 21 根已收盘价；比较相邻两个 10 期收益',
  期权波动率与偏度: 'options：同标的、同到期、24 小时内同一快照；IV 按小数输入，买权 Delta +0.20 至 +0.30，卖权 −0.30 至 −0.20',
  链上成本与资金行为: 'chain：同资产、同报价币、等间隔且按时间升序的已实现价格及流入/流出量（基础币），至少两条',
};
export const isProfessionalMethod = (name: string): name is ProfessionalMethod =>
  (PROFESSIONAL_METHODS as readonly string[]).includes(name);
const source = z.string().trim().min(1).max(100).regex(/^[^\r\n\t]+$/);
const asset = z.string().trim().min(1).max(28).regex(/^[\p{L}\p{N}]+$/u);
const price = z.number().positive().max(1e30);
const seconds = z.number().int().positive().max(1e11);
const millis = z.number().int().positive().max(1e14);
const quantity = z.number().nonnegative().max(1e30);
const chainSeries = z.object({asset,source,quote:asset,rows:z.array(z.object({timeMs:millis,
  realizedPrice:price,inflow:quantity,outflow:quantity}).strict()).min(2).max(500)}).strict();
const optionChain = z.object({base:asset,source,observedAtMs:millis,expiryMs:millis,
  points:z.array(z.object({type:z.enum(['call','put']),strike:price,delta:z.number().min(-1).max(1),
    iv:z.number().positive().max(10).describe('IV in decimal units, e.g. 0.60 for 60%')}).strict()).min(2).max(1000)}).strict();
const comparison = z.object({symbol:z.string().min(1).max(50).regex(/^[\p{L}\p{N}]+(?:\/[\p{L}\p{N}]+)?$/u),quote:asset,
  interval:z.string().min(1).max(10),closes:z.array(z.tuple([seconds,price])).min(21).max(500),source}).strict();
export const methodInputSchema = z.object({
  anchorTime:seconds.optional(),benchmark:comparison.optional(),peers:z.array(comparison).max(32).optional(),
  options:optionChain.optional(),
  chain:chainSeries.optional(),
}).strict();
export type ExternalMethodInput = z.infer<typeof methodInputSchema>;
export type StudyLevel = { label: string; price: number; time: number };
export type MethodStudy = {
  method: string;
  status: 'available' | 'partial' | 'unavailable';
  window: { symbol: string; source: string; interval: string; from: number; to: number; capturedAt: number };
  values: Record<string, number | string | boolean | null>;
  evidence: string[];
  limitations: string[];
  levels: StudyLevel[];
};
