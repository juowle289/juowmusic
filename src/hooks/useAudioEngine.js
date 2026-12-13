import { useEffect, useRef } from "react";

// How long the crossfade/preload window is, in seconds. This is also what
// makes playback gapless even when the fade itself is barely audible: the
// NEXT track is fully loaded and already playing quietly in the background
// well before the current one ends, so there's never a moment where
// playback has to stop and wait on a fresh network fetch.
const CROSSFADE_SECONDS = 5;
const PLAYBACK_FADE_SECONDS = 0.5;

/**
 * Owns two <audio> elements and swaps which one is "live" for true
 * crossfade + gapless playback, instead of the classic single-<audio>
 * approach where switching tracks means stopping, swapping `src`, and
 * re-buffering (the audible "gap" between songs most homemade players have).
 *
 * Each element gets its own persistent Web Audio graph:
 *   source -> trackGain -> masterGain -> analyser -> destination
 * `trackGain` is what actually performs the crossfade ramp, and doubles as
 * the loudness-normalization control (its "full" value is that track's
 * computed gain from useLoudnessGain, not a flat 1) - so a quiet track
 * fading in and a loud one fading out land at a matched perceived volume,
 * not just cross-dissolved at their raw, mismatched levels.
 *
 * `createMediaElementSource()` can only ever be called ONCE for a given
 * <audio> element for its entire lifetime, so each graph is cached
 * directly on the DOM node itself (survives React StrictMode's
 * mount->unmount->remount in dev, which a plain ref would not).
 */
export default function useAudioEngine({
  crossfadeEnabled,
  activeGain,
  upcomingGain,
  nextTrack,
  onTimeUpdate,
  onDurationChange,
  onEnded,
  onAutoAdvance,
  onPlaybackError,
  onPlaybackStarted,
  onContextStalled,
}) {
  const audioARef = useRef(null);
  const audioBRef = useRef(null);
  const audioRefs = { A: audioARef, B: audioBRef };

  const ctxRef = useRef(null);
  const playbackGainRef = useRef(null);
  const masterGainRef = useRef(null);
  const analyserRef = useRef(null);
  const pauseTimerRef = useRef(null);
  const activeKeyRef = useRef("A");
  const crossfadingRef = useRef(false);
  const lastAutoAdvancedSlugRef = useRef(null);

  const crossfadeEnabledRef = useRef(crossfadeEnabled);
  const activeGainRef = useRef(activeGain);
  const upcomingGainRef = useRef(upcomingGain);
  const nextTrackRef = useRef(nextTrack);
  const callbacksRef = useRef({
    onTimeUpdate,
    onDurationChange,
    onEnded,
    onAutoAdvance,
    onPlaybackError,
    onPlaybackStarted,
    onContextStalled,
  });

  useEffect(() => {
    crossfadeEnabledRef.current = crossfadeEnabled;
  }, [crossfadeEnabled]);
  useEffect(() => {
    upcomingGainRef.current = upcomingGain;
  }, [upcomingGain]);
  useEffect(() => {
    nextTrackRef.current = nextTrack;
  }, [nextTrack]);
  useEffect(() => {
    callbacksRef.current = {
      onTimeUpdate,
      onDurationChange,
      onEnded,
      onAutoAdvance,
      onPlaybackError,
      onPlaybackStarted,
      onContextStalled,
    };
  });

  // The active track's gain can change independently (loudness measurement
  // resolves async, after the track is already playing) - when it does,
  // and we're not mid-crossfade, push it straight onto the live graph.
  useEffect(() => {
    activeGainRef.current = activeGain;
    if (crossfadingRef.current) return;
    const graph = graphFor(activeKeyRef.current);
    if (graph && ctxRef.current) {
      graph.trackGain.gain.setValueAtTime(
        activeGain,
        ctxRef.current.currentTime,
      );
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGain]);

  function ensureContext() {
    if (ctxRef.current) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    const ctx = new AudioCtx();
    const masterGain = ctx.createGain();
    const playbackGain = ctx.createGain();
    const analyser = ctx.createAnalyser();
    analyser.fftSize = 64;
    analyser.smoothingTimeConstant = 0.75;
    playbackGain.gain.value = 0;
    playbackGain.connect(masterGain);
    masterGain.connect(analyser);
    analyser.connect(ctx.destination);
    // iOS "interrupts" a Web Audio context when another page audio source (a YouTube iframe, a call)
    // takes the audio session. A media element routed through it then plays into silence until the
    // context is resumed - which needs a tap. Surface that instead of staying mute.
    ctx.onstatechange = () => {
      if (ctx.state === "interrupted") callbacksRef.current.onContextStalled?.();
    };
    ctxRef.current = ctx;
    playbackGainRef.current = playbackGain;
    masterGainRef.current = masterGain;
    analyserRef.current = analyser;
  }

  function rampPlaybackGain(target) {
    const ctx = ctxRef.current;
    const param = playbackGainRef.current?.gain;
    if (!ctx || !param) return false;

    const now = ctx.currentTime;
    if (typeof param.cancelAndHoldAtTime === "function") {
      param.cancelAndHoldAtTime(now);
    } else {
      const currentValue = param.value;
      param.cancelScheduledValues(now);
      param.setValueAtTime(currentValue, now);
    }
    param.linearRampToValueAtTime(target, now + PLAYBACK_FADE_SECONDS);
    return true;
  }

  function graphFor(key) {
    const audio = audioRefs[key].current;
    if (!audio) return null;
    if (audio._engineGraph) return audio._engineGraph;

    ensureContext();
    try {
      const source = ctxRef.current.createMediaElementSource(audio);
      const trackGain = ctxRef.current.createGain();
      trackGain.gain.value =
        key === activeKeyRef.current ? activeGainRef.current : 0;
      source.connect(trackGain);
      trackGain.connect(playbackGainRef.current);
      const graph = { source, trackGain };
      audio._engineGraph = graph;
      return graph;
    } catch {
      // Graph creation can fail (e.g. already attached elsewhere). Playback
      // still works via the plain <audio> element - just without gain
      // control, so that element's volume/crossfade/normalization are
      // silently skipped rather than crashing anything.
      audio._engineGraph = null;
      return null;
    }
  }

  function otherKey(key) {
    return key === "A" ? "B" : "A";
  }

  // --- Wire up permanent per-element listeners once on mount --------------
  useEffect(() => {
    const cleanups = ["A", "B"].map((key) => {
      const audio = audioRefs[key].current;
      if (!audio) return () => {};

      const isActive = () => activeKeyRef.current === key;

      const onTime = () => {
        if (!isActive()) return;
        callbacksRef.current.onTimeUpdate(audio.currentTime);

        if (crossfadingRef.current || !crossfadeEnabledRef.current) return;
        const remaining = audio.duration - audio.currentTime;
        if (
          !Number.isFinite(remaining) ||
          remaining > CROSSFADE_SECONDS ||
          remaining <= 0
        )
          return;
        const next = nextTrackRef.current;
        if (!next) return; // last track in the queue - let it play out naturally
        startCrossfade(next, remaining);
      };
      const onLoadedMeta = () => {
        if (isActive()) callbacksRef.current.onDurationChange(audio.duration);
      };
      const onTrackEnded = () => {
        if (!isActive() || crossfadingRef.current) return;
        // Crossfade didn't handle this transition (disabled, or no next
        // track was known in time) - fall back to a plain hard switch.
        callbacksRef.current.onEnded();
      };
      const onError = () => {
        if (isActive()) callbacksRef.current.onPlaybackError();
      };

      audio.addEventListener("timeupdate", onTime);
      audio.addEventListener("loadedmetadata", onLoadedMeta);
      audio.addEventListener("ended", onTrackEnded);
      audio.addEventListener("error", onError);
      return () => {
        audio.removeEventListener("timeupdate", onTime);
        audio.removeEventListener("loadedmetadata", onLoadedMeta);
        audio.removeEventListener("ended", onTrackEnded);
        audio.removeEventListener("error", onError);
      };
    });
    return () => cleanups.forEach((fn) => fn());
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function startCrossfade(next, availableSeconds) {
    ensureContext();
    crossfadingRef.current = true;

    const fromKey = activeKeyRef.current;
    const toKey = otherKey(fromKey);
    const fromAudio = audioRefs[fromKey].current;
    const toAudio = audioRefs[toKey].current;
    const fromGraph = graphFor(fromKey);
    const toGraph = graphFor(toKey);
    const targetGain = upcomingGainRef.current ?? 1;
    const duration = Math.max(
      0.3,
      Math.min(CROSSFADE_SECONDS, availableSeconds),
    );
    const now = ctxRef.current.currentTime;

    toAudio.src = next.audioSrc;
    toAudio.currentTime = 0;
    if (toGraph) toGraph.trackGain.gain.setValueAtTime(0, now);
    toAudio.play().catch(() => {});

    if (fromGraph) {
      fromGraph.trackGain.gain.cancelScheduledValues(now);
      fromGraph.trackGain.gain.setValueAtTime(
        fromGraph.trackGain.gain.value,
        now,
      );
      fromGraph.trackGain.gain.linearRampToValueAtTime(0, now + duration);
    }
    if (toGraph) {
      toGraph.trackGain.gain.cancelScheduledValues(now);
      toGraph.trackGain.gain.linearRampToValueAtTime(
        targetGain,
        now + duration,
      );
    }

    window.setTimeout(() => {
      fromAudio.pause();
      fromAudio.currentTime = 0;
      activeKeyRef.current = toKey;
      crossfadingRef.current = false;
      lastAutoAdvancedSlugRef.current = next.slug;
      // Pass the real, already-in-progress currentTime/duration of `toAudio`
      // through to the caller's onAutoAdvance in the SAME call that swaps
      // `currentSong` - not as a separate onDurationChange call beforehand,
      // since that value would just get stomped back to 0 a moment later by
      // whatever store action onAutoAdvance triggers to change tracks
      // (that action has its own, separate reset-to-0 default it applies
      // for the *normal* skip-button case, which runs unconditionally
      // unless it's told otherwise here).
      callbacksRef.current.onAutoAdvance({
        currentTime: Number.isFinite(toAudio.currentTime)
          ? toAudio.currentTime
          : 0,
        duration: Number.isFinite(toAudio.duration) ? toAudio.duration : 0,
      });
    }, duration * 1000);
  }

  return {
    audioARef,
    audioBRef,

    /** Hard-loads a track into the currently-active buffer - used for the
     * very first track, and any user-initiated change (skip/prev/queue
     * click) where an instant switch is correct, not a fade. If this slug
     * is the one a crossfade *just* auto-advanced to, it's a no-op - that
     * audio is already playing correctly in place. */
    loadTrack(track) {
      if (lastAutoAdvancedSlugRef.current === track.slug) {
        lastAutoAdvancedSlugRef.current = null;
        return;
      }
      ensureContext();
      const key = activeKeyRef.current;
      const audio = audioRefs[key].current;
      if (!audio) return;
      audio.src = track.audioSrc;
      audio.load();
      const graph = graphFor(key);
      if (graph)
        graph.trackGain.gain.setValueAtTime(
          activeGainRef.current,
          ctxRef.current.currentTime,
        );
    },

    play() {
      if (pauseTimerRef.current) {
        window.clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = null;
      }
      ensureContext();
      const ctx = ctxRef.current;
      ctx?.resume?.()?.catch?.(() => {});
      rampPlaybackGain(1);
      const audio = audioRefs[activeKeyRef.current].current;
      // `err` tells a browser autoplay block (NotAllowedError: nobody has clicked
      // the page yet) apart from a harmless interruption (play() cut short by pause()).
      audio
        ?.play()
        .then(() => {
          callbacksRef.current.onPlaybackStarted?.();
          // The element is "playing" but, if the context never got running, nothing is audible.
          if (ctx && ctx.state !== "running") {
            setTimeout(() => {
              if (ctx.state !== "running") callbacksRef.current.onContextStalled?.();
            }, 500);
          }
        })
        .catch((err) => callbacksRef.current.onPlaybackError(err));
    },

    /** Call from a click/tap handler. Browsers refuse to start audio until the
     * person has interacted with the page (Safari/iOS even want each <audio>
     * element "touched" inside a gesture) - a Listening Party guest who arrives via
     * an invite link has not, so their room stayed silent. This resumes the audio
     * context and primes any element that has no track yet with a silent clip. */
    unlock() {
      ensureContext();
      ctxRef.current?.resume?.();
      const SILENT = 'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEARKwAAIhYAQACABAAZGF0YQAAAAA=';
      for (const key of ['A', 'B']) {
        const a = audioRefs[key].current;
        if (!a || a.currentSrc) continue; // already holds a real track: play() will start it
        a.src = SILENT;
        a.play()
          .then(() => {
            if (a.src === SILENT) {
              a.pause();
              a.removeAttribute('src');
              a.load();
            }
          })
          .catch(() => {});
      }
    },

    pause() {
      // A crossfade in progress should stop dead on manual pause rather
      // than keep fading in the background while the UI reads "paused".
      const activeAudio = audioRefs[activeKeyRef.current].current;
      const otherAudio = crossfadingRef.current
        ? audioRefs[otherKey(activeKeyRef.current)].current
        : null;

      if (!rampPlaybackGain(0)) {
        activeAudio?.pause();
        otherAudio?.pause();
        return;
      }

      if (pauseTimerRef.current) window.clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = window.setTimeout(() => {
        activeAudio?.pause();
        otherAudio?.pause();
        pauseTimerRef.current = null;
      }, PLAYBACK_FADE_SECONDS * 1000);
    },

    seek(time) {
      const audio = audioRefs[activeKeyRef.current].current;
      if (!audio) return;
      if (audio.readyState >= 1) {
        // HAVE_METADATA or better - safe to set immediately.
        audio.currentTime = time;
      } else {
        // No metadata yet (e.g. seek requested right after switching
        // tracks) - setting currentTime now is unreliable across browsers
        // and can get silently reset back to 0 once metadata *does* load.
        // Defer the actual seek to the moment it becomes safe.
        const onLoadedMeta = () => {
          audio.currentTime = time;
          audio.removeEventListener("loadedmetadata", onLoadedMeta);
        };
        audio.addEventListener("loadedmetadata", onLoadedMeta);
      }
    },

    /** Live playback position (s) of the audible element - finer than the
     * ~4 Hz timeupdate events, which Listening Party sync needs. */
    getCurrentTime() {
      return audioRefs[activeKeyRef.current].current?.currentTime ?? 0;
    },

    /** Listening Party drift correction: a few-percent speed change is
     * inaudible (pitch is preserved), unlike a hard seek. */
    setPlaybackRate(rate) {
      for (const key of ['A', 'B']) {
        const audio = audioRefs[key].current;
        if (audio && audio.playbackRate !== rate) audio.playbackRate = rate;
      }
    },

    /** Output latency (ms) the browser reports for this device (Bluetooth
     * speakers are typically 100-250 ms behind a wired output). 0 if unknown. */
    getOutputLatency() {
      const ctx = ctxRef.current;
      if (!ctx) return 0;
      return ((ctx.outputLatency || 0) + (ctx.baseLatency || 0)) * 1000;
    },

    setVolume(volume) {
      ensureContext();
      if (masterGainRef.current) masterGainRef.current.gain.value = volume;
    },

    getAnalyser() {
      return analyserRef.current;
    },
  };
}
