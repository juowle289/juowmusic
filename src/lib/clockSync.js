import { create } from 'zustand';
import { combineProbes, probeSample } from '@/lib/syncMath';

/**
 * Keeps this device's estimate of "reference (server) clock - local clock".
 * Probes GET /api/time a few times, keeps the lowest-delay samples (NTP-style,
 * see syncMath.combineProbes) and refreshes every 30 s and whenever the tab
 * becomes visible again. If the endpoint isn't reachable (e.g. plain
 * `npm run dev` without `vercel dev`) the offset stays 0 and `quality` says so.
 */
export const useClockStore = create(() => ({
  offset: 0, // ms to add to the local clock to get reference time
  rtt: null, // best round trip seen in the last probe round (ms)
  jitter: null, // spread of the kept offset samples (ms)
  samples: 0,
  quality: 'unsynced', // 'unsynced' | 'good' | 'fair' | 'unavailable'
  syncedAt: 0,
}));

/** Monotonic-ish wall clock with sub-millisecond resolution. */
export const wallNow = () => performance.timeOrigin + performance.now();

/** Current time on the shared reference clock (ms). */
export const getServerNow = () => wallNow() + useClockStore.getState().offset;

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let running = null;

async function probeOnce() {
  const t0 = wallNow();
  const res = await fetch(`/api/time?_=${Math.random().toString(36).slice(2)}`, { cache: 'no-store' });
  const t1 = wallNow();
  if (!res.ok) throw new Error(`time endpoint ${res.status}`);
  const body = await res.json();
  if (typeof body.t !== 'number') throw new Error('bad time payload');
  return probeSample(t0, t1, body.t);
}

export function syncClock({ probes = 8 } = {}) {
  if (running) return running;
  running = (async () => {
    const samples = [];
    for (let i = 0; i < probes; i += 1) {
      try {
        samples.push(await probeOnce());
      } catch {
        // endpoint missing / offline - handled below
      }
      await sleep(120);
    }
    const result = combineProbes(samples);
    if (!result) {
      useClockStore.setState({ quality: 'unavailable', syncedAt: wallNow() });
      return;
    }
    useClockStore.setState({
      offset: result.offset,
      rtt: result.rtt,
      jitter: result.jitter,
      samples: result.n,
      quality: result.rtt < 150 ? 'good' : 'fair',
      syncedAt: wallNow(),
    });
  })().finally(() => {
    running = null;
  });
  return running;
}

/** Start periodic syncing (idempotent per caller); returns a stop function. */
export function startClockSync() {
  syncClock();
  const id = setInterval(syncClock, 30_000);
  const onVisible = () => document.visibilityState === 'visible' && syncClock();
  document.addEventListener('visibilitychange', onVisible);
  return () => {
    clearInterval(id);
    document.removeEventListener('visibilitychange', onVisible);
  };
}
