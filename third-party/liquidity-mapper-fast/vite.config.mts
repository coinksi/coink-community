import { defineConfig, type HtmlTagDescriptor, type Plugin } from 'vite';
import path from 'node:path';

/**
 * Fetch the main module and its styles while boot.ts starts the workers,
 * loads the selected language and instantiates the kernels.
 */
function preloadChain(): Plugin {
  return {
    name: 'hlm-preload-chain',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(_html, ctx) {
        const files = Object.values(ctx.bundle ?? {}), tags: HtmlTagDescriptor[] = [];
        // The chunk that holds main.ts (imported by boot.ts when the language is known, so a dynamic entry: it has no facade module).
        const main = files.find(f => f.type === 'chunk' && f.moduleIds.some(id => id.replace(/\\/g, '/').endsWith('/src/app/main.ts')));
        if (main?.type === 'chunk') {
          tags.push({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: true, href: `./${main.fileName}` }, injectTo: 'head' });
          for (const css of main.viteMetadata?.importedCss ?? []) tags.push({ tag: 'link', attrs: { rel: 'preload', as: 'style', crossorigin: true, href: `./${css}` }, injectTo: 'head' });
        }
        for (const f of files) {
          // The kernels are fetched by their glue. The workers now start in boot.ts.
          if (/\.wasm$/.test(f.fileName)) tags.push({ tag: 'link', attrs: { rel: 'preload', as: 'fetch', type: 'application/wasm', crossorigin: true, href: `./${f.fileName}` }, injectTo: 'head' });
        }
        return tags;
      },
    },
  };
}

export default defineConfig({
  root: path.resolve('src/app'),
  resolve: {alias:[
    {find:/^@\//,replacement:path.resolve('../order-flow-screener')+'/'},
    {find:/^(?:node:)?crypto$/,replacement:path.resolve('../order-flow-screener/lib/shims/crypto.vite.ts')},
    {find:/^(?:node:)?https$/,replacement:path.resolve('../order-flow-screener/lib/shims/https.vite.ts')},
  ]},
  // Load `VITE_*` overrides from the repository root `.env*` files rather than `src/app/.env*`.
  envDir: path.resolve('.'),
  // Relative URLs, so the build works from any folder: the site root, a GitHub Pages project path, or a file share.
  base: './',
  publicDir: path.resolve('src/app/public'),
  plugins: [preloadChain()],
  // Source maps embed the original TypeScript; HLM_SOURCEMAP=off leaves them out of a build that will be published (docs/deployment.md).
  // Coink ships the market catalogue and script reference, not the standalone website.
  build: { outDir: path.resolve('dist'), emptyOutDir: true, copyPublicDir: false, sourcemap: process.env.HLM_SOURCEMAP !== 'off', target: 'es2022' },
  // A language file is one big object that is only read: the page gets it as a JSON string to parse rather than as code to run.
  json: { stringify: true },
  worker: { format: 'es' },
  server: { port: 5173, proxy: { '/api': { target: 'http://127.0.0.1:8787', ws: true } } },
});
