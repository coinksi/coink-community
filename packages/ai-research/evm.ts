import {z} from 'zod';

const networks={
  ethereum:{chainId:1,slot:12,host:'ethereum-rpc.publicnode.com'},
  base:{chainId:8453,slot:0.2,host:'base-rpc.publicnode.com'},
};
const quantity=z.string().regex(/^0x(0|[1-9a-f][a-f0-9]{0,12})$/).transform(Number).pipe(z.number().int().nonnegative());
const hash=z.string().regex(/^0x[0-9a-f]{64}$/);
const block=z.object({number:quantity,hash,parentHash:hash,timestamp:quantity,gasUsed:quantity,gasLimit:quantity,
  baseFeePerGas:quantity,transactions:z.array(hash).max(20000).transform(rows=>rows.length),
});
const envelope=z.object({jsonrpc:z.literal('2.0'),id:z.number().int(),result:z.unknown()}).strict();
export const evmChain=z.enum(['ethereum','base']);
export async function recentEvmBlocks(chain:z.infer<typeof evmChain>,cutoff:number,signal:AbortSignal,send=fetch){
  const network=networks[evmChain.parse(chain)];
  const url='https://'+network.host;
  const stop=AbortSignal.any([signal,AbortSignal.timeout(12000)]);
  async function batch(calls:[string,unknown[]][]){
    stop.throwIfAborted();
    const response=await send(url,{method:'POST',cache:'no-store',redirect:'error',signal:stop,
      headers:{'content-type':'application/json'},
      body:JSON.stringify(calls.map(([method,params],id)=>({jsonrpc:'2.0',id:id+1,method,params}))),
    });
    if(!response.ok){await response.body?.cancel();throw Error('Public RPC unavailable')}
    const result=envelope.array().length(calls.length).parse(await response.json()).sort((a,b)=>a.id-b.id);
    if(result.some((item,i)=>item.id!==i+1))throw Error('Invalid RPC response order');
    return result.map(item=>item.result);
  }
  const [id,head]=await batch([['eth_chainId',[]],['eth_getBlockByNumber',['latest',false]]]);
  if(quantity.parse(id)!==network.chainId)throw Error('Unexpected chain');
  const tip=block.parse(head);
  const age=Math.floor((Date.now()-cutoff)/1000);
  if(!Number.isSafeInteger(age) || age< -5 || age>900)throw Error('Outside recent block window');
  // Fetch a small overlapping window, then enforce the actual block timestamps.
  // Several Base blocks share a second. Skip the entire cutoff second to
  // avoid including transactions observed after a sub-second cutoff.
  const ageAtTip=tip.timestamp-Math.floor(cutoff/1000);
  const skip=chain==='base'?Math.ceil((ageAtTip+1)/network.slot):Math.floor(ageAtTip/network.slot);
  const start=tip.number-Math.max(0,skip);
  const values=await batch(Array.from({length:7},(_,i)=>['eth_getBlockByNumber',['0x'+(start-i).toString(16),false]]));
  const series=block.array().parse(values);
  const seen=new Set<string>();
  for(const [i,row] of series.entries()){
    if(row.number!==start-i || row.gasLimit<=0 || row.gasUsed>row.gasLimit || seen.has(row.hash) ||
       i>0 && (series[i-1].parentHash!==row.hash || series[i-1].timestamp<row.timestamp ||
       chain==='ethereum' && series[i-1].timestamp===row.timestamp))throw Error('Inconsistent blocks');
    seen.add(row.hash);
  }
  const blocks=series.filter(row=>row.timestamp*1000+(chain==='base'?999:0)<=cutoff);
  if(blocks.length<2 || cutoff-blocks[0].timestamp*1000>120000)throw Error('No recent blocks');
  stop.throwIfAborted();
  return {chain,chainId:network.chainId,url,source:network.host,retrievedAt:Date.now(),cutoff,blocks,
    totalTransactions:blocks.reduce((count,row)=>count+row.transactions,0),
    limitation:'Newest first. Unix seconds, base fee in wei per gas. Current RPC view, subject to reorganization. L2 counts include system transactions. No address or exchange flows.'};
}
