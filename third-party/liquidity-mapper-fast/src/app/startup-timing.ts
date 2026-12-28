type Phase = 'boot' | 'language' | 'main' | 'wasm' | 'feeds' | 'toolbar' | 'preview' | 'history' | 'quote' | 'frame';
const milestones = new Map<Phase, number>();

// Local User Timing entries only. They share the chart frame's time origin.
export function milestone(phase: Phase): void {
  if (milestones.has(phase) || typeof window === 'undefined') return;
  const name = 'coink:chart:' + phase;
  const elapsed = performance.now();
  milestones.set(phase, Math.round(elapsed));
  performance.mark?.(name);
  if ((phase === 'preview' || phase === 'history') && !milestones.has('frame')) {
    requestAnimationFrame(() => requestAnimationFrame(() => milestone('frame')));
  }
}

export function timingSummary(): string {
  return Array.from(milestones, ([phase, ms]) => phase + ' ' + ms + 'ms').join(' · ');
}
