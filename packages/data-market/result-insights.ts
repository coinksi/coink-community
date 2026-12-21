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
  const subject = market(sample);
  const caption = (subject ? subject + ' · ' : '') + label(key, t);
  const unit = typeof sample.unit === 'string' ? ' ' + sample.unit : '';
  // Only compare unambiguous observations of the same market and unit.
  const times = rows.map(observation);
  if (subject && rows.length > 1 && times.every(Number.isFinite) && new Set(times).size === rows.length &&
      rows.every(r => numeric(r[key]) && market(r) === subject && r.unit === sample.unit &&
        r.exchange === sample.exchange && r.currency === sample.currency && r.interval === sample.interval &&
        r.source === sample.source && r.metric === sample.metric && r.marketType === sample.marketType &&
        r.marketId === sample.marketId && (!isRow(r.market) ? r.market === sample.market :
          isRow(sample.market) && r.market.marketId === sample.market.marketId && r.market.marketType === sample.market.marketType))) {
    const start = rows[times.indexOf(Math.min(...times))][key];
    const end = rows[times.indexOf(Math.max(...times))][key];
    return caption + t('：预览中最早为 ', ': earliest in preview ') + start + unit + t('，最新为 ', ', latest ') + end + unit;
  }
  return (rows.length > 1 ? t('首条记录：', 'First record: ') : '') + caption + ' ' + sample[key] + unit;
}
