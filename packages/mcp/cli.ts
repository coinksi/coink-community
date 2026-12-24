import { browserMarket } from './browser.ts';
import { spawn } from 'node:child_process';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { once } from 'node:events';
import { createResearchMcp } from '../agent-api/research-mcp.ts';
import { localRuntime } from './runtime.ts';

function showApproval(url: string) {
  const program = process.platform === 'win32' ? 'rundll32.exe' : process.platform === 'darwin' ? 'open' : 'xdg-open';
  const args = process.platform === 'win32' ? ['url.dll,FileProtocolHandler',url] : [url];
  const browser = spawn(program,args,{stdio:'ignore',windowsHide:true});
  browser.on('error',()=>console.error('请手动打开授权页'));
  browser.unref();
}

async function main() {
  const args = process.argv.slice(2);
  const http = args[0] === '--http';
  const flags = http ? args.slice(1) : args;
  if (flags.some(arg => arg !== '--no-open' && !(http && arg === '--headless'))) {
    throw Error('Usage: coink-mcp [--http [--headless]] [--no-open]');
  }
  const port = http ? Number(process.env.COINK_CONNECTOR_PORT ?? 3198) : 0;
  if (http && (!Number.isInteger(port) || port < 1 || port > 65535)) throw Error('Invalid COINK_CONNECTOR_PORT');
  const engine = browserMarket();
  const {app, code, revoke, permission} = localRuntime(engine.service, Date.now, engine.revoke, http ? 'http' : 'stdio');
  const listener = app.listen(port, '127.0.0.1');
  await once(listener, 'listening');
  const address = listener.address();
  if (!address || typeof address === 'string') throw Error('Missing connector address');
  const base = 'http://127.0.0.1:' + address.port;
  const approval = base + '/runtime';
  console.error('CoinK MCP', http ? base + '/api/v1/mcp' : 'stdio', '授权页', approval, '设备码', code);
  if (!flags.includes('--headless') && !flags.includes('--no-open')) {
    showApproval(http ? approval : approval + '#' + code);
  }
  let stopping = false;
  const stop = () => {
    if (stopping) return;
    stopping = true;
    if (!http) process.stdin.pause();
    listener.close();
    void revoke();
  };
  for (const event of ['SIGTERM','SIGINT']) process.once(event,stop);
  if (!http) {
    const server = createResearchMcp(engine.service, permission);
    process.stdin.once('end', stop);
    server.onclose = stop;
    try {
      await server.connect(new StdioServerTransport());
    } catch (error) {
      stop();
      throw error;
    }
  }
}
main().catch(error=>{
  console.error(error.message);
  process.exitCode = 1;
});
