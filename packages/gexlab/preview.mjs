import { createServer } from 'vite';
import { resolve } from 'node:path';
import { mkdirSync } from 'node:fs';
process.env.DATA_DIR = resolve(import.meta.dirname, '../../data/gexlab-preview');
mkdirSync(process.env.DATA_DIR, { recursive: true });
const server = await createServer({
  configFile: false,
  envFile: false,
  root: import.meta.dirname,
  publicDir: false,
  server: {
    host: '127.0.0.1',
    port: 5181,
    strictPort: true,
    fs: {
      allow: [
        import.meta.dirname,
        resolve(import.meta.dirname, '../../node_modules'),
        resolve(import.meta.dirname, '../../third-party/order-flow-screener/lib'),
      ],
    },
  },
});
await server.listen();
server.printUrls();
