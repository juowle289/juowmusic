/** Unit tests for src/lib/syncMath.js - run with `npm run test:sync` (no framework needed). */
import assert from 'node:assert/strict';
import { combineProbes, expectedPosition, probeSample, steer, SYNC_PARAMS } from '../src/lib/syncMath.js';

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
  assert.equal(steer(-0.6).action, 'seek');
  assert.equal(steer(0.6).action, 'seek');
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

console.log(`\n${passed} tests passed`);
