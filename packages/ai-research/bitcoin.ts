import {z} from 'zod';

const hash=z.string().regex(/^[0-9a-f]{64}$/);
const block=z.object({
  id:hash,previousblockhash:hash,height:z.number().int().positive(),timestamp:z.number().int().positive(),
  tx_count:z.number().int().positive(),size:z.number().int().positive(),weight:z.number().int().positive().max(4_000_000),
});
const sources=['https://mempool.space/api/blocks','https://blockstream.info/api/blocks'];

export async function recentBitcoinBlocks(cutoff:number,signal:AbortSignal,send=fetch){
  const timeout=AbortSignal.any([signal,AbortSignal.timeout(12_000)]);
  for(const url of sources){
    timeout.throwIfAborted();
    try {
      const response=await send(url,{signal:AbortSignal.any([timeout,AbortSignal.timeout(5500)]),redirect:'error',cache:'no-store'});
      if(!response.ok){await response.body?.cancel();continue;}
      const series=block.array().min(2).max(20).parse(await response.json());
      const seen=new Set<string>();
      for(const [i,item] of series.entries()){
        if(seen.has(item.id) || i>0 && (item.height!==series[i-1].height-1 || item.id!==series[i-1].previousblockhash)){
          throw Error('Disconnected blocks');
        }
        seen.add(item.id);
      }
      // Only drop a prefix. Miner timestamps may be non-monotone.
      const first=series.findLastIndex(item=>item.timestamp*1000>cutoff)+1;
      const blocks=series.slice(first);
      if(blocks.length<2 || cutoff-blocks[0].timestamp*1000>7200000)continue;
      timeout.throwIfAborted();
      return {url,source:new URL(url).hostname,chain:'Bitcoin mainnet',retrievedAt:Date.now(),cutoff,blocks,
        totalTransactions:blocks.reduce((sum,item)=>sum+item.tx_count,0),
        limitation:'Newest first. Miner timestamps in seconds, size in bytes, weight in WU. Counts include coinbase. Current explorer view, subject to reorganization. Not a point-in-time backtest or exchange flow.'};
    }catch{timeout.throwIfAborted();}
  }
  throw Error('Recent Bitcoin blocks unavailable');
}
