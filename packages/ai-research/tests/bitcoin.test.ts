import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recentBitcoinBlocks} from '../bitcoin.ts';

test('Bitcoin explorer failover preserves chain order and drops later blocks and unknown fields',async()=>{
  const signal=new AbortController().signal;
  const cutoff=Date.now();
  const series=[4,3,2,1].map(height=>({height,id:String(height).repeat(64),previousblockhash:String(height-1).repeat(64),
    size:800000,weight:3400000,tx_count:100,untrusted:'omitted',timestamp:Math.floor(cutoff/1000)+(height-3)*600}));
  const result=await recentBitcoinBlocks(cutoff,signal,async(url,init)=>{
    assert.equal(init?.redirect,'error');
    if(String(url).includes('mempool'))return Response.json([series[0],series[2]]);
    return Response.json(series);
  });
  assert.equal(result.source,'blockstream.info');
  assert.equal(result.totalTransactions,300);
  assert.deepEqual(result.blocks.map(item=>item.height),[3,2,1]);
  assert.ok(!JSON.stringify(result).includes('untrusted'));
  for(const rows of [[series[0],series[2]],series.map(item=>({...item,id:'e'.repeat(64)})),series.map(item=>({...item,timestamp:item.timestamp-10800}))]){
    await assert.rejects(recentBitcoinBlocks(cutoff,signal,async()=>Response.json(rows)));
  }
  await assert.rejects(recentBitcoinBlocks(cutoff,AbortSignal.abort(),async()=>assert.fail()));
});
