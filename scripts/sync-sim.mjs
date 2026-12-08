/**
 * Monte-Carlo simulation of the Listening Party sync - compares the ORIGINAL
 * algorithm (guest compares its own clock with the Firestore server timestamp,
 * seeks only past 1.5 s) with the NEW one (NTP-style offset + sampledAt +
 * playbackRate steering, see src/lib/syncMath.js).
 *
 *   node scripts/sync-sim.mjs            (default 2000 sessions)
 *   node scripts/sync-sim.mjs 10000 42   (sessions, seed)
 *
 * It is a model, not a field measurement: network delay is log-normal with
 * independent up/down legs (so probes ARE asymmetric), device clocks are
 * offset by N(0, 400 ms), the audio element drifts +/- 0.05 %.
 */
import { combineProbes, expectedPosition, probeSample, steer } from '../src/lib/syncMath.js';

const sessions = Number(process.argv[2]) || 2000;
let seed = Number(process.argv[3]) || 1;

// Small deterministic PRNG (mulberry32) so results are reproducible.
function rand() {
  seed |= 0;
  seed = (seed + 0x6d2b79f5) | 0;
  let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}
const normal = () => Math.sqrt(-2 * Math.log(1 - rand())) * Math.cos(2 * Math.PI * rand());
const lognormal = (median, sigma) => median * Math.exp(sigma * normal());
const delay = () => lognormal(70, 0.6); // one-way network leg, ms (median 70)

function percentile(sorted, p) {
  return sorted[Math.min(sorted.length - 1, Math.floor(p * sorted.length))];
}

function probeOffset(skew, n = 8) {
  const samples = [];
  for (let i = 0; i < n; i += 1) {
    const t0 = 0; // local clock reading is skew + true time; only differences matter
    const up = delay();
    const down = delay();
    const serverReads = up; // true time at the server when it reads its clock
    const t1 = up + down;
    // local readings = true + skew
    samples.push(probeSample(t0 + skew, t1 + skew, serverReads));
  }
  return combineProbes(samples);
}

function run(algorithm) {
  const errs = [];
  for (let s = 0; s < sessions; s += 1) {
    const skewHost = 400 * normal();
    const skewGuest = 400 * normal();
    const driftPpm = 500 * (rand() - 0.5) * 2 / 1000; // guest clock/audio rate error, +/-0.05 %
    const offH = probeOffset(skewHost);
    const offG = probeOffset(skewGuest);

    // Host plays at true rate 1 from position 30 s at true time 0.
    const hostPos = (T) => 30 + T / 1000;
    let guestPos = null; // guest local playback position (s); null until first state
    let rate = 1;
    let target = null; // { position, sampledAt(ref clock), isPlaying }
    let targetAtLocal = 0;
    const durationMs = 70_000;
    const warmupMs = 15_000;
    let lastPush = 0;
    const pending = []; // [{ arriveAt, state }]

    for (let T = 0; T <= durationMs; T += 50) {
      // Host heartbeat every 4 s.
      if (T - lastPush >= 4000 || T === 0) {
        lastPush = T;
        const up = delay();
        const down = delay();
        const position = hostPos(T);
        const state =
          algorithm === 'old'
            ? { position, updatedAtServer: T + up, isPlaying: true } // server stamps on receipt
            : { position, sampledAt: T + skewHost + offH.offset, isPlaying: true }; // reference clock at sampling
        pending.push({ arriveAt: T + up + down, state });
      }
      // Deliver messages.
      while (pending.length && pending[0].arriveAt <= T) {
        const { state } = pending.shift();
        const guestLocalNow = T + skewGuest;
        if (algorithm === 'old') {
          // elapsed = guest local clock - Firestore server timestamp (they disagree by skewGuest)
          const t = state.position + (guestLocalNow - state.updatedAtServer) / 1000;
          if (guestPos === null) guestPos = t;
          else if (Math.abs(guestPos - t) > 1.5) guestPos = t;
        } else {
          target = state;
          const serverNow = guestLocalNow + offG.offset;
          const t = expectedPosition(state, serverNow);
          if (guestPos === null) guestPos = t;
        }
      }
      if (guestPos === null) continue;

      if (algorithm === 'new' && target) {
        const serverNow = T + skewGuest + offG.offset;
        const drift = guestPos - expectedPosition(target, serverNow);
        const decision = steer(drift);
        if (decision.action === 'seek') guestPos = expectedPosition(target, serverNow);
        rate = decision.rate;
      }
      // Advance the guest's audio by 50 ms of true time (with its own tiny rate error).
      guestPos += (0.05 * rate * (1 + driftPpm / 1000));

      if (T >= warmupMs) errs.push(Math.abs(guestPos - hostPos(T)) * 1000);
    }
  }
  errs.sort((a, b) => a - b);
  const mean = errs.reduce((a, b) => a + b, 0) / errs.length;
  return { mean, p50: percentile(errs, 0.5), p95: percentile(errs, 0.95), p99: percentile(errs, 0.99), max: errs[errs.length - 1] };
}

const fmt = (n) => `${n.toFixed(0).padStart(6)} ms`;
console.log(`Listening-party sync simulation - ${sessions} sessions x 55 s measured, seed ${process.argv[3] || 1}`);
console.log('(absolute offset between a guest and the host, after a 15 s warm-up)\n');
console.log('algorithm                                  mean       p50       p95       p99       max');
for (const [name, key] of [
  ['ORIGINAL  (local clock vs server stamp, seek > 1.5 s)', 'old'],
  ['NEW       (clock offset + sampledAt + rate steering)', 'new'],
]) {
  const r = run(key);
  console.log(`${name.padEnd(48)} ${fmt(r.mean)} ${fmt(r.p50)} ${fmt(r.p95)} ${fmt(r.p99)} ${fmt(r.max)}`);
}
