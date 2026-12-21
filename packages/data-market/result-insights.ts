import { formatValue, isRow, label, type readResult, type Row } from './result-reader.ts';

type Text = (zh: string, en: string) => string;
type Result = ReturnType<typeof readResult>;

// Do not round price strings or infer a currency, a return or a percentage.
function numeric(value: unknown): value is number | string {
  return typeof value === 'number' ? Number.isFinite(value)
    : typeof value === 'string' && /^-?\d+(?:\.\d+)?(?:e[+-]?\d+)?$/i.test(value);
}
function market(row: Row) {
  const name = row.symbol ?? (isRow(row.market) ? row.market.symbol : row.market) ?? row.asset;
  return typeof name === 'string' && name.length <= 80 ? name : '';
}
function observation(row: Row) {
  const time = row.timestamp ?? row.time ?? row.date;
  if (numeric(time) && /^\d{10}(?:\d{3})?$/.test(String(time))) {
    return Number(time) * (String(time).length === 10 ? 1000 : 1);
  }
  if (typeof time === 'string' && /^\d{4}-\d\d-\d\d(?:T.+(?:Z|[+-]\d\d:\d\d))?$/.test(time)) {
    return Date.parse(time);
  }
  return NaN;
}

function sameInstrument(a: Row, b: Row) {
  const dimensions = ['symbol','pair','asset','exchange','venue','marketId','marketType','type','contract',
    'base','quote','currency','unit','interval','source','metric','side','chain'];
  if (!dimensions.every(k => a[k] === b[k])) return false;
  const left = a.market, right = b.market;
  return isRow(left) && isRow(right) ? dimensions.every(k => left[k] === right[k]) : left === right;
}

const measures = ['price', 'markPrice', 'mark_price', 'close', 'openInterest', 'open_interest',
  'fundingRate', 'funding_rate', 'netInflow', 'net_inflow', 'volume', 'value'];

/** Only summarize facts present in the preview. Never interpret row order as time or rank. */
export function resultInsight({ radar, rows }: Result, t: Text): string {
  if (!rows.length) return '';
  if (radar) {
    const first = rows.find(row => row.rank === 1 || row.rank === '1');
    const row = first ?? rows[0];
    const subject = market(row);
    if (!subject) return '';
    const facts = [first ? t('榜单第 1 名：', 'Ranked first: ') + subject : subject];
    if (typeof row.bias === 'string' && ['bullish','bearish','neutral'].includes(row.bias.toLowerCase())) facts.push(formatValue('bias', row.bias, t));
    const metrics = ['directionScore', 'markPrice', 'oiRank'];
    for (const key of metrics) if (numeric(row[key])) facts.push(label(key,t) + ' ' + row[key]);
    const counts = [row.bullishCount, row.bearishCount, row.neutralCount];
    if (counts.every(n => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0)) {
      const [up, down, flat] = counts;
      facts.push(t('因子中 ' + up + ' 项偏多、' + down + ' 项偏空、' + flat + ' 项中性',
        'Factors: ' + up + ' bullish, ' + down + ' bearish, ' + flat + ' neutral'));
    }
    return facts.join(' · ');
  }
  const sample = rows[0];
  const prefix = rows.length > 1 ? t('首条记录：', 'First record: ') : '';
  const instrument = market(sample);
  const identity = instrument ? instrument + ' · ' : '';
  if (['open','high','low','close'].every(k => numeric(sample[k]))) {
    return prefix + identity + t('开盘 ', 'Open ') + sample.open + t('，收盘 ', ', close ') + sample.close +
      t('，最低 ', ', low ') + sample.low + t('，最高 ', ', high ') + sample.high;
  }
  if (numeric(sample.longLiquidation) && numeric(sample.shortLiquidation)) {
    return prefix + identity + t('多头强平 ', 'Long liquidations ') + sample.longLiquidation +
      t('，空头强平 ', ', short liquidations ') + sample.shortLiquidation;
  }
  const key = measures.find(name => numeric(sample[name]));
  if (!key) {
    const symbols = [...new Set(rows.map(market).filter(Boolean))];
    if (symbols.length) return t('涉及市场：', 'Markets: ') + symbols.slice(0, 4).join(' / ') + (symbols.length > 4 ? ' …' : '');
    const text = sample.value;
    if (typeof text === 'string' && text.length <= 180 && rows.length === 1) return text;
    const facts = Object.entries(sample).filter(([name, value]) =>
      label(name,t) !== name && (typeof value === 'string' && value.length < 80 || typeof value === 'number' || typeof value === 'boolean'));
    if (!facts.length) return t('暂不确定这些字段的业务含义，已保留供应商原名。',
      'Field meanings are not confirmed. Original provider names are shown.');
    return (rows.length > 1 ? t('首条记录：','First record: ') : '') +
      facts.slice(0,3).map(([name,value]) => label(name,t) + ' ' + formatValue(name,value,t)).join(' · ');
  }
  const caption = identity + label(key, t);
  const unit = typeof sample.unit === 'string' ? ' ' + sample.unit : '';
  // Only compare unambiguous observations of the same market and unit.
  const times = rows.map(observation);
  if (instrument && rows.length > 1 && times.every(Number.isFinite) && new Set(times).size === rows.length &&
      rows.every(r => numeric(r[key]) && market(r) === instrument && sameInstrument(r, sample))) {
    const start = rows[times.indexOf(Math.min(...times))][key];
    const end = rows[times.indexOf(Math.max(...times))][key];
    return caption + t('：预览中最早为 ', ': earliest in preview ') + start + unit + t('，最新为 ', ', latest ') + end + unit;
  }
  return prefix + caption + ' ' + sample[key] + unit;
}
const labels: Record<string, string> = {
  start: '开始日期',
  from: '起始时间',
  to: '截止时间',
  window: '时间粒度',
  format: '格式',
  miner: '矿工',
  asset: '资产',
  ticker: '代码',
  tickers: '代码列表',
  symbols: '币种列表',
  address: '地址',
  chain: '网络',
  timestamp: '时间戳',
  period: '周期',
  source: '来源',
  base: '基础币',
  quote: '计价币',
  type: '类型',
  side: '方向',
  sortBy: '排序字段',
  sortType: '排序方向',
  pageSize: '每页数量',
  exchanges: '交易所列表',
  market: '市场',
  token: '代币',
  venue: '市场',
  startTimeMs: '开始时间',
  cursor: '游标',
  end: '结束日期',
  country: '国家',
  region: '地区',
  order: '排序',
  pair: '交易对',
  direction: '方向',
  amount: '数量',
  keyword: '关键词',
  days: '天数',
  contract: '合约',
  from_exchange: '来源交易所',
  to_exchange: '目标交易所',
  from_miner: '来源矿工',
  to_miner: '目标矿工',
  asset_class: '资产类别',
  category: '类别',
  q: '搜索',
  granularity: '粒度',
  unit: '单位',
  metric: '指标',
  event_id: '事件编号',
  BarStart: '起始时间',
  BarEnd: '结束时间',
  BarStartRequired: '起始时间',
  BarInterval: '周期',
  BarOrder: '排序',
  prompt: '提示词',
  max_tokens: '最大输出 Token',
  input: '输入文本',
  query: '关键词',
  contract_address: '合约地址',
  page: '页码',
  page_size: '每页数量',
  project_id: '项目 ID',
  startTime: '起始时间（毫秒）',
  limit: '数量上限',
  'K-Line': 'K 线',
  Liquidation: '爆仓',
  Indicators: '指标',
  'Funding Rate': '资金费率',
  'Order Book': '订单簿',
  'Open Interest': '持仓量',
  'Long/Short': '多空比',
  'Order Flow': '订单流',
  'Fund Flow': '资金流',
  'Market Orders': '市价单',
  'Large Trades': '大额成交',
  News: '新闻',
  Rankings: '排行榜',
  'Coin Info': '币种',
  symbol: '交易对',
  exchange: '交易所',
  interval: '周期',
  size: '数量',
  endTime: '截止时间（毫秒）',
  productType: '市场类型',
  baseCoin: '币种',
  exchangeType: '交易所类型',
};

export function fieldCaption(key: string, keys: string[], zh: boolean) {
  if (!zh) return key;
  const translate = (name: string) => Object.hasOwn(labels, name) ? labels[name] : Object.hasOwn(labels, name.toLowerCase()) ? labels[name.toLowerCase()] : name;
  const name = translate(key);
  const ambiguous = keys.some((other) => other !== key && translate(other) === name);
  return ambiguous ? `${name} (${key})` : name;
}

export function formatParameters(raw: unknown, t: Text): string {
  let params = raw;
  if (typeof raw === 'string') {
    try { params = JSON.parse(raw); } catch { return raw; }
  }
  if (!isRow(params)) return String(raw ?? '');
  const keys = Object.keys(params);
  if (!keys.length) return t('无额外参数', 'No additional parameters');
  const zh = t('zh', 'en') === 'zh';
  return keys.map(key => {
    const name = fieldCaption(key, keys, zh);
    const v = params[key];
    const text = typeof v === 'object' && v !== null ? JSON.stringify(v) : String(v ?? '—');
    return (name === key ? label(key,t) : name) + t('：', ': ') + text;
  }).join(' · ');
}
