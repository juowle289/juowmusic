import { isYouTubeSong } from '@/lib/partySong';

/* ============================================================================
 * Framework-free building blocks of the playback engine (hooks/useAudioEngine.js is the React
 * adapter that owns the two <audio> elements and the Web Audio graph).
 *
 *   1. getPlaybackSource   - what can actually be played for a song, and the "no audio" flag
 *   2. glideTo / curves    - level changes that never step (a step in a gain is an audible click)
 *   3. requestAnalysis     - ONE queued download + decode per song for loudness AND waveform
 * ========================================================================= */

/* ---------------------------------------------------------------------------
 * 1. What can be played
 * ------------------------------------------------------------------------ */

/**
 * The single answer to "how does this song play?", so the player, the queue and the party all
 * agree:
 *   kind          'audio'   an MP3 this page plays itself
 *                 'youtube' no MP3, but a YouTube video the room's own player shows
 *                 'none'    nothing to play yet (a catalogue entry that has no MP3 uploaded)
 *   hasAudio      there is an MP3
 *   noAudio       FLAG FOR THE UI: a song is loaded but has no MP3 - show "no audio for this
 *                 song yet" where the seek bar would be (and keep the player on screen)
 *   canPlayHere   Play can start sound in this page
 *   canStartParty a listening party can play it (MP3, or the YouTube video)
 */
export function getPlaybackSource(song) {
  if (!song) return { kind: 'none', hasAudio: false, noAudio: false, canPlayHere: false, canStartParty: false };
  const hasAudio = Boolean(song.audioSrc);
  const kind = hasAudio ? 'audio' : isYouTubeSong(song) ? 'youtube' : 'none';
  return { kind, hasAudio, noAudio: !hasAudio, canPlayHere: hasAudio, canStartParty: kind !== 'none' };
}

/* ---------------------------------------------------------------------------
 * 1b. Device policy
 * ------------------------------------------------------------------------ */

/** iPhone / iPad. Every iOS browser is WebKit; iPadOS reports itself as a Mac with a touch screen. */
export function isIOSDevice() {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /iPad|iPhone|iPod/.test(ua) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

/**
 * On iOS the <audio> elements play DIRECTLY: no createMediaElementSource, no Web Audio graph.
 *
 * Why: routing an element through an AudioContext makes iOS Safari feed the output from the
 * context (resampled to the device rate, dependent on the context staying `running` - the engine
 * already needs a workaround for iOS "interrupting" it), on top of the media pipeline that is
 * already streaming the MP3. In a listening party that is exactly where it hurts: the element is
 * seeked and re-buffered while the graph keeps pulling from it. Direct output removes that whole
 * layer.
 *
 * What is given up on iOS: loudness normalisation, the crossfade (it IS the gain ramps), the
 * fade-in/out on play/pause, and the in-app volume slider (iOS ignores `audio.volume` anyway; the
 * hardware buttons set the level). An element that was ever connected to a graph can never be
 * disconnected, so this is decided once per device, not per route. Flip to false to go back.
 */
export const IOS_DIRECT_OUTPUT = true;
export const usesDirectOutput = () => IOS_DIRECT_OUTPUT && isIOSDevice();

/**
 * Downloading and fully decoding an MP3 only to draw a waveform / measure loudness is skipped on
 * iOS (RAM and main thread: a 4-minute song decodes to ~85 MB) and inside a listening party,
 * where the main thread and the network belong to keeping playback in sync.
 */
export function analysisDisabled() {
  if (typeof window === 'undefined') return true;
  return isIOSDevice() || /^\/party(\/|$)/.test(window.location.pathname);
}

/* ---------------------------------------------------------------------------
 * 2. Click-free level changes
 * ------------------------------------------------------------------------ */

/** How fast a track's loudness correction settles (seconds, as an exponential time constant). */
export const GAIN_GLIDE_TC = 0.35;
/** Volume slider smoothing (seconds). Short: it must still feel instant. */
export const VOLUME_TC = 0.03;

/**
 * Moves an AudioParam to `value` smoothly, starting from wherever it is RIGHT NOW (also in the
 * middle of an earlier ramp). Setting `param.value` / `setValueAtTime` instead jumps the level in
 * one sample, which is heard as a click - that was the "bụp" when a track's loudness measurement
 * arrived seconds into the song, and while dragging the volume.
 */
export function glideTo(param, value, now, timeConstant = GAIN_GLIDE_TC) {
  const current = param.value;
  if (typeof param.cancelAndHoldAtTime === 'function') {
    param.cancelAndHoldAtTime(now);
  } else {
    // Safari / Firefox: no "hold" - pin the present value ourselves.
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
  }
  param.setTargetAtTime(value, now, timeConstant);
}

/**
 * Equal-power crossfade curves: cos / sin keep the combined loudness constant through the whole
 * fade. A straight line fades both tracks linearly and the middle of the fade is audibly quieter
 * (about -3 dB), which sounds like the music "ducking" at every song change.
 */
export function equalPowerCurves(fromGain, toGain, points = 64) {
  const out = new Float32Array(points);
  const incoming = new Float32Array(points);
  for (let i = 0; i < points; i += 1) {
    const x = i / (points - 1);
    out[i] = Math.cos((x * Math.PI) / 2) * fromGain;
    incoming[i] = Math.sin((x * Math.PI) / 2) * toGain;
  }
  return { out, in: incoming };
}

/* ---------------------------------------------------------------------------
 * 3. Track analysis (loudness gain + waveform) - one download, one decode, one at a time
 * ------------------------------------------------------------------------ */

// A "comfortable middle" RMS level every track is nudged toward. Not LUFS - a practical reference
// for matching the songs of this catalogue against each other.
const TARGET_RMS = 0.14;
// How hard normalisation may push a track: smooth the jumps BETWEEN tracks, never fight a
// track's own dynamics.
const MIN_GAIN = 0.55;
const MAX_GAIN = 1.6;
const BAR_COUNT = 150;
// The analysis starts this long after it is asked for, so the song that is just starting gets the
// network and the main thread to itself first.
const ANALYSIS_DELAY_MS = 600;

const results = new Map(); // src -> { gain, bars }
const jobs = new Map(); // src -> job (queued or running)
const queue = [];
let running = false;
let decoderCtx = null;

/** Already-measured result, or null. Synchronous - for a first render. */
export function peekAnalysis(src) {
  return results.get(src) ?? null;
}

/**
 * Asks for the loudness gain and the waveform of `src`. Returns `{ promise, release }`:
 * `promise` resolves to `{ gain, bars }` (or null if it could not be analysed), `release()` says
 * "I no longer need it" - a job nobody waits for any more is never started, or its download is
 * aborted, so skipping through songs does not leave a pile of whole-file downloads behind.
 *
 * Why this exists: the loudness hook and the waveform hook used to fetch and fully decode the
 * same MP3 SEPARATELY (plus the next track's loudness, plus the <audio> element's own stream),
 * each with its own AudioContext, and the waveform loop walked every one of ~10 million samples
 * on the main thread. All of that landed exactly when a song started - the audible stutter.
 * Now: one fetch, one decode on a shared offline context (no audio hardware involved), a strided
 * pass over the samples, strictly one song at a time, starting after ANALYSIS_DELAY_MS.
 */
export function requestAnalysis(src) {
  if (!src) return { promise: Promise.resolve(null), release() {} };
  const hit = results.get(src);
  if (hit) return { promise: Promise.resolve(hit), release() {} };
  // Not measured yet, and not worth the cost here (see analysisDisabled): playback does not
  // depend on it - the seek bar stays plain and the loudness stays 1.
  if (analysisDisabled()) return { promise: Promise.resolve(null), release() {} };

  let job = jobs.get(src);
  if (!job) {
    job = { src, waiters: 0, started: false, controller: new AbortController(), resolve: null, promise: null };
    job.promise = new Promise((resolve) => {
      job.resolve = resolve;
    });
    jobs.set(src, job);
    queue.push(job);
    pump();
  }
  job.waiters += 1;

  let released = false;
  return {
    promise: job.promise,
    release() {
      if (released) return;
      released = true;
      job.waiters -= 1;
      if (job.waiters <= 0 && job.started && !job.done) {
        // Mid-download and nobody cares: stop it (and forget the job, so a later request restarts).
        if (jobs.get(job.src) === job) jobs.delete(job.src);
        job.controller.abort();
      }
    },
  };
}

function finish(job, result) {
  job.done = true;
  if (jobs.get(job.src) === job) jobs.delete(job.src);
  job.resolve(result);
}

function pump() {
  if (running) return;
  const job = queue.shift();
  if (!job) return;
  running = true;
  runJob(job).finally(() => {
    running = false;
    pump();
  });
}

async function runJob(job) {
  try {
    if (job.waiters <= 0) return finish(job, null); // asked for, then given up on, before its turn
    await new Promise((resolve) => setTimeout(resolve, ANALYSIS_DELAY_MS));
    if (job.waiters <= 0) return finish(job, null);
    job.started = true;
    const result = await analyse(job.src, job.controller.signal);
    results.set(job.src, result);
    return finish(job, result);
  } catch {
    // Unsupported format, CORS, aborted, offline...: playback never depends on this.
    return finish(job, null);
  }
}

/** decodeAudioData: promise form everywhere new, callback form on old Safari. */
function decode(ctx, bytes) {
  return new Promise((resolve, reject) => {
    const maybe = ctx.decodeAudioData(bytes, resolve, reject);
    if (maybe && typeof maybe.then === 'function') maybe.then(resolve, reject);
  });
}

async function analyse(src, signal) {
  const response = await fetch(src, { signal });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  const bytes = await response.arrayBuffer();

  // An OfflineAudioContext only decodes: it opens no audio device, so it can neither hit the
  // browser's limit on live AudioContexts nor disturb the audio session the player is using.
  if (!decoderCtx) {
    const Offline = window.OfflineAudioContext || window.webkitOfflineAudioContext;
    decoderCtx = new Offline(1, 1, 44100);
  }
  const buffer = await decode(decoderCtx, bytes);
  if (signal.aborted) throw new Error('aborted');

  const raw = buffer.getChannelData(0);
  const n = raw.length;

  // Loudness: RMS over ~200k evenly spaced samples (converges to the full-file value).
  const rmsStep = Math.max(1, Math.floor(n / 200000)) | 1;
  let sumSquares = 0;
  let count = 0;
  for (let i = 0; i < n; i += rmsStep) {
    sumSquares += raw[i] * raw[i];
    count += 1;
  }
  const rms = Math.sqrt(sumSquares / Math.max(1, count)) || 0.0001;
  const gain = Math.min(MAX_GAIN, Math.max(MIN_GAIN, TARGET_RMS / rms));

  // Waveform: mean |sample| per bar from ~400 evenly spaced samples per bar. (The old version
  // read every sample of the file, ~10 million iterations for a 4-minute song.) An odd stride
  // avoids locking onto a periodic bass note.
  const block = Math.max(1, Math.floor(n / BAR_COUNT));
  const step = Math.max(1, Math.floor(block / 400)) | 1;
  const peaks = new Array(BAR_COUNT);
  let max = 0;
  for (let b = 0; b < BAR_COUNT; b += 1) {
    const start = b * block;
    const end = Math.min(n, start + block);
    let sum = 0;
    let samples = 0;
    for (let j = start; j < end; j += step) {
      sum += Math.abs(raw[j]);
      samples += 1;
    }
    const value = samples ? sum / samples : 0;
    peaks[b] = value;
    if (value > max) max = value;
  }
  const bars = peaks.map((v) => v / (max || 1));

  return { gain, bars };
}
