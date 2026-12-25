import { useEffect, useRef } from "react";
import { equalPowerCurves, glideTo, GAIN_GLIDE_TC, VOLUME_TC, usesDirectOutput } from "@/utils/playbackEngine";

// How long the crossfade/preload window is, in seconds. This is also what
// makes playback gapless even when the fade itself is barely audible: the
// NEXT track is fully loaded and already playing quietly in the background
// well before the current one ends, so there's never a moment where
// playback has to stop and wait on a fresh network fetch.
const CROSSFADE_SECONDS = 5;
const PLAYBACK_FADE_SECONDS = 0.5;
// The idle <audio> starts loading the NEXT song once this much of the current one has played (or
// a quarter of it, for a short song) - so the crossfade never has to wait on a cold download.
const PRELOAD_AFTER_SECONDS = 15;
// A seek is hidden under a very short dip in level: cutting a waveform mid-cycle is a click.
const SEEK_DIP_SECONDS = 0.02;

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
  const crossfadeTimerRef = useRef(null);
  const crossfadeStateRef = useRef(null); // { fromKey, toKey, token } while a fade is running
  const seekTimerRef = useRef(null);
  const pendingSeekRef = useRef(null); // { time, at } while a dipped seek waits to be applied
  const wantPlayingRef = useRef(false); // what the user asked for (the <audio> may lag behind it)
  // iOS: the elements play straight to the output - no AudioContext, no Web Audio graph (see
  // usesDirectOutput). Everything that needs the graph (loudness glide, fades, crossfade, master
  // volume) is then skipped; the plain element controls remain.
  const directRef = useRef(usesDirectOutput());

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
    // Switched off (a party room, repeat-one, the button) while a fade is running: stop it.
    if (!crossfadeEnabled) cancelCrossfade();
    // eslint-disable-next-line react-hooks/exhaustive-deps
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

  // Timers must not outlive the engine.
  useEffect(
    () => () => {
      window.clearTimeout(crossfadeTimerRef.current);
      window.clearTimeout(pauseTimerRef.current);
      window.clearTimeout(seekTimerRef.current);
    },
    [],
  );

  // The active track's gain can change independently (loudness measurement
  // resolves async, after the track is already playing) - when it does,
  // and we're not mid-crossfade, push it straight onto the live graph.
  useEffect(() => {
    activeGainRef.current = activeGain;
    if (crossfadingRef.current) return;
    const graph = graphFor(activeKeyRef.current);
    if (graph && ctxRef.current) {
      // Glide, never step: this fires seconds into a song, when its loudness measurement lands -
      // a one-sample jump in level there was the audible "bụp".
      glideTo(graph.trackGain.gain, activeGain, ctxRef.current.currentTime, GAIN_GLIDE_TC);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeGain]);

  function ensureContext() {
    if (ctxRef.current || directRef.current) return;
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    // "playback": a bigger output buffer. Music does not need the lowest latency, and a small
    // buffer is what underruns (crackle) when the main thread is busy. The party sync reads the
    // resulting latency back through getOutputLatency().
    const ctx = new AudioCtx({ latencyHint: "playback" });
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

  function rampPlaybackGain(target, seconds = PLAYBACK_FADE_SECONDS) {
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
    param.linearRampToValueAtTime(target, now + seconds);
    return true;
  }

  function graphFor(key) {
    const audio = audioRefs[key].current;
    if (!audio) return null;
    if (audio._engineGraph) return audio._engineGraph;
    if (directRef.current) return null; // iOS: never attach the element to a graph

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

  /** iOS only: make sure the element really plays at normal speed (see IOS_SYNC_PARAMS). */
  function resetRate(audio) {
    if (!directRef.current || !audio) return;
    if (audio.defaultPlaybackRate !== 1) audio.defaultPlaybackRate = 1;
    if (audio.playbackRate !== 1) audio.playbackRate = 1;
  }

  /** Forgets a dipped seek that has not been applied yet, so its timer cannot fire later (on the
   * next song, or over a newer seek). Brings the level back if the dip had lowered it. */
  function dropPendingSeek() {
    if (seekTimerRef.current === null) return;
    window.clearTimeout(seekTimerRef.current);
    seekTimerRef.current = null;
    pendingSeekRef.current = null;
    if (wantPlayingRef.current) rampPlaybackGain(1, SEEK_DIP_SECONDS * 2);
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

        if (directRef.current || crossfadingRef.current || !crossfadeEnabledRef.current) return;
        const next = nextTrackRef.current;
        // Only an MP3 can be faded into. A YouTube / no-audio song (a party queue can hold them) is
        // reached by the normal end-of-track switch instead - fading into an empty source used to
        // cut the current song short for nothing.
        if (!next?.audioSrc) return; // last track, or nothing to fade into: let it play out
        const remaining = audio.duration - audio.currentTime;
        if (!Number.isFinite(remaining) || remaining <= 0) return;
        if (remaining > CROSSFADE_SECONDS) {
          // Not yet time to fade - but time to start fetching what comes next.
          if (audio.currentTime >= Math.min(PRELOAD_AFTER_SECONDS, audio.duration * 0.25)) preloadNext(next);
          return;
        }
        // Fade only into something that is ready to play. Starting the fade on an element that is
        // still loading made the outgoing song fade to silence with nothing coming in (a gap or
        // "stutter" at the song change). If it is still loading, wait - the next timeupdate asks
        // again; with under a second left, go anyway. A source that failed to load is skipped:
        // the song then just ends normally and the player hard-switches.
        const incoming = audioRefs[otherKey(activeKeyRef.current)].current;
        if (incoming?.error) return;
        if (incoming && incoming.dataset.slug !== next.slug) preloadNext(next);
        if ((incoming?.readyState ?? 0) < 3 && remaining > 1) return;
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

  /** Starts loading the NEXT song into the idle <audio> (silent: its gain is 0 and it is never
   * played here), well before the fade. The fade used to set `src` and `play()` in the same
   * breath, five seconds before the end - any network hiccup was then a gap or a stutter. */
  function preloadNext(next) {
    const idleKey = otherKey(activeKeyRef.current);
    const idle = audioRefs[idleKey].current;
    if (!idle || idle.dataset.slug === next.slug) return;
    idle.dataset.slug = next.slug;
    idle.preload = "auto";
    idle.src = next.audioSrc;
    idle.load();
    graphFor(idleKey); // wired in silent now, not in the middle of the fade
  }

  /** Abandons a fade in progress (pause, seek, skip...): the outgoing track returns to its level,
   * the incoming one is silenced and stopped. Without this the fade's own timer still fired a few
   * seconds later and switched songs - even resumed playback - behind the user's back ("giật bài"). */
  function cancelCrossfade() {
    const state = crossfadeStateRef.current;
    if (!state) return;
    crossfadeStateRef.current = null;
    crossfadingRef.current = false;
    window.clearTimeout(crossfadeTimerRef.current);
    crossfadeTimerRef.current = null;

    const ctx = ctxRef.current;
    const fromGraph = audioRefs[state.fromKey].current?._engineGraph;
    const toGraph = audioRefs[state.toKey].current?._engineGraph;
    if (ctx) {
      const now = ctx.currentTime;
      if (fromGraph) glideTo(fromGraph.trackGain.gain, activeGainRef.current, now, 0.05);
      if (toGraph) glideTo(toGraph.trackGain.gain, 0, now, 0.03);
    }
    // Stop the incoming element once it is inaudible (it keeps its preloaded source).
    window.setTimeout(() => {
      const toAudio = audioRefs[state.toKey].current;
      if (!toAudio || activeKeyRef.current === state.toKey) return;
      toAudio.pause();
      toAudio.currentTime = 0;
    }, 150);
  }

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

    const fromGain = activeGainRef.current;
    const token = {};
    crossfadeStateRef.current = { fromKey, toKey, token };

    // Normally loaded already (preloadNext). Only a cold start - a short song, or the queue
    // changed late - sets the source here, and the same source is never set twice: that would
    // restart its download in the middle of the fade.
    if (toAudio.dataset.slug !== next.slug) {
      toAudio.dataset.slug = next.slug;
      toAudio.src = next.audioSrc;
    }
    toAudio.currentTime = 0;

    // Equal-power curves: constant loudness through the whole fade (a straight line dips ~3 dB in
    // the middle). Each side is scaled to its own track's loudness correction.
    const curves = equalPowerCurves(fromGain, targetGain);
    const schedule = (graph, curve, from, to) => {
      if (!graph) return;
      const param = graph.trackGain.gain;
      param.cancelScheduledValues(now);
      try {
        param.setValueCurveAtTime(curve, now, duration);
      } catch {
        param.setValueAtTime(from, now);
        param.linearRampToValueAtTime(to, now + duration);
      }
    };
    schedule(toGraph, curves.in, 0, targetGain);
    schedule(fromGraph, curves.out, fromGain, 0);
    toAudio.play().catch(() => {});

    crossfadeTimerRef.current = window.setTimeout(() => {
      crossfadeTimerRef.current = null;
      if (crossfadeStateRef.current?.token !== token) return; // cancelled meanwhile
      crossfadeStateRef.current = null;
      fromAudio.pause();
      fromAudio.currentTime = 0;
      // The element that just finished still holds a whole decoded song: let go of it.
      fromAudio.removeAttribute("src");
      delete fromAudio.dataset.slug;
      fromAudio.load();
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
      // A song with no MP3 (a YouTube import, or one not uploaded yet) has nothing to load here -
      // the caller shows the "no audio" state (see getPlaybackSource) and keeps the engine quiet.
      if (!track?.audioSrc) {
        cancelCrossfade();
        return;
      }
      // A hard switch (skip / prev / queue click) abandons any fade that was running.
      cancelCrossfade();
      dropPendingSeek(); // a seek still waiting belongs to the previous song
      ensureContext();
      const key = activeKeyRef.current;
      const audio = audioRefs[key].current;
      if (!audio) return;
      audio.dataset.slug = track.slug;
      audio.src = track.audioSrc;
      audio.load();
      resetRate(audio);
      const graph = graphFor(key);
      // Bring the level to this song's by a short glide, never a step (a step is a click).
      if (graph)
        glideTo(
          graph.trackGain.gain,
          activeGainRef.current,
          ctxRef.current.currentTime,
          0.05,
        );
    },

    play() {
      wantPlayingRef.current = true;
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
      resetRate(audio);
      audio
        ?.play()
        .then(() => {
          resetRate(audio);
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
      wantPlayingRef.current = false;
      // Abandoned, not just muted: the fade's own timer would otherwise still fire a few seconds
      // later, switch songs and even resume playback behind a "paused" UI.
      cancelCrossfade();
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
      // A fade started for the old position no longer applies (the next timeupdate starts one
      // again if the new position is still inside the fade window).
      cancelCrossfade();
      dropPendingSeek(); // the newest seek wins
      const level = playbackGainRef.current?.gain;
      if (ctxRef.current && level && wantPlayingRef.current && !audio.paused && audio.readyState >= 1) {
        // Audible seek: dip the level for a few milliseconds around the jump. Cutting a waveform
        // mid-cycle is a click, and a held arrow key / a scrub made it a burst of them ("bụp bụp").
        const requestedAt = performance.now();
        rampPlaybackGain(0, SEEK_DIP_SECONDS);
        pendingSeekRef.current = { time, at: requestedAt };
        seekTimerRef.current = window.setTimeout(() => {
          seekTimerRef.current = null;
          pendingSeekRef.current = null;
          // The song kept playing during the dip: land where the requested position is NOW (the
          // party's drift correction seeks to exact positions).
          const elapsed = ((performance.now() - requestedAt) / 1000) * (audio.playbackRate || 1);
          audio.currentTime = time + elapsed;
          if (wantPlayingRef.current) rampPlaybackGain(1, SEEK_DIP_SECONDS * 2);
        }, SEEK_DIP_SECONDS * 1000 + 5);
        return;
      }
      if (audio.readyState >= 1) {
        // HAVE_METADATA or better - safe to set immediately.
        const wasEnded = audio.ended;
        audio.currentTime = time;
        // A finished element stays stopped after a seek (a party guest following a host who
        // repeats the song): start it again.
        if (wasEnded && wantPlayingRef.current) audio.play().catch(() => {});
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
      const audio = audioRefs[activeKeyRef.current].current;
      // While a seek waits out its dip the element still reports the OLD position; the party host
      // broadcasts this value right after seeking, so report where it is going instead.
      const pending = pendingSeekRef.current;
      if (pending && audio) return pending.time + ((performance.now() - pending.at) / 1000) * (audio.playbackRate || 1);
      return audio?.currentTime ?? 0;
    },

    /** Listening Party drift correction: a few-percent speed change is
     * inaudible (pitch is preserved), unlike a hard seek. */
    setPlaybackRate(rate) {
      // iOS: the speed is never changed (see IOS_SYNC_PARAMS) - on WebKit it distorts the sound.
      const next = directRef.current ? 1 : rate;
      for (const key of ['A', 'B']) {
        const audio = audioRefs[key].current;
        if (audio && audio.playbackRate !== next) audio.playbackRate = next;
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
      // iOS Safari treats element.volume as read-only: `muted` is the only switch that works there.
      // It also covers an element that could not be wired into the Web Audio graph.
      for (const key of ['A', 'B']) {
        const audio = audioRefs[key].current;
        if (audio && (directRef.current || !audio._engineGraph)) audio.muted = volume <= 0;
        else if (audio) audio.muted = false; // graph path: the master gain does it, without a click
      }
      if (directRef.current) {
        // No gain node here: use the element's own volume (iOS ignores it - the hardware buttons
        // set the level there).
        for (const key of ['A', 'B']) {
          const audio = audioRefs[key].current;
          if (audio) audio.volume = volume;
        }
        return;
      }
      ensureContext();
      const master = masterGainRef.current;
      if (!master) return;
      // Smoothed: assigning `.value` per slider tick steps the level (zipper noise, clicks).
      master.gain.setTargetAtTime(volume, ctxRef.current.currentTime, VOLUME_TC);
    },

    getAnalyser() {
      return analyserRef.current;
    },
  };
}
