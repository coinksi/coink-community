import type { StudyCheckpoint } from '../shared/types.ts';
// Only public delivery events can be replayed. In-memory challenges expire with the task.
export function replay172(controller: AbortController, point: StudyCheckpoint, persist: () => void, clock = Date.now) {
  let seq = 0,
    last = -Infinity,
    bytes = 0;
  let savedAnswer = point.answer;
  let savedEvidence = point.evidence;
  function saveProgress() {
    if (point.restricted || clock() - last < 4000) return;
    if (savedAnswer === point.answer && savedEvidence.length === point.evidence.length &&
        savedEvidence.every((item, i) => item === point.evidence[i])) return;
    point.seq = seq;
    persist();
    last = clock();
    savedAnswer = point.answer;
    savedEvidence = point.evidence;
  }
  function restrict() {
    if (point.restricted) return;
    point.restricted = true;
    point.answer = '';
    point.evidence = [];
    point.seq = seq;
    // Invalidate the durable draft before the first licensed source is read.
    persist();
  }
  const frames: { seq: number; line: string }[] = [];
  function append(type: string, payload: object, requestId: string) {
    const delta = (payload as { delta?: { role: string; channel: string; text: string } }).delta;
    if (delta && (delta.role !== 'lead' || !['answer', 'discard'].includes(delta.channel))) return;
    const line = JSON.stringify({ type, ...payload, requestId, seq: ++seq });
    if (type !== 'result' && type !== 'error') {
      // Single-use transport credentials belong to the active connection only.
      const replay = type==='study-file' || 'upload' in payload
        ? JSON.stringify({type:'heartbeat',requestId,seq}) : line;
      frames.push({ seq, line:replay });
      bytes += replay.length;
      while (bytes > 1500000 && frames.length > 1) bytes -= frames.shift()!.line.length;
      if (delta && !point.restricted) point.answer = delta.channel === 'discard' ? '' : (point.answer + delta.text).slice(0, 24000);
      if (type === 'status' || type === 'heartbeat' || delta) saveProgress();
    }
    return line;
  }
  return {
    current:()=>point,
    append,
    restrict,
    draft(answer:string){
      if(point.restricted)return;
      point.answer=answer.slice(0,24000);
      saveProgress();
    },
    checkpoint(items: string[]) {
      if (point.restricted) return;
      point.evidence = items.slice();
      saveProgress();
    },
    abort: () => controller.abort(),
    read: (after: number) => ({
      events: frames
        .filter((x) => x.seq > after)
        .slice(0, 512)
        .map((x) => JSON.parse(x.line)),
      oldest: frames[0]?.seq,
    }),
  };
}
