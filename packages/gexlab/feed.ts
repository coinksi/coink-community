import { useEffect, useState, useRef } from 'react';
import { parse, series, type Snapshot, minute } from './model';
import type { ModuleProps } from './contract';

export function request(
  host: ModuleProps['host'],
  market: ModuleProps['market'],
  receive: (s: Snapshot) => void,
  fail: (code: string) => void,
) {
  const controller = new AbortController(),
    { signal } = controller;
  const timeout = setTimeout(() => {
    controller.abort();
    fail('offline');
  }, 20000);
  async function run() {
    try {
      if (!host.query) {
        fail('disconnected');
        return;
      }
      const observation = await host.query(series, { ...market }, signal);
      if (signal.aborted) return;
      let snapshot: Snapshot;
      try {
        snapshot = parse(series, observation, market.symbol);
      } catch {
        fail('invalid');
        return;
      }
      receive(snapshot);
    } catch {
      if (!signal.aborted) fail('offline');
    } finally {
      clearTimeout(timeout);
    }
  }
  void run();
  return () => {
    clearTimeout(timeout);
    controller.abort();
  };
}
const cap = 180;
export function recent(input: Snapshot[]) {
  const list = [...new Map(input.map((s) => [s.asOfMs, s])).values()].sort((a, b) => a.asOfMs - b.asOfMs);
  const last = list.at(-1)!;
  let count = 0;
  return list
    .filter((s) => s.source === last.source && s.data.kind === last.data.kind)
    .slice(-cap)
    .reverse()
    .filter((s) => {
      count += s.data.contracts.length;
      return s === last || count <= 180000;
    })
    .reverse();
}
// IndexedDB keys keep independent feeds apart. Trim the oldest entries in the same transaction.
async function database() {
  return new Promise<IDBDatabase>((resolve, reject) => {
    const db = indexedDB.open('coink.gex.v1', 1);
    db.onupgradeneeded = () => db.result.createObjectStore('snapshots');
    db.onsuccess = () => resolve(db.result);
    db.onerror = () => reject(db.error);
  });
}
async function cache(key: string, s: Snapshot, restore: boolean) {
  const db = await database();
  return new Promise<Snapshot[]>((resolve, reject) => {
    const tx = db.transaction('snapshots', 'readwrite'),
      store = tx.objectStore('snapshots');
    const range = IDBKeyRange.bound([key, 0], [key, 1e13]);
    store.put(s, [key, s.asOfMs]);
    const keys = store.getAllKeys(range);
    let list: Snapshot[] = [];
    keys.onsuccess = () => {
      const keep = Math.min(cap, Math.floor(180000 / Math.max(1, s.data.contracts.length)));
      for (const k of keys.result.slice(0, -keep)) store.delete(k);
      if (restore) {
        const query = store.getAll(range);
        query.onsuccess = () => {
          list = query.result
            .filter((x) => x.asOfMs <= s.asOfMs)
            .flatMap((x) => {
              try {
                return [parse(series, x, s.data.symbol)];
              } catch {
                return [];
              }
            });
        };
      }
    };
    tx.oncomplete = () => {
      db.close();
      resolve(list);
    };
    tx.onabort = () => {
      db.close();
      reject(tx.error);
    };
  });
}
export function useFeed({ market, host }: ModuleProps, enabled: boolean, auto: boolean) {
  const [records, set] = useState<Snapshot[]>([]),
    [status, update] = useState(host.query ? 'loading' : 'disconnected'),
    [tick, setTick] = useState(0),
    [cacheFailed, warn] = useState(false);
  const { symbol, interval, venue } = market,
    query = host.query;
  const latest = useRef(0);
  useEffect(() => {
    if (!enabled) return;
    let live = true,
      source = '',
      cancel = () => {},
      timer: ReturnType<typeof setTimeout>;
    const schedule = () => {
      if (auto && query) timer = setTimeout(load, minute);
    };
    function load() {
      if (document.hidden && auto && latest.current) {
        schedule();
        return;
      }
      update('loading');
      cancel = request(
        { query },
        { symbol, interval, venue },
        (s) => {
          if (s.asOfMs < latest.current) {
            update('stale');
            schedule();
            return;
          }
          latest.current = s.asOfMs;
          const key = JSON.stringify([venue, symbol, interval, s.source, s.data.kind]);
          const restore = source !== key;
          source = key;
          set((old) => recent([...old.filter((o) => o.asOfMs < s.asOfMs), s]));
          update('ok');
          schedule();
          cache(key, s, restore)
            .then((stored) => {
              if (live && stored.length && key === source)
                set((old) => recent([...stored.filter((x) => x.asOfMs < s.asOfMs), ...old]));
            })
            .catch(() => {
              if (live) warn(true);
            });
        },
        (code) => {
          update(code);
          schedule();
        },
      );
    }
    load();
    return () => {
      live = false;
      cancel();
      clearTimeout(timer);
    };
  }, [symbol, interval, venue, query, enabled, auto, tick]);
  return { records, status, cacheFailed, refresh: () => setTick((x) => x + 1) };
}
