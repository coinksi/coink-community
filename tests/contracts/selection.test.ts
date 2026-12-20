import test from 'node:test';
import assert from 'node:assert/strict';
import {observe,comparePair,eventStats} from '../../packages/terminal/selection-lab.ts';
const start=Date.UTC(2025,1,1),minute=60000;
const rows=Array.from({length:6},(_,i)=>[start+i*minute,100+i,102+i,99+i,101+i,2]);
const range={market:'synthetic',interval:'1m',from:start,to:start+6*minute};
const now=range.to;
test('excludes open and straddling candles, rejects malformed or duplicate bars',()=>{
  const s=observe(rows,{...range,from:start+1},now-1)!;
  assert.equal(s.count,4);assert.equal(s.open,101);assert.equal(s.close,105);
  assert.equal(observe([...rows,rows[4]],range,now),undefined);
  assert.equal(observe([[start,100,99,98,101,1]],range,now),undefined);
});
test('missing minutes are explicit and prevent basis calculations',()=>{
  const partial=rows.filter((_,i)=>i!==2);
  assert.equal(observe(partial,range,now)?.missing,1);
  assert.equal(comparePair(rows,partial,range,now),undefined);
  const result=comparePair(rows,rows.map(([ms,o,h,l,c,v])=>[ms,o*2,h*2,l*2,c*2,v]),range,now)!;
  assert.equal(result.basis,100);assert.equal(result.difference,0);
});
test('event time inside a bar cannot attribute its open-to-close movement to the event',()=>{
  const r=eventStats(rows,range,now,start+2*minute+10)!;
  assert.equal(r.before?.count,2);assert.equal(r.post?.count,3);assert.equal(r.post?.open,103);
});
