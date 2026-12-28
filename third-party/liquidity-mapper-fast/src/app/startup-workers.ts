// The worker loads its code now, but receives no init message (and opens
// no exchange connections) until BrowserSource has the user's selection.
let feeds: Worker | undefined;
let raster: { worker: Worker; ready: boolean } | undefined;

export function warmRaster(): void {
  if (raster) return;
  const worker = new Worker(new URL('./worker/raster.worker.ts', import.meta.url), { type: 'module' });
  raster = { worker, ready: false };
  // The ready message may arrive before the chart owns the worker.
  const discard = () => {
    if (raster?.worker !== worker) return;
    worker.terminate();
    raster = undefined;
  };
  worker.onerror = discard;
  worker.onmessage = ({ data }) => {
    if (data.type === 'error') discard();
    else if (data.type === 'ready' && raster?.worker === worker) raster.ready = true;
  };
}

export function takeRaster() {
  warmRaster();
  const active = raster!;
  active.worker.onerror = null;
  raster = undefined;
  return active;
}
export function feedsWorker(): Worker {
  if (feeds) return feeds;
  const worker = new Worker(new URL('./browser/feeds.worker.ts', import.meta.url), { type: 'module' });
  // A failed speculative load can precede BrowserSource's error listener.
  worker.addEventListener('error', () => {
    if (worker === feeds && !worker.onerror) stopStartupWorker();
  }, { once: true });
  feeds = worker;
  return worker;
}

export function stopStartupWorker(): void {
  raster?.worker.terminate();
  raster = undefined;
  feeds?.terminate();
  feeds = undefined;
}
