import { create } from 'zustand';

const MAX = 720; // 3 minutes at one sample / 250 ms
const TRIM_KEY = 'juow:party-latency-trim';

function loadTrim() {
  try {
    return Number(localStorage.getItem(TRIM_KEY)) || 0;
  } catch {
    return 0;
  }
}

/**
 * Live measurements of how well this guest is following the host: signed
 * drift (ms, + = guest ahead), the playbackRate applied, and counters. Shown
 * in the party's "Sync diagnostics" panel and exportable as CSV - the raw
 * material for the thesis' evaluation chapter.
 */
export const usePartyMetrics = create((set, get) => ({
  samples: [], // { t, drift, rate, action }
  seeks: 0,
  rateChanges: 0,
  manualTrimMs: loadTrim(), // user-set extra latency compensation (e.g. Bluetooth speaker)

  record: (sample) => {
    const samples = get().samples.length >= MAX ? get().samples.slice(1) : get().samples.slice();
    samples.push(sample);
    set({
      samples,
      seeks: get().seeks + (sample.action === 'seek' ? 1 : 0),
      rateChanges: get().rateChanges + (sample.rateChanged ? 1 : 0),
    });
  },
  reset: () => set({ samples: [], seeks: 0, rateChanges: 0 }),
  setManualTrim: (ms) => {
    try {
      localStorage.setItem(TRIM_KEY, String(ms));
    } catch {
      // ignore
    }
    set({ manualTrimMs: ms });
  },
}));

/** Summary used by the panel: mean |drift|, p95 |drift| over the window. */
export function summarize(samples) {
  const abs = samples.map((s) => Math.abs(s.drift)).sort((a, b) => a - b);
  if (abs.length === 0) return null;
  const mean = abs.reduce((a, b) => a + b, 0) / abs.length;
  return { mean, p95: abs[Math.min(abs.length - 1, Math.floor(0.95 * abs.length))], n: abs.length };
}
