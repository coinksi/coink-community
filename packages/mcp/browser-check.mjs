import {spawn} from 'node:child_process';
import {createServer} from 'node:net';
import {once} from 'node:events';
import assert from 'node:assert/strict';

const sock=createServer().listen(0,'127.0.0.1');
await once(sock,'listening');
const {port}=sock.address();
await new Promise(resolve=>sock.close(resolve));
const origin='http://127.0.0.1:'+port;
const child=spawn(process.execPath,['cli/dist/cli.cjs','--http','--headless'],{
  cwd:import.meta.dirname,windowsHide:true,stdio:['ignore','ignore','pipe'],
  env:{...process.env,COINK_CONNECTOR_PORT:String(port)},
});
const timeout=AbortSignal.timeout(35000);
try {
  const [message]=await once(child.stderr,'data',{signal:timeout});
  const code=message.toString().trim().match(/[0-9]{8}$/)?.[0];
  assert.ok(code);
  const url=origin+'/api/v1/market?symbol=BTCUSDT&interval=1h&limit=60';
  assert.equal((await fetch(url)).status,401);
  const response=await fetch(origin+'/runtime/approve',{method:'POST',headers:{origin},body:new URLSearchParams({code})});
  assert.equal(response.status,200);
  const headers={authorization:(await response.text()).slice('Authorization: '.length)};
  try {
    const result=await fetch(url,{headers,signal:timeout});
    const body=await result.json();
    console.log({status:result.status,candles:body.data?.candles?.length,error:body.error});
    assert.equal(result.status,200);
    assert.equal(body.data.candles.length,60);
  } finally {
    assert.equal((await fetch(origin+'/runtime/revoke',{headers,method:'POST'})).status,204);
    assert.equal((await fetch(url,{headers})).status,401);
  }
} finally { child.kill(); }
