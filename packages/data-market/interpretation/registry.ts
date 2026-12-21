import manifest from './manifest.json' with {type:'json'};
import type { EndpointInterpretationRule, ProviderResponseSchema, FieldDefinition } from './types.ts';
import { label } from '../result-reader.ts';
import { supplemental } from './supplemental.ts';

const providers = {
  vergex: () => import('./providers/vergex.json'), nofxos: () => import('./providers/nofxos.json'),
  sifting: () => import('./providers/sifting.json'), coinank: () => import('./providers/coinank.json'),
  cryptoquant: () => import('./providers/cryptoquant.json'), 'financial-data': () => import('./providers/financial-data.json'),
};
type Language = 'zh'|'en';
const zhTerms:Record<string,string> = {
  status:'处理状态',code:'状态码',message:'供应商信息',result:'查询结果',data:'数据',window:'统计窗口',
  datetime:'数据时间',blockheight:'区块高度',reserve:'储备量',reserve_usd:'储备美元价值',
  inflow_total:'总流入量',inflow_mean:'平均每笔流入',inflow_top10:'最大十笔流入总量',
  outflow_total:'总流出量',outflow_mean:'平均每笔流出',outflow_top10:'最大十笔流出总量',
  netflow_total:'净流量',market_cap:'市值',realized_cap:'已实现市值',transactions_count_total:'交易总笔数',
  addresses_count_active:'活跃地址数',transactions_count_inflow:'流入交易笔数',transactions_count_outflow:'流出交易笔数',
  addresses_count_inflow:'流入地址数',addresses_count_outflow:'流出地址数',supply_total:'供应总量',
  price_usd:'美元价格',quote_volume:'计价资产成交量',volume_usd:'美元成交额',asset_class:'资产类别',
  base:'基础资产',quote:'计价资产',liquidation:'清算',mark_price:'标记价格',meta:'元数据',
  ts:'时间戳',success:'请求状态',details:'明细',exchangeName:'交易所',lastPrice:'最新价格',
  realizedRate:'已结算费率',baseCoin:'基础币',quoteCoin:'计价币',ticker:'证券代码',
  mvrv:'市值与已实现市值比',sopr:'已花费输出利润率',realized_price:'已实现价格',
  apparent_demand:'30 日表观需求',apparent_demand_1y:'1 年表观需求',estimated_leverage_ratio:'估算杠杆率',
  o:'开盘价',h:'最高价',l:'最低价',c:'收盘价',v:'成交量',t:'时间',p:'成交价',P:'成交规模',s:'交易代码',
};
const concepts:Record<string,string> = {
  'netflow':'统计窗口内流入量减去流出量；正数表示净流入，负数表示净流出。',
  'inflow':'统计窗口内转入目标实体的资产数量。总量、每笔均值与最大十笔合计是不同指标。',
  'outflow':'统计窗口内从目标实体转出的资产数量，按供应商标记的地址范围统计。',
  'reserve':'统计时点由目标实体相关地址持有的余额，和期间净流量分开计算。',
  'mvrv':'市场总市值除以已实现市值，结果为比值，不是涨跌百分比。',
  'bitcoin-mvrv-z-score':'MVRV 与其历史均值的差异，以标准差为单位。',
  'bitcoin-apparent-demand':'以一年以上未移动的比特币供应变化和每日区块奖励为基础，分别统计 30 日与一年滚动需求。',
  'sopr-ratio':'长期持有者 SOPR 除以短期持有者 SOPR。',
  'sopr':'已花费输出在花费时的价值与创建时的价值之比。',
  'exchange-whale-ratio':'流入交易所的最大十笔金额之和占总流入金额的比例。',
  'estimated-leverage-ratio':'按供应商口径比较交易所未平仓量与储备量。该比值不是单个账户的杠杆倍数。',
  'nvt':'网络价值与链上转移量之比，分子和分母必须采用相同计价口径。',
  'funding-rates':'永续合约的资金费率，按返回的交易所及时间窗口区分，不作年化换算。',
  'open-interest':'统计时点仍未平仓的合约规模，不表示净多头或净空头。',
  'ohlcv':'每个统计窗口的开盘、最高、最低、收盘价格及成交量。',
};
const own = <T>(map:Record<string,T>, k:string):T|undefined => Object.hasOwn(map,k)?map[k]:undefined;
export async function loadRule(id?:string, lang:Language='zh'):Promise<EndpointInterpretationRule|undefined>{
  const index=id && own<string[]>(manifest,id);
  if(!id || !index)return;
  const [provider,path]=index;
  const file=await providers[provider as keyof typeof providers]();
  const record=(file.default as unknown as Record<string,ProviderResponseSchema>)[id];
  if(!record)return;
  const zh=lang==='zh';
  const concept=provider==='cryptoquant' && own(concepts,path.split('/').at(-1)!);
  const detail=zh && (record.zh || concept) || record.definition;
  const title=zh && record.zh ? record.zh.split('：')[0] : record.name;
  const scoped=!!Object.keys(record.fields).length || !!supplemental[id];
  const status=record.demo ? (zh?'官方演示，实盘结构待核实':'Demo only; production schema unconfirmed') : scoped ?
    (zh?'按字段核实，未确认项保留原值':'Checked per field; unconfirmed values retained') :
    (zh?'官方只提供了接口说明，字段待核实':'Endpoint description only; fields unconfirmed');
  return {...record,provider,path,title,id,description:detail===title?'':detail,status};
}

export function normalized(path:string[]){
  return path.map(k=>/^\d+$/.test(k)?'*':k.replaceAll('.','%2E')).join('.');
}
export function compatible(field:FieldDefinition|undefined,value:unknown){
  if(!field || value==null)return true;
  return field.type.split('|').some(type=>{
    if(type==='unknown')return true;
    if(type==='integer'||type==='number')return (typeof value==='number'||typeof value==='string') &&
      (type==='integer'?/^-?\d+$/:/^-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?$/).test(String(value));
    if(type==='array')return Array.isArray(value);
    return typeof value===type && !Array.isArray(value);
  });
}
// These labels supplement the original definition. Scope distribution fields by
// route: the same band can denote volume, counts, price or realized value.
const bands: Record<string,string> = {
  'v17-283':'按存续天数加权的币龄分布', 'v17-289':'未花费输出供应量',
  'v17-290':'按创建时价格计量的未花费输出价值', 'v17-291':'未花费输出个数',
  'v17-292':'已花费输出总额', 'v17-293':'未花费输出供应量',
  'v17-294':'按创建时价格计量的未花费输出价值', 'v17-295':'未花费输出个数',
  'v17-296':'已花费输出总额', 'v17-303':'未花费输出已实现价格',
  'v17-309':'转入交易所的已花费输出总额', 'v17-310':'转入交易所的已花费输出总额',
};
function rangeLabel(id:string,name:string,definition:string){
  const metric=own(bands,id);
  if(!metric || !name.startsWith('range_'))return;
  // Read decimal boundaries from the documentation, never the encoded key.
  const amount=definition.match(/balance (between [$.0-9Mk]+ and [$.0-9Mk]+|over [$.0-9Mk]+)/i)?.[1];
  const age=definition.match(/(?:ages |alive time is )(between |over |less than |more than )([\d ]+(?:day|week|month|year)s?(?: (?:to|and less than) \d+ (?:day|week|month|year)s?)?)/i);
  const band=amount?'余额 '+amount.replace(/\.$/,'').replace('between ','').replace(' and ','–').replace('over ','超过 '):
    age?'币龄 '+(age[1]==='between '?'':age[1]==='less than '?'小于 ':'超过 ')+age[2].replace(/ days?/g,'天').replace(/ weeks?/g,'周').replace(/ months?/g,'个月').replace(/ years?/g,'年').replace(' to ','–').replace(' and less than ','且小于 '):'';
  if (band) return band+' · '+metric+(name.endsWith('_percent')?'占比':'');
}
const metricNotes: Record<string,string> = {
  netflow_total:'本窗口流入总量减去流出总量。',datetime:'按供应商的 UTC 时间标记。',blockheight:'该笔观测对应的区块高度。',
  inflow_top10:'本窗口金额最大的十笔流入之和。',outflow_top10:'本窗口金额最大的十笔流出之和。',
  inflow_mean:'每笔流入的平均数量。',outflow_mean:'每笔流出的平均数量。',
  taker_buy_ratio:'主动买入量占主动买卖总量的比例。',taker_sell_ratio:'主动卖出量占主动买卖总量的比例。',
  taker_buy_sell_ratio:'主动买入量除以主动卖出量。',fees_reward_percent:'手续费占总区块奖励的比例，原值范围 0 到 1。',
  funding_rates:'指定交易所、期间的资金费率，单位为百分比，不作年化换算。',
  fees_transaction_mean:'每笔交易的平均费用，按原生资产计。',fees_transaction_median:'每笔交易费用的中位数，按原生资产计。',
};
const bars:Record<string,[string,string]>={
  stocks:['整股成交量','Whole shares traded'],crypto:['基础资产成交量，允许小数','Volume in units of the base asset'],
  forex:['可比来源成交量的平均值；没有数据时也可能为 0。','Mean of comparable volumes; 0 may indicate unavailable data.'],
  commodities:['可比来源成交量的平均值','Average across comparable sources'],dex:['实际兑换的基础资产数量','Base asset volume swapped'],
};
function sift(path:string,name:string,zh:boolean){
  const group=own(bars,path.split('/')[3]);
  if(path.startsWith('/v1/hist/') && path.endsWith('/bars') && group){
    if(name==='v')return group[zh?0:1];
    if(name==='t')return zh?'该交易时段的起始时间，Unix 毫秒。':'Start of this bar in Unix milliseconds.';
    const prices:Record<string,string>={o:'开盘价',h:'最高成交价',l:'最低成交价',c:'收盘价'};
    if(own(prices,name))return zh?'该时段的'+prices[name]:({o:'Open',h:'High',l:'Low',c:'Close'} as Record<string,string>)[name]+' for this bar';
  }
  if(path.startsWith('/v1/last/trade/') && zh)return own({s:'交易代码',t:'行情引擎生成价格时的 Unix 毫秒时间。',p:'最近成交的价格。',P:'最近一笔的成交数量。'},name);
}
export function describeField(rule:EndpointInterpretationRule|undefined,path:string[],value:unknown,lang:Language){
  const zh=lang==='zh',key=normalized(path),name=path.at(-1)||'';
  const def=rule && own(rule.fields,key);
  const extra=rule && supplemental[rule.id];
  const note=extra && (own(extra,key)??own(extra,key.startsWith('data.')?key.slice(5):'data.'+key));
  const fits=compatible(def,value);
  const unknownEnum=def?.enum && value!=null && !def.enum.some(v=>String(v)===String(value));
  const known=!!def && !rule?.demo && fits;
  let title=label(name,(a,b)=>zh?a:b);
  let description='',unit:string|undefined,display:string|undefined;
  if(known && zh && own(zhTerms,name) && (name.length>1 || rule?.provider==='sifting' && sift(rule.path,name,true)))title=zhTerms[name];
  if(known){
    description=def.definition||'';
    unit=def.unit;
    if(rule?.provider==='sifting')description=sift(rule.path,name,zh)||description;
    if(zh && rule?.provider==='coinank' && /^[\p{Script=Han}0-9A-Za-z%（）() ]{2,14}$/u.test(description) && /[\p{Script=Han}]/u.test(description))title=description;
    if(rule?.provider==='cryptoquant' && def.definition){
      const contradiction=name==='inflow_top10' && description.includes('flowing out') ||
        /^v17-43[4-7]$/.test(rule.id) && /^range_\d+_to_/.test(name);
      if(contradiction)return {label:name,description:(zh?'官方字段名与方向或区间说明有冲突，暂不解读。':'Conflicting direction or band definition. ')+description,unit:undefined,display:undefined,verified:false};
      if(zh){
        const band=rangeLabel(rule.id,name,description);
        const explanation=band || own(metricNotes,name);
        if(band)title=band;
        if(explanation)description=explanation+' '+description;
      }
    }
  }
  if(note && fits){description=note[lang];unit=note.unit||unit;}
  const verified=!!description && fits && !unknownEnum && (!note || !('verified' in note) || note.verified!==false);
  if(!fits || unknownEnum){description=zh?'格式或枚举与公开说明不一致，显示原值。':'Unexpected format or enum. Original value retained.';unit=undefined;display=String(value);}
  else if(!description)description=zh?'此字段的业务口径尚未核实，保留原始值。':'No verified business definition; original value retained.';
  if(known && def.enum?.length)description+=' · '+(zh?'可选值：':'Values: ')+def.enum.join(' / ');
  if(verified && /^\d{13}$/.test(String(value)) && (unit==='ms'||/毫秒|millisecond/i.test(description)) && /time|stamp|asOf|^t$|^ts$|At$/i.test(name)){
    display=new Date(Number(value)).toLocaleString(zh?'zh-CN':'en',{timeZoneName:'short',fractionalSecondDigits:3,year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit'});
  }
  return {label:title,description,unit,display,verified:!!verified};
}
