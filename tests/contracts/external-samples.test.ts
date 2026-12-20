import assert from 'node:assert/strict';
import test from 'node:test';
import {optionBook, sampleJSON} from '../../packages/terminal/external-samples.ts';
const now=Date.UTC(2026,10,1);
test('one base and expiry per option surface; mark IV stays decimal and missing OI is unknown',()=>{
  const quote={markIv:'0.6',delta:'0.25',openInterest:'12'};
  const result=optionBook({retCode:0,time:now,result:{list:[
    {...quote,symbol:'BTC-25DEC26-80000-C-USDT'}, {...quote,symbol:'BTC-25DEC26-60000-P-USDT',delta:'-0.2',openInterest:''},
    {...quote,symbol:'ETH-25DEC26-3000-C-USDT'}, {...quote,symbol:'BTC-2NOV26-80000-C-USDT'}, {...quote,symbol:'BTC-1JAN26-80000-C-USDT'}
  ]}},'BTC',now);
  assert.deepEqual(result.map(x=>x.points.length),[1,2]);
  assert.equal(result[1].expiryMs,Date.UTC(2026,11,25,8));
  assert.equal(result[1].points[0].iv,.6);assert.equal(result[1].interest.put60000,undefined);
});
test('reject stale books and incomplete chain records',()=>{
  assert.throws(()=>optionBook({retCode:0,time:now,result:{list:[]}},'BTC',now+95000));
  assert.throws(()=>sampleJSON('{"chain":{"asset":"BTC","rows":[]}}'));
});
