import assert from 'node:assert/strict';
import test from 'node:test';
import {changes,tradeResult,type Snapshot} from '../../packages/terminal/observation.ts';
const a:Snapshot={market:'A',symbol:'ABCUSDT',observed:10000,book:{bids:[[100,2],[99,1],[98,4]],asks:[[101,3],[102,1]]}};
const b:Snapshot={...a,observed:20000,book:{bids:[[99,4],[98,4]],asks:[[101,3],[101.5,2],[102,1]]}};
test('leaving visible range is unknown; price-level changes compare matching prices only',()=>{
  const w=changes(a,b,150)!.walls;
  assert.equal(w.find(x=>x.price===100)?.after,null);
  assert.equal(w.find(x=>x.price===99)?.before,1);
  assert.equal(w.find(x=>x.price===99)?.after,4);
  assert.equal(w.find(x=>x.price===101.5)?.before,0);
  assert.equal(changes(a,b,500)?.walls.length,0);
});
test('never infer changes across different markets or stale periods',()=>{
  assert.equal(changes(a,{...b,market:'B'},100),undefined);
  assert.equal(changes(a,{...b,observed:50000},100),undefined);
});
test('manual journal accounts for fees and direction; rejects invalid quantities',()=>{
  assert.equal(tradeResult('long',100,120,2,1),39);
  assert.equal(tradeResult('short',100,120,2,1),-41);
  assert.equal(tradeResult('short',100,120,0,1),undefined);
});
