import {test} from 'node:test';
import assert from 'node:assert/strict';
import {recentEvmBlocks} from '../evm.ts';

test('public EVM reads validate the chain, gas, height, parent and timestamp before publishing counts',async()=>{
  const now=Math.floor(Date.now()/1000);
  const hex=(n:number)=>'0x'+n.toString(16);
  const hash=(n:number)=>'0x'+n.toString(16).padStart(64,'0');
  for(const mode of ['ok','network','parent','gas','height','duplicate','future','bad-id']){
    const read:typeof fetch=async(url,init)=>{
      assert.equal(url,'https://base-rpc.publicnode.com');
      const calls=JSON.parse(String(init?.body)) as {id:number;method:string;params:string[]}[];
      return Response.json(calls.map(({method,id,params})=>{
        const height=params[0]==='latest'?500:Number(params[0]);
        return {jsonrpc:'2.0',id:mode==='bad-id'?1:id,result:method==='eth_chainId'?(mode==='network'?'0x1':'0x2105'):{
          hash:hash(mode==='duplicate'?500:height),parentHash:hash(height-(mode==='parent'?2:1)),
          timestamp:hex(now-(mode==='future' && calls.length>2?-10:Math.floor((500-height)/5))),
          gasUsed:'0x2',gasLimit:mode==='gas'?'0x1':'0x3',number:hex(mode==='height'?1:height),
          transactions:[hash(999)],baseFeePerGas:'0x1',extra:'private',
        }};
      }).reverse());
    };
    const result=recentEvmBlocks('base',now*1000,AbortSignal.timeout(1000),read);
    if(mode!=='ok'){await assert.rejects(result);continue}
    const row=await result;
    assert.equal(row.totalTransactions,7);
    assert.equal(row.blocks[0].number,495);
    assert.equal(JSON.stringify(row).includes('private'),false);
    assert.ok(row.blocks.every(b=>b.timestamp<now));
  }
});
