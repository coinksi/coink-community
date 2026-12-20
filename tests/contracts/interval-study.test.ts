import test from 'node:test';
import assert from 'node:assert/strict';
import {merge,similar,sample} from '../../packages/terminal/interval-study.ts';
const t=Date.UTC(2026,0,1), d=60000;
const row=(i:number)=>[t+i*d,100,105,95,100+i%3,12];
const rows=Array.from({length:36},(_,i)=>row(i));
const range={market:'example',interval:'1m',from:t+d*24,to:t+d*30};
test('similar periods precede selection, have a closed subsequent candle and never overlap',()=>{
  const windows=similar(rows,range,t+d*36);
  assert.ok(windows.length>=2);
  assert.equal(windows[0].error,0);
  for(const w of windows){assert.ok(w.to+d<=range.from);assert.equal(windows.filter(x=>x.from<w.to&&x.to>w.from).length,1)}
  assert.deepEqual(similar(rows.filter((_,i)=>i!==25),range,t+d*36),[]);
  assert.deepEqual(similar(rows.slice(19),range,t+d*36),[]);
});
test('recording merges repeated data, skips forming bars, and never merges different markets',()=>{
  const now=t+d*30;
  const initial=merge(undefined,'x','1m',rows,{time:now},now);
  const next=merge(initial,'x','1m',rows,{time:now+5},now+5);
  assert.equal(next.rows.length,30);assert.equal(next.samples.length,1);
  assert.throws(()=>merge(next,'y','1m',rows,undefined,now));
  const long=merge(undefined,'x','1m',Array.from({length:2200},(_,i)=>row(i)),undefined,t+d*2200);
  assert.equal(long.rows.length,2048);assert.equal(long.rows[0][0],t+d*152);
});
test('top five levels only; stale depth never becomes a fresh snapshot',()=>{
  const levels=Array.from({length:20},(_,i):[number,number]=>[100-i,10]);
  const pulse={book:{bids:levels,asks:levels},bookAt:t,trades:[]};
  assert.equal(sample(pulse,t)?.book?.bids.length,5);
  assert.equal(sample(pulse,t+20000),undefined);
});
