// Presentation only: never replace the licensed payload or the narrower AI sample.
export type Row = Record<string, unknown>;
type Text = (zh: string, en: string) => string;
const containers = ['items', 'rows', 'list', 'records', 'results', 'data', 'result', 'payload'];
export const isRow = (value: unknown): value is Row =>
  !!value && typeof value === 'object' && !Array.isArray(value);

// Map only fields with a known meaning. In particular, prices are not necessarily
// USD and a ratio isn't necessarily quoted as a percentage.
const fields: Record<string, [string, string]> = {
  market: ['市场', 'Market'], symbol: ['交易对', 'Symbol'], asset: ['资产', 'Asset'],
  exchange: ['交易所', 'Exchange'], source: ['来源', 'Source'], unit: ['单位', 'Unit'],
  currency: ['币种', 'Currency'], price: ['价格', 'Price'], markPrice: ['标记价格', 'Mark price'],
  volume: ['成交量', 'Volume'], open: ['开盘', 'Open'], close: ['收盘', 'Close'],
  low: ['最低', 'Low'], high: ['最高', 'High'], value: ['数值', 'Value'],
  time: ['时间', 'Time'], date: ['日期', 'Date'], timestamp: ['时间', 'Timestamp'],
  asOf: ['数据截至', 'As of'], rank: ['排名', 'Rank'], oiRank: ['持仓量排名', 'OI rank'],
  fundingRate: ['资金费率', 'Funding rate'], openInterest: ['持仓量', 'Open interest'],
  band: ['分组范围', 'Band'], universeSize: ['覆盖市场数', 'Universe size'], rankBy: ['排名依据', 'Ranked by'],
  oi: ['持仓量 (OI)', 'Open interest (OI)'], OI: ['持仓量 (OI)', 'Open interest (OI)'],
  directionScore: ['方向分数', 'Direction score'], bias: ['方向', 'Bias'],
  factorDirections: ['因子方向', 'Factor directions'], factorAsOf: ['因子时间', 'Factor time'],
  bullishCount: ['偏多数量', 'Bullish count'], bearishCount: ['偏空数量', 'Bearish count'],
  neutralCount: ['中性数量', 'Neutral count'], marketType: ['市场类型', 'Market type'],
  marketId: ['市场编号', 'Market ID'], netInflow: ['净流入', 'Net inflow'],
  inflow: ['流入', 'Inflow'], outflow: ['流出', 'Outflow'],
};
const camel = (s: string) => s.replace(/_([a-z])/g, (_, c: string) => c.toUpperCase());
export function label(key: string, t: Text) {
  const name = camel(key);
  return Object.hasOwn(fields, name) ? t(...fields[name]) : key;
}

export function formatValue(key: string, value: unknown, t: Text): string {
  if (value == null) return '—';
  if (typeof value === 'boolean') return value ? t('是', 'Yes') : t('否', 'No');
  if (camel(key) === 'rankBy' && typeof value === 'string') return label(value, t);
  if (key === 'bias' || key === 'factorDirections' || key === 'direction') {
    const side = String(value).toLowerCase();
    if (side === 'bullish') return t('偏多', 'Bullish');
    if (side === 'bearish') return t('偏空', 'Bearish');
    if (side === 'neutral') return t('中性', 'Neutral');
  }
  if (['time','timestamp','asOf','factorAsOf'].includes(camel(key)) && /^\d{10}(?:\d{3})?$/.test(String(value))) {
    const n = Number(value);
    return new Date(n < 1e10 ? n * 1000 : n).toISOString().slice(0, 19).replace('T',' ') + ' UTC';
  }
  return String(value);
}

export function readResult(value: unknown, route?: string) {
  let data = value;
  const metadata: [string, unknown][] = [];
  for (let depth = 0; depth < 6 && isRow(data); depth++) {
    const node = data;
    const key = containers.find(k => Array.isArray(node[k])) ?? containers.find(k => isRow(node[k]));
    if (!key) break;
    metadata.push(...Object.entries(node).filter(([k]) => k !== key).slice(0, 16));
    data = node[key];
  }
  const list = Array.isArray(data) ? data : data == null ? [] : [data];
  const names = metadata.find(([key]) => key === 'columns')?.[1];
  const headers = Array.isArray(names) && names.every(x => typeof x === 'string' && x.trim()) &&
    new Set(names).size === names.length ? names : [];
  const rows: Row[] = list.slice(0, 250).map(row => {
    if (isRow(row)) return row;
    if (!Array.isArray(row)) return { value: row };
    return Object.fromEntries(row.map((cell, i) => [headers.length === row.length ? headers[i] : '#' + (i + 1), cell]));
  });
  const all = new Set(rows.flatMap(row => Object.keys(row)));
  const radar = route ? route === 'v17-0' || route === 'v17-1'
    : all.has('directionScore') && all.has('factorDirections') && all.has('bias');
  const priority = radar
    ? ['market','symbol','bias','directionScore','markPrice','rank','oiRank','bullishCount','bearishCount','neutralCount','factorDirections']
    : ['symbol','market','asset','time','timestamp','date'];
  const keys = [...new Set([...priority.filter(k => all.has(k)), ...all])].slice(0, 20);
  return { rows, keys, metadata, total: list.length, columns: all.size, radar };
}

export function describe(result: ReturnType<typeof readResult>, t: Text): string {
  const { rows, total, radar } = result;
  if (!total) return t('供应商返回 0 条记录。', 'The provider returned no records.');
  const lead = total === rows.length ? t('共 ' + total + ' 条记录', total + ' records')
    : t('共 ' + total + ' 条，以下仅统计前 ' + rows.length + ' 条', total + ' records · first ' + rows.length + ' summarized');
  if (!radar) return lead;
  const counts = ['bullish','bearish','neutral'].map(key => rows.filter(row =>
    typeof row.bias === 'string' && row.bias.toLowerCase() === key,
  ).length);
  const other = rows.length - counts.reduce((a, b) => a + b, 0);
  if (other === rows.length) return lead;
  return lead + t('：偏多 ' + counts[0] + '，偏空 ' + counts[1] + '，中性 ' + counts[2],
    ': ' + counts[0] + ' bullish, ' + counts[1] + ' bearish, ' + counts[2] + ' neutral') +
    (other ? t('，其他或未标明 ' + other, ', ' + other + ' other or missing') : '');
}
