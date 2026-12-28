import { validCandle } from './browser/venue-health.ts';
import type { CandleRow } from './types.ts';

// coink-frame scopes storage by account. Keep just one compact viewport,
// separate from recordings and the paged history cache.
const slot = 'chart-preview-v1';
const limit = 500;
const maxBytes = 96 * 1024;
const maxAge = 15 * 60_000;

function slotForPage(): string | null {
  if (typeof window === 'undefined') return null;
  const params = new URLSearchParams(location.search);
  if (params.get('persist') === '0') return null;
  return params.get('history') === 'off' ? slot + '-direct' : slot;
}

export function savePreview(key: string, bars: CandleRow[], step: number, requestedAt: number): void {
  try {
    const slot = slotForPage();
    if (!slot) return;
    // A response crossing a minute boundary can contain a partial candle.
    const closed = bars.filter(row => row[0] + step + 3000 <= requestedAt).slice(-limit);
    let start = closed.length - 1;
    while (start > 0 && closed[start]![0] - closed[start - 1]![0] === step) start--;
    if (closed.length - start < 2 || start < 0) return;
    const data = JSON.stringify({ key, requestedAt, rows: closed.slice(start) });
    if (data.length <= maxBytes) localStorage.setItem(slot, data);
  } catch { /* Recording is optional, including on storage-restricted browsers. */ }
}

export function readPreview(key: string, step: number, now: number): CandleRow[] | undefined {
  try {
    const slot = slotForPage();
    const data = slot && localStorage.getItem(slot);
    if (!data || data.length > maxBytes) return;
    const cached = JSON.parse(data);
    const { rows, requestedAt } = cached;
    if (cached.key !== key || !Number.isSafeInteger(requestedAt) || requestedAt > now || now - requestedAt > maxAge ||
        !Array.isArray(rows) || rows.length < 2 || rows.length > limit) return;
    for (const [index, row] of rows.entries()) {
      if (!Array.isArray(row) || row.length < 6 || row.length > 11 || !validCandle(row as CandleRow) ||
          row[0] % step || row[0] + step + 3000 > requestedAt ||
          (index && row[0] !== rows[index - 1][0] + step) ||
          row.slice(6).some(value => value !== null && !Number.isFinite(value))) return;
    }
    if (rows.at(-1)[0] < Math.floor(now / step) * step - 3 * step) return;
    return rows;
  } catch { return; }
}
