/** Unit tests for src/lib/syncMath.js - run with `npm run test:sync` (no framework needed). */
import assert from 'node:assert/strict';
import { combineProbes, expectedPosition, planCorrection, probeSample, smoothDrift, steer, SYNC_PARAMS } from '../src/lib/syncMath.js';

let passed = 0;
const test = (name, fn) => {
  fn();
  passed += 1;
  console.log(`  ok  ${name}`);
};

test('probeSample: symmetric delay recovers the true offset exactly', () => {
  // local clock is 500 ms BEHIND the server; one-way delay 40 ms each way
  const trueOffset = 500;
  const t0 = 1000; // local
  const serverTime = t0 + 40 + trueOffset; // server reads its clock after the up-leg
  const t1 = t0 + 80; // local, after both legs
  const s = probeSample(t0, t1, serverTime);
  assert.equal(s.rtt, 80);
  assert.equal(s.offset, trueOffset);
});

test('probeSample: asymmetric delay errs by at most rtt/2', () => {
  const trueOffset = 0;
  const up = 10;
  const down = 190;
  const s = probeSample(0, up + down, up + trueOffset);
  assert.ok(Math.abs(s.offset - trueOffset) <= s.rtt / 2);
});

test('combineProbes: prefers low-RTT samples over a lucky-looking high-RTT one', () => {
  const r = combineProbes([
    { rtt: 40, offset: 100 },
    { rtt: 45, offset: 102 },
    { rtt: 400, offset: 300 }, // slow, unreliable
    { rtt: 380, offset: -200 },
  ]);
  assert.ok(Math.abs(r.offset - 101) < 2);
  assert.equal(r.rtt, 40);
  assert.equal(r.n, 4);
});

test('combineProbes: empty / invalid input yields null', () => {
  assert.equal(combineProbes([]), null);
  assert.equal(combineProbes([{ rtt: NaN, offset: 1 }]), null);
});

test('expectedPosition: extrapolates only while playing', () => {
  assert.equal(expectedPosition({ position: 10, sampledAt: 1000, isPlaying: true }, 3500), 12.5);
  assert.equal(expectedPosition({ position: 10, sampledAt: 1000, isPlaying: false }, 3500), 10);
  // a clock that is slightly behind must never move the target backwards
  assert.equal(expectedPosition({ position: 10, sampledAt: 1000, isPlaying: true }, 900), 10);
});

test('steer: dead band, proportional rate, clamp, hard seek', () => {
  assert.equal(steer(0.01).action, 'none');
  const ahead = steer(0.1); // guest ahead -> slow down
  assert.equal(ahead.action, 'rate');
  assert.ok(ahead.rate < 1 && ahead.rate >= 1 - SYNC_PARAMS.maxRateDelta);
  const behind = steer(-0.1); // guest behind -> speed up
  assert.ok(behind.rate > 1 && behind.rate <= 1 + SYNC_PARAMS.maxRateDelta);
  assert.equal(steer(0.3).rate, 1 - SYNC_PARAMS.maxRateDelta, 'saturates at the cap');
  assert.equal(steer(-0.6).action, 'rate', 'a 0.6 s error is caught up with speed, not a seek');
  assert.equal(steer(-0.6).rate, 1 + SYNC_PARAMS.maxRateDelta);
  assert.equal(steer(-2).action, 'seek');
  assert.equal(steer(2).action, 'seek');
});

test('steer: a 5% rate nudge closes a 200 ms error in about 4 s (inaudible correction)', () => {
  let drift = 0.2;
  let t = 0;
  while (Math.abs(drift) > SYNC_PARAMS.deadband && t < 30) {
    drift += (steer(drift).rate - 1) * 0.25; // 250 ms control tick
    t += 0.25;
  }
  assert.ok(t < 8, `converged in ${t}s`);
});

test('smoothDrift: first sample passes through, later ones are damped', () => {
  assert.equal(smoothDrift(null, 0.4), 0.4);
  const v = smoothDrift(0, 1);
  assert.ok(v > 0 && v < 1);
});

test('planCorrection: a joining guest may seek at once, a steady guest needs confirmation', () => {
  const joining = planCorrection(5, 1000, { first: true, overCount: 0, seekTimes: [] });
  assert.equal(joining.action, 'seek');
  let st = { first: false, overCount: 0, seekTimes: [], lastSeekAt: -Infinity };
  let r = planCorrection(2, 1000, st);
  assert.equal(r.action, 'rate', 'first over-threshold sample: only speed correction');
  r = planCorrection(2, 1250, r.state);
  assert.equal(r.action, 'rate');
  r = planCorrection(2, 1500, r.state);
  assert.equal(r.action, 'seek', 'third consecutive sample confirms it');
});

test('planCorrection: seeks are rate limited (cooldown + budget)', () => {
  let st = { first: false, overCount: 0, seekTimes: [], lastSeekAt: -Infinity };
  let seeks = 0;
  // 60 s of a guest that is permanently 3 s off, sampled every 250 ms
  for (let t = 0; t < 60000; t += 250) {
    const r = planCorrection(3, t, st);
    st = r.state;
    if (r.action === 'seek') seeks += 1;
  }
  assert.ok(seeks <= 2 * SYNC_PARAMS.seekBudget.count, `${seeks} seeks in 60 s`);
});

test('iPhone model: every seek lands 0.7 s off - must converge by speed steering, not a seek storm', () => {
  // The recorded failure: drift stuck at ~0.7 s, 256 seeks, playbackRate never leaving 1.000.
  let drift = 0.7;
  let st = { first: false, overCount: 0, seekTimes: [], lastSeekAt: -Infinity };
  let seeks = 0;
  let t = 0;
  let ema = null;
  for (; t < 40000 && Math.abs(drift) > SYNC_PARAMS.deadband * 1.5; t += 250) {
    ema = smoothDrift(ema, drift);
    const r = planCorrection(ema, t, st);
    st = r.state;
    if (r.action === 'seek') {
      seeks += 1;
      drift = 0.7; // the seek lands 0.7 s off again
      ema = null;
    } else {
      drift += (r.rate - 1) * 0.25;
    }
  }
  assert.equal(seeks, 0, 'no seek needed for a 0.7 s error');
  assert.ok(t < 15000, `converged in ${t / 1000}s`);
});

test('iPhone model: even a 2 s landing error settles with a handful of seeks, not hundreds', () => {
  let drift = 2;
  let st = { first: false, overCount: 0, seekTimes: [], lastSeekAt: -Infinity };
  let seeks = 0;
  let ema = null;
  let t = 0;
  for (; t < 120000; t += 250) {
    ema = smoothDrift(ema, drift);
    const r = planCorrection(ema, t, st);
    st = r.state;
    if (r.action === 'seek') {
      seeks += 1;
      drift = 2;
      ema = null;
    } else {
      drift += (r.rate - 1) * 0.25;
    }
    if (Math.abs(drift) <= SYNC_PARAMS.deadband * 1.5) break;
  }
  assert.ok(seeks <= 4, `${seeks} seeks`);
  assert.ok(Math.abs(drift) <= SYNC_PARAMS.deadband * 1.5, `ended at ${drift}`);
});

console.log(`\n${passed} tests passed`);
