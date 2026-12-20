import { z } from 'zod';

export const PROFESSIONAL_METHODS = [
  '拍卖市场理论', '市场轮廓', '成交量分布', '锚定VWAP', '合约持仓与杠杆结构', '现货与永续基差', '波动率与市场状态',
  '一目均衡表', '海龟与唐奇安',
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
};
export const isProfessionalMethod = (name: string): name is ProfessionalMethod =>
  (PROFESSIONAL_METHODS as readonly string[]).includes(name);
export const methodInputSchema = z.object({ anchorTime: z.number().int().positive().max(1e11).optional() }).strict();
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
