import { useEffect, useState } from 'react';
import { requestAnalysis } from '@/utils/playbackEngine';

// The loudness target and clamp live next to the analysis itself (utils/playbackEngine.js).

// Module-level cache: once a track's loudness has been measured, reuse the
// result - replaying the same song shouldn't re-fetch and re-decode the
// whole audio file again just to recompute the same number.
const cache = new Map();

/**
 * Downloads and decodes a track (same approach as useWaveform - a separate
 * fetch from what the <audio> element itself streams, since decodeAudioData
 * needs the full buffer up front) and measures its RMS loudness, returning
 * a gain multiplier that brings it toward `TARGET_RMS`. Quiet tracks get
 * boosted, already-loud tracks get pulled down slightly - so back-to-back
 * songs in the queue land at roughly the same perceived volume instead of
 * one being jarringly louder or quieter than the next.
 *
 * Returns 1 (no adjustment) while the measurement is still in flight or if
 * decoding fails for any reason (unsupported format, CORS, etc.) - playback
 * itself is never blocked on this.
 */
export default function useLoudnessGain(audioSrc) {
  const [gain, setGain] = useState(() => cache.get(audioSrc) ?? 1);

  useEffect(() => {
    if (!audioSrc) {
      setGain(1);
      return undefined;
    }

    const cached = cache.get(audioSrc);
    if (cached != null) {
      setGain(cached);
      return undefined;
    }

    setGain(1);
    let cancelled = false;

    // One shared, queued fetch + decode per song (also feeds the waveform): it starts after the
    // song that is beginning has had the network and the main thread to itself, and is dropped
    // when this song is skipped before its turn.
    const request = requestAnalysis(audioSrc);
    request.promise.then((result) => {
      if (cancelled) return;
      if (result) {
        cache.set(audioSrc, result.gain);
        setGain(result.gain);
      } else {
        setGain(1);
      }
    });

    return () => {
      cancelled = true;
      request.release();
    };
  }, [audioSrc]);

  return gain;
}
