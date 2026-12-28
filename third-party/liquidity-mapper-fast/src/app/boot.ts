// The page's first script: the language comes before anything is built, because the words are chosen as the page is made.
// A backup being restored comes first, before anything reads storage (backup.ts): it was left for this load, so nothing of the page that
// asked for it can write over it.
import './coink-frame.ts';
import { takeRestore } from './backup.ts';
import { loadLanguage } from './i18n-load.ts';
import { lazy } from './lazy.ts';
import { restoreLongReturn } from './plus/patreon-return.ts';
import { feedsWorker, stopStartupWorker, warmRaster } from './startup-workers.ts';
import { loadKernels } from './kernels.ts';
import { milestone } from './startup-timing.ts';

milestone('boot');
takeRestore();
const sourceParams = new URLSearchParams(location.search);
// A way back from Patreon to the bare path an over-long address fell back to gets that address first, so its `?lang=` counts (patreon-return.ts).
restoreLongReturn();
// Overlap compilation with translation and main module loading. main awaits
// the same kernel promise and reports a failure through the normal fatal UI.
void loadKernels().then(() => milestone('wasm'), () => {});
if (sourceParams.get('source') === 'browser') feedsWorker();
warmRaster();
await loadLanguage();
milestone('language');
// The rest of the page is a file of its own: a page opened before the site was rebuilt asks for one that is gone, and reloads once (see lazy.ts).
if (!await lazy(() => import('./main.ts'), { reload: true })) stopStartupWorker();
