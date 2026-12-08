/**
 * Pure maths behind the Listening Party's synchronisation - no browser, no
 * Firebase - so it can be unit-tested and simulated (scripts/sync-sim.mjs)
 * exactly as it runs in the app.
 *
 * Problem: a host plays a song; guests must hear the same moment of it. Three
 * things stand in the way:
 *   1. Device clocks disagree by hundreds of ms (or seconds).
 *   2. The network adds an unknown, jittery delay to every message.
 *   3. Each audio element drifts a little and stalls now and then.
 *
 * Solution (see docs/LISTENING_PARTY.md):
 *   - every device estimates its offset to a common reference clock (the
 *     server) with an NTP-style probe, keeping the lowest-delay samples;
 *   - the host broadcasts `position` together with `sampledAt` - the reference
 *     time at which that position was read - instead of relying on when the
 *     message happened to arrive;
 *   - a guest extrapolates the host's position to "now" on the reference clock
 *     and steers its own playback toward it: a gentle playbackRate nudge for
 *     small errors (inaudible), a hard seek only for large ones.
 */

/* ---- 1. Clock offset estimation (NTP-style) -------------------------------- */

/**
 * One probe: the client sent a request at local time t0, got the server's
 * clock reading `serverTime` back, and received it at local time t1.
 * Assuming the delay is symmetric, the server read its clock at local time
 * (t0+t1)/2, so   offset = serverTime - (t0+t1)/2   and   rtt = t1 - t0.
 * (Asymmetric delay is the error source: it is at most rtt/2.)
 */
export function probeSample(t0, t1, serverTime) {
  return { rtt: t1 - t0, offset: serverTime - (t0 + t1) / 2 };
}

/**
 * Combine several probes. A probe with a small round trip has little room for
 * asymmetry, so (like NTP's clock filter) keep the best half by RTT and take
 * the median of their offsets. Returns { offset, rtt (best), jitter (spread of
 * the kept offsets), n }.
 */
export function combineProbes(samples) {
  const valid = samples.filter((s) => Number.isFinite(s.rtt) && Number.isFinite(s.offset) && s.rtt >= 0);
  if (valid.length === 0) return null;
  const best = [...valid].sort((a, b) => a.rtt - b.rtt).slice(0, Math.max(1, Math.ceil(valid.length / 2)));
  const offsets = best.map((s) => s.offset).sort((a, b) => a - b);
  const mid = Math.floor(offsets.length / 2);
  const offset = offsets.length % 2 ? offsets[mid] : (offsets[mid - 1] + offsets[mid]) / 2;
  const mean = offsets.reduce((a, b) => a + b, 0) / offsets.length;
  const jitter = Math.sqrt(offsets.reduce((a, b) => a + (b - mean) ** 2, 0) / offsets.length);
  return { offset, rtt: best[0].rtt, jitter, n: valid.length };
}

/* ---- 2. Where should a guest be right now? --------------------------------- */

/** Host state `{ position (s), sampledAt (ms, reference clock), isPlaying }`
 * -> the position (s) the host is at when the reference clock reads `serverNow`. */
export function expectedPosition(state, serverNow) {
  if (!state.isPlaying) return state.position;
  return state.position + Math.max(0, serverNow - state.sampledAt) / 1000;
}

/* ---- 3. Steering ------------------------------------------------------------ */

export const SYNC_PARAMS = {
  /** below this |drift| (s) do nothing - correcting tiny errors is audible noise */
  deadband: 0.03,
  /** above this |drift| (s) a smooth catch-up would take too long: seek */
  hardSeek: 0.5,
  /** proportional gain: rate change per second of drift (1/s) */
  gain: 0.25,
  /** never speed up / slow down by more than this fraction (~5% is not noticeable) */
  maxRateDelta: 0.05,
};

/**
 * `drift` = localPosition - expectedPosition (s): positive = guest is ahead.
 * Returns { action: 'none' | 'rate' | 'seek', rate }.
 */
export function steer(drift, params = SYNC_PARAMS) {
  const abs = Math.abs(drift);
  if (abs > params.hardSeek) return { action: 'seek', rate: 1 };
  if (abs <= params.deadband) return { action: 'none', rate: 1 };
  const delta = Math.max(-params.maxRateDelta, Math.min(params.maxRateDelta, -drift * params.gain));
  return { action: 'rate', rate: 1 + delta };
}
