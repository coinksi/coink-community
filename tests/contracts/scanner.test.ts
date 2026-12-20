import assert from 'node:assert/strict';
import test from 'node:test';
import {formula} from '../../packages/terminal/scanner/formula.ts';
import {breadth, matches, observe, sectorStrength, type Rule} from '../../packages/terminal/scanner/engine.ts';
import {snapshot,scan} from '../../packages/terminal/scanner/source.ts';

const now=Date.UTC(2026,0,1);
const ticker={closeTime:now,symbol:'BTCUSDT',lastPrice:'105',highPrice:'115',lowPrice:'95',openPrice:'100',quoteVolume:'3600'};
const quotes=snapshot({'binance:spot':[ticker], 'binance:perpetual':[{...ticker,lastPrice:'107'}],
  'binance:funding':[{symbol:ticker.symbol,lastFundingRate:'0.0001',time:now,nextFundingTime:now+3600000}],
  'bybit:perpetual':{retCode:0,time:now,result:{list:[{symbol:ticker.symbol,lastPrice:'95',highPrice24h:'116',lowPrice24h:'93',prevPrice24h:'100',turnover24h:'3600',fundingRate:'-0.0002',fundingIntervalHour:'4',nextFundingTime:now+300000}]}},
},now).quotes;

test('distinct venues, real funding periods, and no cross-venue spot substitution',()=>{
  const [spot,perp,other]=quotes;
  assert.equal(quotes.length,3);
  assert.equal(spot.funding,undefined);
  assert.equal(perp.hours,undefined);
  assert.equal(perp.funding,0.01);
  assert.equal(other.hours,4);
  assert.equal(other.funding,-0.02);
  assert.equal(other.basis,undefined);
  assert.ok(Math.abs(perp.basis!-1.9047619)<1e-6);
  assert.equal(snapshot({'binance:spot':[ticker]},now+200000).quotes.length,0);
});
test('restricted arithmetic, missing fields, invalid input, and zero denominators',()=>{
  assert.equal(formula('(price-low)/(high-low)*100')(quotes[0]),50);
  assert.equal(formula('max(3, 2 * abs(-4)) + min(7,4) - 2')(quotes[0]),10);
  assert.equal(formula('funding + 1')(quotes[0]),undefined);
  assert.equal(formula('5/(price-price)')(quotes[0]),undefined);
  for(const invalid of ['1+', 'Math.abs(2)', 'open*', 'max(4)', '1 2','abs()'])assert.throws(()=>formula(invalid));
});
test('missing data cannot fire ALL; ANY can match a real independent condition',()=>{
  const rule:Rule={key:quotes[0].key,expression:'price-low',mode:'all',conditions:[
    {field:'price',op:'>=',threshold:104},{field:'custom',op:'>=',threshold:8},
  ]};
  const first=observe(rule,quotes[0],now);
  assert.equal(first?.fired,false);
  const below=observe(rule,{...quotes[0],observed:now+50000,price:101},now+50000,first?.sample);
  const crossed=observe(rule,{...quotes[0],observed:now+100000},now+100000,below?.sample);
  assert.equal(crossed?.fired,true);
  assert.equal(observe(rule,{...quotes[0],observed:now+160000},now+160000,crossed?.sample)?.fired,false);
  assert.equal(observe(rule,{...quotes[0],observed:now+180000},now+180000,below?.sample)?.fired,false);
  rule.conditions.push({field:'funding',op:'<=',threshold:1});
  assert.equal(observe(rule,quotes[0],now),undefined);
  assert.equal(matches(quotes[0],rule.conditions,'any',formula(rule.expression)),true);
});
test('breadth is equal weighted, not biased by a large-volume outlier',()=>{
  const rows=[quotes[0],{...quotes[0],base:'XYZ',change:-5,volume:1e9}];
  assert.equal(breadth(rows).declines,1);
  assert.ok(Math.abs(breadth(rows).mean!)<1e-5);
  assert.equal(sectorStrength(rows)[0].leader.base,'BTC');
});
test('isolated upstream errors preserve healthy channels',async()=>{
  const partial=await scan(new AbortController().signal,async url=>{
    if(String(url).includes('vision'))return Response.json([{...ticker,closeTime:Date.now()}]);
    throw Error('offline');
  });
  assert.equal(partial.quotes.length,1);
  assert.ok(partial.missing.includes('bybit:perpetual'));
});
