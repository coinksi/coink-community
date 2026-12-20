import type { useText } from '../language';

const englishMethodNames: Readonly<Record<string, string>> = {
  '缠论': 'Chan Theory',
  '订单流': 'Order Flow',
  'SMT背离': 'SMT Divergence',
  '波浪理论': 'Elliott Wave Theory',
  '威科夫': 'Wyckoff',
  '谐波形态': 'Harmonic Patterns',
  '图表形态学': 'Chart Patterns',
  '裸K分析': 'Price Action',
  '道氏理论': 'Dow Theory',
  '江恩理论': 'Gann Theory',
  '拍卖市场理论': 'Auction Market Theory',
  '市场轮廓': 'Market Profile · TPO',
  '成交量分布': 'Volume Profile',
  '锚定VWAP': 'Anchored VWAP',
  '合约持仓与杠杆结构': 'Open Interest and Leverage',
  '现货与永续基差': 'Spot–Perpetual Basis',
  '波动率与市场状态': 'Volatility Regime',
  '一目均衡表': 'Ichimoku Cloud',
  '海龟与唐奇安': 'Turtle & Donchian Channels',
  '相对强弱与板块轮动': 'Relative Strength & Sector Rotation',
  '期权波动率与偏度': 'Options Volatility & Skew',
  '链上成本与资金行为': 'On-chain Cost & Flows',
};

export function analysisMethodLabel(method: string, text: ReturnType<typeof useText>): string {
  return text(method, Object.hasOwn(englishMethodNames, method) ? englishMethodNames[method] : method);
}
