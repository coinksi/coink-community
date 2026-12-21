import assert from 'node:assert/strict';
import test from 'node:test';
import { readResult } from '../result-reader.ts';
import { resultInsight } from '../result-insights.ts';

const zh = (s: string) => s;
const en = (_: string,s: string) => s;

test('radar: rank and OI rank differ, zero counts and original price precision survive', () => {
  const sample = readResult({data:{items:[
    {market:{symbol:'AAA'},rank:2,oiRank:1},
    {market:{symbol:'BBB'},bias:'bullish',rank:1,oiRank:4,markPrice:'0.0100',directionScore:4,
      bullishCount:4,bearishCount:0,neutralCount:1},
  ]}},'v17-0');
  const text = resultInsight(sample,zh);
  assert.match(text,/榜单第 1 名：BBB.*偏多.*方向分数 4.*0.0100.*持仓量排名 4.*0 项偏空/);
  assert.doesNotMatch(text,/USD|%/);
  assert.match(resultInsight(sample,en),/Ranked first: BBB/);
  assert.doesNotMatch(resultInsight(readResult([{symbol:'A',oiRank:1}],'v17-0'),zh),/第 1 名/);
});

test('time series: compare by observation time, not row order, and never across instruments', () => {
  const first = {symbol:'AAA',timestamp:1700000000,price:'0.00100',unit:'EUR'};
  const last = {...first,timestamp:1700000100000,price:'0.00200'};
  assert.match(resultInsight(readResult([last,first]),zh),/最早为 0.00100 EUR，最新为 0.00200 EUR/);
  for(const change of [{symbol:'BBB'},{unit:'USD'},{exchange:'Other'},{timestamp:first.timestamp}]) {
    assert.doesNotMatch(resultInsight(readResult([first,{...last,...change}]),zh),/最早|最新/);
  }
  assert.equal(resultInsight(readResult([]),zh),'');
  assert.match(resultInsight(readResult({unknown:0.2}),zh),/保留供应商原名/);
});
