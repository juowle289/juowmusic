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
  deadband: 0.04,
  /** above this |drift| (s) a smooth catch-up would take too long: seek.
   * (It used to be 0.5 s. On iPhone Safari a seek into a VBR MP3 lands 0.3-0.7 s
   * off and playback needs a moment to buffer, so the error after a seek was
   * itself > 0.5 s - the guest seeked again, and again: 256 seeks in one session,
   * heard as pops and stutter, and the playbackRate was never even touched.) */
  hardSeek: 1.5,
  /** proportional gain: rate change per second of drift (1/s) */
  gain: 0.5,
  /** Biggest speed-up / slow-down. Pitch is preserved by the browser, so +-10 %
   * for a few seconds is far less noticeable than a seek is. */
  maxRateDelta: 0.1,
  /** after a seek, don't judge drift for this long (ms): the element is still landing */
  settleMs: 2500,
  /** at least this long (ms) between two seeks... */
  seekCooldownMs: 5000,
  /** ...and at most `seekBudget.count` seeks in `seekBudget.windowMs`; past that, only rate steering */
  seekBudget: { count: 3, windowMs: 30000 },
  /** a seek needs this many consecutive over-threshold samples (a one-off blip is not drift) */
  confirmSamples: 3,
  /** smoothing of the measured drift (0..1, higher = reacts faster) */
  smoothing: 0.35,
};

/** For YouTube videos: no rate steering (the player only offers 0.25/0.5/1/1.25/1.5/2x),
 * seeks re-buffer, and watchers do not need audio-grade alignment - so a wider dead band,
 * a seek only past ~1.2 s, and a slower cadence. */
export const YT_SYNC_PARAMS = {
  ...SYNC_PARAMS,
  deadband: 0.35,
  hardSeek: 1.2,
  maxRateDelta: 0,
  confirmSamples: 4,
  seekCooldownMs: 7000,
  settleMs: 3500,
  seekBudget: { count: 4, windowMs: 40000 },
};

/** For iPhone / iPad Safari. Two things go wrong there with the default steering:
 *   - `playbackRate` nudges of up to +-10 %, re-set every few ticks, distort the sound (WebKit's
 *     time-stretch / pitch handling on a streamed MP3) - heard as "méo" while following the host;
 *   - every seek into an MP3 streamed from Vercel Blob makes Safari re-buffer, and its position
 *     report is coarse, so tight thresholds turned into a chain of seeks (stutter).
 * So: never touch the rate, tolerate up to ~2.2 s of offset, and when a seek is needed require
 * the drift to persist (4 samples = 1 s), leave >= 7 s between seeks and allow 3 per minute.
 * (A device that just joined, or a new song, still seeks at once: `first` in planCorrection.) */
export const IOS_SYNC_PARAMS = {
  ...SYNC_PARAMS,
  deadband: 0.35,
  hardSeek: 2.2,
  maxRateDelta: 0,
  confirmSamples: 4,
  seekCooldownMs: 7000,
  settleMs: 4000,
  seekBudget: { count: 3, windowMs: 60000 },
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

/** Exponential smoothing of the drift measurement. */
export const smoothDrift = (previous, drift, alpha = SYNC_PARAMS.smoothing) =>
  previous == null || !Number.isFinite(previous) ? drift : previous + alpha * (drift - previous);

/**
 * One tick of the guest's control loop, as a pure function.
 *
 *   state  = { overCount, seekTimes: [ms...], lastSeekAt, first }   (carry it between ticks)
 *   Returns { action, rate, state }
 *
 * Differences from calling `steer` directly: a seek must be CONFIRMED by several
 * consecutive samples, respects a cooldown and a per-window budget, and when
 * seeking isn't allowed the guest keeps catching up at the maximum rate instead.
 * `first` (just joined / song just changed) allows an immediate seek, because
 * then the guest really is somewhere else entirely.
 */
export function planCorrection(drift, now, state, params = SYNC_PARAMS) {
  const decision = steer(drift, params);
  const next = { ...state };
  if (decision.action !== 'seek') {
    next.overCount = 0;
    if (Math.abs(drift) <= params.hardSeek) next.first = false;
    return { ...decision, state: next };
  }
  next.overCount = (state.overCount ?? 0) + 1;
  const recent = (state.seekTimes ?? []).filter((t) => now - t < params.seekBudget.windowMs);
  next.seekTimes = recent;
  const cooled = now - (state.lastSeekAt ?? -Infinity) >= params.seekCooldownMs;
  const withinBudget = recent.length < params.seekBudget.count;
  const confirmed = next.overCount >= params.confirmSamples;
  if (state.first || (confirmed && cooled && withinBudget)) {
    next.seekTimes = [...recent, now];
    next.lastSeekAt = now;
    next.overCount = 0;
    next.first = false;
    return { action: 'seek', rate: 1, state: next };
  }
  // Not allowed (yet): lean on the rate with the biggest nudge instead of seeking.
  const rate = 1 + (drift > 0 ? -params.maxRateDelta : params.maxRateDelta);
  return { action: 'rate', rate, state: next };
}
