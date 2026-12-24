import { build } from 'esbuild';
import { copyFile } from 'node:fs/promises';

await build({
  absWorkingDir:import.meta.dirname,
  entryPoints:['../market-data/public-market.ts'],
  bundle:true,platform:'browser',format:'iife',globalName:'CoinKMarket',
  outfile:'cli/dist/market.js',
});
await build({
  absWorkingDir: import.meta.dirname,
  external:['playwright-core'],
  entryPoints: ['cli.ts'],
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node24',
  outfile: 'cli/dist/cli.cjs',
  banner: {js: '#!/usr/bin/env node'},
});
for (const name of ['LICENSE', 'NOTICE', 'THIRD_PARTY_NOTICES.md']) {
  await copyFile(new URL('../../' + name, import.meta.url), new URL('cli/dist/' + name, import.meta.url));
}
