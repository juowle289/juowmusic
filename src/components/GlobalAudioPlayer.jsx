import { createHistoryTracker } from "@/services/historyService";
import { useTheme } from "@/components/ThemeProvider";
import { ytBridge } from "@/lib/ytBridge";
import { isYouTubeSong } from "@/lib/partySong";
import { getPlaybackSource } from "@/utils/playbackEngine";
import { Fragment, useEffect, useMemo, useRef, useState } from "react";
import { Link, useLocation, useNavigate } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import {
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Expand,
  Shrink,
  ListMusic,
  Blend,
  Users,
  X,
  ChevronRight,
  MicVocal,
  VolumeX,
} from "lucide-react";
import VinylDisc from "@/components/VinylDisc";
import AddToCollection from "@/components/collections/AddToCollection";
import NextUpCard, { OutgoingSong } from "@/components/NextUpPreview";
import useNextUp from "@/hooks/useNextUp";
import Waveform from "@/components/Waveform";
import QueuePanel from "@/components/QueuePanel";
import FullscreenLyrics from "@/components/FullscreenLyrics";
import useWaveform from "@/hooks/useWaveform";
import useAudioEngine from "@/hooks/useAudioEngine";
import useLoudnessGain from "@/hooks/useLoudness";
import { useAuth } from "@/context/AuthContext";
import { cn } from "@/lib/utils";
import { formatTime, usePlayerStore } from "@/stores/usePlayerStore";
import { handleImageError } from "@/lib/imageFallback";
import { artists } from "@/data/songs";

const SEEK_STEP = 5; // seconds, for the ArrowLeft/ArrowRight shortcuts
// Shown in place of the seek bar for a song that has no MP3 yet.
const NO_AUDIO_TEXT = "No audio for this song yet";
const MINIMIZE_HOLD_MS = 500; // hold the cover/title block this long to collapse into the vinyl
// The bright circle only starts growing after this short delay, so an ordinary
// click on the title/artist links does not flash it. Total time from press
// to minimize is still MINIMIZE_HOLD_MS.
const MINIMIZE_VISUAL_DELAY_MS = 150;

const normalizeName = (str) =>
  str
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .trim();

/** "The Weeknd, JENNIE" -> each name that has an artist page becomes its own
 * link (own hover underline); names without a page stay plain text. */
function ArtistLinks({ names }) {
  const parts = String(names || "")
    .split(/\s*,\s*/)
    .filter(Boolean);
  return parts.map((name, i) => {
    const hit = artists.find(
      (a) =>
        a.link &&
        a.link !== "#" &&
        normalizeName(a.nameArtist) === normalizeName(name),
    );
    return (
      <Fragment key={`${name}-${i}`}>
        {i > 0 && ", "}
        {hit ? (
          <Link to={hit.link} draggable={false} className="hover:underline">
            {name}
          </Link>
        ) : (
          <span>{name}</span>
        )}
      </Fragment>
    );
  });
}

function MarqueeText({ children, className }) {
  const viewportRef = useRef(null);
  const textRef = useRef(null);
  const [overflow, setOverflow] = useState(0);

  useEffect(() => {
    const viewport = viewportRef.current;
    const text = textRef.current;
    if (!viewport || !text) return undefined;

    const measure = () => {
      const distance = Math.max(0, text.scrollWidth - viewport.clientWidth);
      setOverflow((current) => (current === distance ? current : distance));
    };

    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(viewport);
    observer.observe(text);
    return () => observer.disconnect();
    // Not keyed on `children`: it can be a freshly created element every render,
    // and the observers already fire whenever the text's size changes.
  }, []);

  const travelDuration = overflow / 36;
  const cycleDuration = travelDuration * 2 + 4;

  useEffect(() => {
    const text = textRef.current;
    if (!text || overflow <= 0) return undefined;

    const animation = text.animate(
      [
        { transform: "translateX(0px)", offset: 0 },
        { transform: "translateX(0px)", offset: 2 / cycleDuration },
        {
          transform: `translateX(-${overflow}px)`,
          offset: (2 + travelDuration) / cycleDuration,
        },
        {
          transform: `translateX(-${overflow}px)`,
          offset: (4 + travelDuration) / cycleDuration,
        },
        { transform: "translateX(0px)", offset: 1 },
      ],
      {
        duration: cycleDuration * 1000,
        iterations: Infinity,
        easing: "linear",
      },
    );

    return () => animation.cancel();
  }, [cycleDuration, overflow, travelDuration]);

  return (
    <div ref={viewportRef} className={cn("min-w-0 overflow-hidden", className)}>
      <div ref={textRef} className="w-max whitespace-nowrap">
        {children}
      </div>
    </div>
  );
}

// iOS Safari's long-press "callout" (the blue text-selection highlight, or
// the Save/Copy Image sheet on an <img>) can steal an in-progress touch
// gesture - the pointerup that should toggle/restore the mini vinyl, or the
// tap right after a long-press-to-fullscreen, sometimes never fires because
// iOS decided this hold was a selection/callout gesture instead. Applied to
// every touchable surface of the player chrome (never to page content like
// the Lyric page's actual lyric text, which relies on real text selection
// for its own share feature) so holding anywhere on the player just presses
// it - no ghost menu, no swallowed tap.
const NO_CALLOUT =
  "[-webkit-touch-callout:none] [-webkit-user-select:none] select-none";

// A short, sharp buzz - similar weight to the iPhone 8's Home button click.
// Only actually does anything on browsers that support the Vibration API
// (Android Chrome/Firefox etc.) - iOS Safari has never implemented it, in
// the browser or as an installed PWA, so this is a silent no-op there.
function vibrateTick(ms = 15) {
  if (
    typeof navigator !== "undefined" &&
    typeof navigator.vibrate === "function"
  ) {
    navigator.vibrate(ms);
  }
}

function isTypingTarget(el) {
  if (!el) return false;
  const tag = el.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || el.isContentEditable;
}

/** Stands in for the seek bar and the times when the song has no audio file yet. */
function NoAudioNotice({ className }) {
  return (
    <p
      role="status"
      className={cn(
        "flex min-w-0 items-center justify-center gap-1.5 text-xs text-ui-fg/60",
        className,
      )}
    >
      <VolumeX className="size-3.5 shrink-0" />
      <span className="truncate">{NO_AUDIO_TEXT}</span>
    </p>
  );
}

/** Plain, native <input type="range"> seek bar - deliberately not the base-ui
 * Slider here. Dragging/clicking a native range input is guaranteed to work
 * with zero library-specific event-signature guesswork, which matters for
 * something as core as scrubbing playback. */
function SeekBar({
  value,
  onChange,
  onCommit,
  dark = false,
  waveform,
  compact = false,
  mutedColor,
  playedColor,
  waveformLoading = false,
}) {
  if (compact) {
    return (
      <div className="relative h-2 w-full">
        <div className="pointer-events-none absolute inset-x-0 bottom-0 h-[2px] overflow-hidden rounded-full bg-ui-fg/15">
          <div
            className="h-full rounded-full bg-ui-fg"
            style={{ width: `${Math.max(0, Math.min(100, value))}%` }}
          />
        </div>
        <input
          type="range"
          min={0}
          max={100}
          step={0.1}
          value={value}
          onChange={(e) => onChange(parseFloat(e.target.value))}
          onPointerUp={(e) => {
            onCommit(parseFloat(e.target.value));
            e.currentTarget.blur();
          }}
          onKeyUp={(e) => onCommit(parseFloat(e.target.value))}
          style={{ "--seek-progress": value }}
          className="seek-range absolute inset-0 w-full"
          aria-label="Seek"
        />
      </div>
    );
  }

  return (
    <div className="relative min-w-0 flex-1">
      <Waveform
        bars={waveform}
        loading={waveformLoading}
        progress={value}
        mutedColor={
          mutedColor ?? (dark ? "rgba(255,255,255,0.25)" : "rgba(0,0,0,0.25)")
        }
        playedColor={playedColor ?? (dark ? "#feec93" : "#000")}
      />
      <input
        type="range"
        min={0}
        max={100}
        step={0.1}
        value={value}
        onChange={(e) => onChange(parseFloat(e.target.value))}
        onPointerUp={(e) => {
          onCommit(parseFloat(e.target.value));
          // Click-to-seek leaves the native focus ring on this input (the
          // white outline in the screenshot) - while it's focused, the
          // browser's own range-input keydown handling intercepts
          // ArrowLeft/Right itself (holding the key nudges the slider's own
          // value in tiny native steps, only actually seeking on release)
          // instead of letting them reach the document-level keydown
          // listener that does the real +-5s jump. Blurring right after the
          // click commits hands keyboard control back to that global
          // shortcut, which is what people actually expect here.
          e.currentTarget.blur();
        }}
        onKeyUp={(e) => onCommit(parseFloat(e.target.value))}
        style={{ "--seek-progress": value }}
        className={cn(
          "seek-range absolute inset-0 w-full",
          dark && "seek-range--dark",
        )}
        aria-label="Seek"
      />
    </div>
  );
}

export default function GlobalAudioPlayer() {
  // Dark and Default (glass) modes draw the bar on a dark surface, so its play
  // icon and waveform must be white there (black in light mode).
  const onDark = useTheme().theme !== "light";
  const navigate = useNavigate();
  const location = useLocation();
  const { user } = useAuth();
  const [starting, setStarting] = useState(false);
  const {
    currentSong,
    isPlaying,
    currentTime,
    duration,
    volume,
    isMini,
    crossfadeEnabled,
    seekRequest,
    togglePlay,
    setPlaying,
    setCurrentTime,
    setDuration,
    seek,
    toggleMini,
    toggleCrossfade,
    consumeSeekRequest,
    next,
    prev,
    playlist,
    playlistIndex,
    playAt,
    reorderQueue,
  } = usePlayerStore();

  // A YouTube song is played by YouTube's own iframe (components/party/PartyYouTube),
  // not by the <audio> engine: this component only keeps the engine quiet for it.
  const isYouTube = isYouTubeSong(currentSong);
  // What can be played for this song (utils/playbackEngine.js): an MP3, a YouTube video, or
  // nothing yet. `noAudio` is the flag for the UI: a song with no MP3 (a catalogue entry that has
  // none yet, or a YouTube import) still gets the player - cover, title, lyrics - with a notice
  // where the seek bar would be.
  const source = getPlaybackSource(currentSong);
  const noAudio = source.noAudio;
  // Nothing to play anywhere, not even a YouTube video: no Play, and no listening party either.
  // (A YouTube song is played by the room's own YouTube player, so its party button stays on.)
  const silent = Boolean(currentSong) && !source.canStartParty;
  // Skipping only makes sense inside a playlist of your own. A signed-out visitor has none (the
  // queue is just the catalogue), so they get no skip buttons, no auto-advance and no crossfade.
  const canSkip = Boolean(user);
  // A listening party keeps advancing its own queue whoever hosts it, signed in or not.
  const canAdvance = canSkip || location.pathname.startsWith("/party/");
  // In a room, crossfade is off: it starts the next song seconds early on whichever device
  // reaches the fade first. The person's own setting is left as it was.
  const inParty = location.pathname.startsWith("/party/");
  const crossfadeOn = crossfadeEnabled && !inParty;
  const crossfadeTitle = inParty
    ? "Crossfade đang tạm tắt trong phòng nghe chung để giữ đồng bộ"
    : crossfadeEnabled
      ? "Crossfade: on"
      : "Crossfade: off";

  const [isFullscreen, setFullscreen] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);
  // Lyrics above the title in full screen (the MicVocal button). The choice is remembered.
  const [lyricsOn, setLyricsOn] = useState(() => {
    try {
      return localStorage.getItem("juow-fs-lyrics") !== "0";
    } catch {
      return true;
    }
  });
  const toggleLyrics = () => {
    const next = !lyricsOn;
    setLyricsOn(next);
    try {
      localStorage.setItem("juow-fs-lyrics", next ? "1" : "0");
    } catch {
      /* private mode: just not remembered */
    }
  };

  // Press-and-hold (2s) on the cover/title block collapses the bar into the
  // vinyl. While held, a bright circle grows from the block's centre until it
  // fills the whole block; letting go early shrinks it back and nothing happens.
  const [minimizeHold, setMinimizeHold] = useState(false);
  const minimizeDelayRef = useRef(null);
  const minimizeTimerRef = useRef(null);
  // The release that ends a completed hold would otherwise "click" whatever
  // link the finger/cursor is on - swallow exactly that one click.
  const suppressClickRef = useRef(false);

  const cancelMinimizeHold = () => {
    if (minimizeDelayRef.current) {
      clearTimeout(minimizeDelayRef.current);
      minimizeDelayRef.current = null;
    }
    if (minimizeTimerRef.current) {
      clearTimeout(minimizeTimerRef.current);
      minimizeTimerRef.current = null;
    }
    setMinimizeHold(false);
  };

  const startMinimizeHold = () => {
    if (minimizeDelayRef.current || minimizeTimerRef.current) return;
    suppressClickRef.current = false;
    minimizeDelayRef.current = setTimeout(() => {
      minimizeDelayRef.current = null;
      setMinimizeHold(true);
      minimizeTimerRef.current = setTimeout(() => {
        minimizeTimerRef.current = null;
        suppressClickRef.current = true;
        setTimeout(() => {
          suppressClickRef.current = false;
        }, 800);
        vibrateTick(30); // Android only - iOS Safari has no Vibration API
        setMinimizeHold(false);
        toggleMini();
      }, MINIMIZE_HOLD_MS - MINIMIZE_VISUAL_DELAY_MS);
    }, MINIMIZE_VISUAL_DELAY_MS);
  };

  useEffect(
    () => () => {
      if (minimizeDelayRef.current) clearTimeout(minimizeDelayRef.current);
      if (minimizeTimerRef.current) clearTimeout(minimizeTimerRef.current);
    },
    [],
  );

  // Long-press (750ms) anywhere on the docked bar opens
  // fullscreen on touch devices - the explicit fullscreen button is hidden
  // below `sm` since there's no room for it there, so this is how mobile
  // gets to the same view. Movement cancels the timer so seeking and scrolling
  // remain gestures; a short press still reaches the control normally.
  const longPressTimerRef = useRef(null);
  const longPressStartRef = useRef(null);
  const longPressFiredRef = useRef(false);

  const clearLongPress = () => {
    if (longPressTimerRef.current) {
      clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  };

  const handleBarTouchStart = (event) => {
    if (event.touches.length !== 1) return;
    const { clientX, clientY } = event.touches[0];
    longPressStartRef.current = { x: clientX, y: clientY };
    longPressFiredRef.current = false;
    longPressTimerRef.current = setTimeout(() => {
      longPressFiredRef.current = true;
      vibrateTick();
      setFullscreen(true);
    }, 750);
  };

  const handleBarTouchMove = (event) => {
    if (!longPressStartRef.current || !event.touches[0]) return;
    const { clientX, clientY } = event.touches[0];
    const dx = clientX - longPressStartRef.current.x;
    const dy = clientY - longPressStartRef.current.y;
    if (Math.hypot(dx, dy) > 10) clearLongPress();
  };

  const handleBarTouchEnd = (event) => {
    clearLongPress();
    // The long-press already opened fullscreen - swallow the tap that would
    // otherwise fire right after release (e.g. toggling the mini widget).
    if (longPressFiredRef.current) event.preventDefault();
  };

  // The full-screen overlay is meant to sit on top of whatever page you
  // opened it from, not follow you to a different page - without this, it
  // was possible to open it, then navigate elsewhere (e.g. starting a
  // party) and have the full-screen player stuck on top, hiding the page
  // you just navigated to until manually minimized.
  useEffect(() => {
    setFullscreen(false);
  }, [location.pathname]);

  // Lock background scrolling while the full-screen overlay is open - it's
  // `position: fixed` and covers the viewport, but that alone doesn't stop
  // the page underneath from still scrolling on touch (especially on iOS
  // Safari, where a fixed overlay doesn't reliably block scroll on its own).
  // Locking both <html> and <body> (not just one) is what actually holds on
  // iOS. Restores whatever inline overflow was there before, not just ''.
  useEffect(() => {
    if (!isFullscreen) return undefined;
    const html = document.documentElement;
    const { body } = document;
    const prevHtmlOverflow = html.style.overflow;
    const prevBodyOverflow = body.style.overflow;
    html.style.overflow = "hidden";
    body.style.overflow = "hidden";
    return () => {
      html.style.overflow = prevHtmlOverflow;
      body.style.overflow = prevBodyOverflow;
    };
  }, [isFullscreen]);
  // While the user is actively dragging the seek thumb, show their drag position
  // instead of fighting it with the audio's real (laggier) currentTime updates.
  const [seekPreview, setSeekPreview] = useState(null);

  // Free-roam position for the mini (vinyl+cover) widget, like an AssistiveTouch bubble.
  const [pos, setPos] = useState(null); // null = default bottom-left slot
  const dragState = useRef(null);

  const nextTrack =
    canAdvance && playlistIndex >= 0 && playlistIndex < playlist.length - 1
      ? playlist[playlistIndex + 1]
      : null;
  const activeGain = useLoudnessGain(currentSong?.audioSrc);
  // Speculatively measured ahead of time so the crossfade ramps the
  // incoming track to its own correct level from the first sample, instead
  // of blending in at an arbitrary volume and correcting itself afterward.
  const upcomingGain = useLoudnessGain(nextTrack?.audioSrc);

  const repeatOne = usePlayerStore((s) => s.repeatOne);
  // Bar slid off the left edge (X button). The music keeps playing; a small tab with
  // a ">" stays at the edge to bring it back. Remembered for this tab's session.
  const [docked, setDocked] = useState(() => {
    try {
      return sessionStorage.getItem("juow-player-docked") === "1";
    } catch {
      return false;
    }
  });
  const setDock = (value) => {
    setDocked(value);
    try {
      sessionStorage.setItem("juow-player-docked", value ? "1" : "0");
    } catch {
      /* private mode: just not remembered */
    }
  };
  // "Tiếp theo" preview in the last 5 s. Not in a party room (no crossfade there), and only while
  // the bar is actually on screen and playing.
  const nextUp = useNextUp({
    enabled: isPlaying && !inParty && !repeatOne && !noAudio && !docked && !isMini && !isFullscreen,
    current: currentSong,
    next: nextTrack,
    currentTime,
    duration,
  });
  const engine = useAudioEngine({
    // Looping one song never crossfades into the next one.
    crossfadeEnabled: crossfadeOn && !repeatOne,
    activeGain,
    upcomingGain,
    nextTrack,
    onTimeUpdate: setCurrentTime,
    onDurationChange: setDuration,
    onEnded: () => {
      // A guest waits for the host's next song; picking one from its own queue put it on a
      // different song, ahead of the host.
      if (usePlayerStore.getState().followingHost) return;
      if (usePlayerStore.getState().repeatOne) {
        engineRef.current.seek(0);
        engineRef.current.play();
        return;
      }
      if (canAdvance && playlistIndex < playlist.length - 1) {
        nextUp.handOver();
        next();
      } else setPlaying(false);
    },
    onAutoAdvance: (position) => {
      nextUp.handOver();
      next(position);
    },
    onPlaybackError: (err) => {
      setPlaying(false);
      if (err?.name === "NotAllowedError")
        usePlayerStore.setState({ playbackBlocked: true });
    },
    onPlaybackStarted: () => {
      if (usePlayerStore.getState().playbackBlocked)
        usePlayerStore.setState({ playbackBlocked: false });
    },
    // Audio is "playing" but the browser's audio context is not running: needs a tap to resume.
    onContextStalled: () => {
      if (usePlayerStore.getState().isPlaying)
        usePlayerStore.setState({ playbackBlocked: true });
    },
  });

  // Expose precise position / playbackRate / output latency to the Listening
  // Party sync (it lives outside this component and has no ref to the audio).
  const engineRef = useRef(engine);
  engineRef.current = engine;
  useEffect(() => {
    usePlayerStore.setState({
      syncApi: {
        getCurrentTime: () =>
          isYouTubeSong(usePlayerStore.getState().currentSong)
            ? ytBridge.getCurrentTime()
            : engineRef.current.getCurrentTime(),
        setPlaybackRate: (r) => {
          // YouTube only has coarse speeds: guests catch up by seeking instead.
          if (!isYouTubeSong(usePlayerStore.getState().currentSong))
            engineRef.current.setPlaybackRate(r);
        },
        getOutputLatency: () =>
          isYouTubeSong(usePlayerStore.getState().currentSong)
            ? 0
            : engineRef.current.getOutputLatency(),
        unlock: () => {
          engineRef.current.unlock();
          ytBridge.unlock();
        },
      },
    });
    return () => usePlayerStore.setState({ syncApi: null });
  }, []);

  // Genuine track changes (first load, skip/prev, queue click) hard-load
  // into the active buffer. If this change was actually the *result* of a
  // crossfade that already finished swapping buffers in place, the engine
  // recognizes that itself and no-ops rather than restarting playback.
  useEffect(() => {
    if (!currentSong) return;
    if (isYouTube) {
      engine.pause(); // whatever MP3 was playing gives way to the video
      return;
    }
    if (silent) {
      engine.pause(); // no MP3 for this song: nothing to load, nothing to play
      setPlaying(false);
      return;
    }
    engine.loadTrack(currentSong, { autoplay: isPlaying });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSong?.slug]);

  useEffect(() => {
    if (!currentSong) return;
    if (isYouTube) return; // the YouTube player follows isPlaying itself
    if (silent) {
      if (isPlaying) setPlaying(false);
      return;
    }
    if (isPlaying) engine.play();
    else engine.pause();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, currentSong?.slug]);

  useEffect(() => {
    engine.setVolume(volume);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [volume]);

  // One-shot external seek requests (e.g. clicking a lyric line on
  // LyricPage, which has no ref to the actual <audio> elements).
  useEffect(() => {
    if (!seekRequest) return;
    if (silent) {
      consumeSeekRequest();
      return;
    }
    if (isYouTube) ytBridge.seek(seekRequest.time, currentSong.videoId);
    else engine.seek(seekRequest.time);
    seek(seekRequest.time);
    consumeSeekRequest();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seekRequest]);

  const seekBy = (deltaSeconds) => {
    // Reads live state straight from the Zustand store instead of the
    // `currentTime` captured by this render's closure - the keydown
    // effect below intentionally does NOT list currentTime as a
    // dependency (re-adding a document listener on every timeupdate tick
    // would be wasteful), so that captured value goes stale the moment
    // playback moves on. Clicking a lyric line jumps currentTime forward
    // via a one-shot seek, but without this the very next arrow-key press
    // still saw the pre-click time and "seeked" 5s from THAT - which,
    // near the start of a song, clamps right back to 0.
    const { currentTime: liveTime, duration: liveDuration } =
      usePlayerStore.getState();
    if (!liveDuration) return;
    const nextTime = Math.min(
      Math.max(liveTime + deltaSeconds, 0),
      liveDuration,
    );
    const live = usePlayerStore.getState().currentSong;
    if (isYouTubeSong(live)) ytBridge.seek(nextTime, live.videoId);
    else engine.seek(nextTime);
    seek(nextTime);
  };

  // --- Keyboard shortcuts: Space = play/pause, ArrowLeft/Right = seek +-5s ------
  useEffect(() => {
    if (!currentSong) return undefined;
    const onKeyDown = (event) => {
      if (isTypingTarget(document.activeElement)) return;
      if (event.code === "Space") {
        event.preventDefault();
        togglePlay();
      } else if (event.code === "ArrowLeft") {
        event.preventDefault();
        seekBy(-SEEK_STEP);
      } else if (event.code === "ArrowRight") {
        event.preventDefault();
        seekBy(SEEK_STEP);
      }
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [currentSong, togglePlay, duration]);

  // --- Dragging the mini widget -------------------------------------------------
  const handlePointerDown = (event) => {
    if (!isMini) return;
    const rect = event.currentTarget.getBoundingClientRect();
    dragState.current = {
      moved: false,
      offsetX: event.clientX - rect.left,
      offsetY: event.clientY - rect.top,
      startX: event.clientX,
      startY: event.clientY,
      width: rect.width,
      height: rect.height,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const handlePointerMove = (event) => {
    if (!isMini || !dragState.current) return;
    const dx = event.clientX - dragState.current.startX;
    const dy = event.clientY - dragState.current.startY;
    if (!dragState.current.moved && Math.hypot(dx, dy) <= 8) return;

    dragState.current.moved = true;
    const x = event.clientX - dragState.current.offsetX;
    const y = event.clientY - dragState.current.offsetY;
    const maxX = Math.max(0, window.innerWidth - dragState.current.width);
    const maxY = Math.max(0, window.innerHeight - dragState.current.height);
    setPos({
      x: Math.min(Math.max(x, 0), maxX),
      y: Math.min(Math.max(y, 0), maxY),
    });
  };

  const handlePointerUp = () => {
    if (!dragState.current) return;
    const wasDrag = dragState.current.moved;
    dragState.current = null;
    if (!wasDrag) toggleMini();
  };

  // iOS can fire `pointercancel` instead of `pointerup` mid-tap (e.g. it
  // decided the hold was the start of its own image-callout gesture) -
  // without handling this, `dragState.current` stays set from the aborted
  // press, so a normal tap right after doesn't ever cross the `!dragState`
  // guard at the top of the handlers above and silently does nothing until
  // the component re-renders for an unrelated reason. Just clear the drag
  // state - a cancelled gesture never counts as a completed tap either way.
  const handlePointerCancel = () => {
    dragState.current = null;
  };

  const progress = useMemo(() => {
    if (seekPreview !== null) return seekPreview;
    return duration ? (currentTime / duration) * 100 : 0;
  }, [seekPreview, currentTime, duration]);
  const remaining = duration
    ? duration -
      (seekPreview !== null ? (seekPreview / 100) * duration : currentTime)
    : 0;

  // Continuous drag preview - just update the visual position, don't touch the audio yet.
  const handleSeekChange = (value) => setSeekPreview(value);
  // Drag released (or a plain click on the track) - commit the real seek.
  const handleSeekCommit = (value) => {
    setSeekPreview(null);
    if (!duration) return;
    const nextTime = (value / 100) * duration;
    engine.seek(nextTime);
    seek(nextTime);
  };

  const canPrev = playlistIndex > 0 || currentTime > 3;
  const { bars: waveformBars, loading: waveformLoading } = useWaveform(
    currentSong?.audioSrc,
  );
  const canNext = playlistIndex >= 0 && playlistIndex < playlist.length - 1;

  // Creating a room navigates to /party/:id, so being on that route means a
  // room already exists - the docked Party button shows its "on" state then.
  const partyActive = location.pathname.startsWith("/party/");
  const historyRef = useRef(null);
  useEffect(() => {
    const tracker = createHistoryTracker();
    historyRef.current = tracker;
    return () => {
      tracker.stop();
      historyRef.current = null;
    };
  }, []);
  useEffect(() => {
    historyRef.current?.setContext({
      userId: user?.uid ?? null,
      pathname: location.pathname,
    });
  }, [user?.uid, location.pathname]);

  const handleStartParty = async () => {
    if (!currentSong || starting || partyActive || silent) return;
    setStarting(true);
    try {
      const { createParty } = await import("@/lib/party");
      const partyId = await createParty({
        song: currentSong,
        // A YouTube song has no MP3 to play on this page - it only ever plays inside a room - so the
        // room starts it playing; "paused" here is not a wish for a silent room.
        isPlaying: isYouTube ? true : isPlaying,
        position: currentTime,
        hostName: user?.displayName || user?.email || "Host",
        hostUid: user?.uid ?? null,
      });
      if (isYouTube) setPlaying(true);
      navigate(`/party/${partyId}`);
      setFullscreen(false);
    } catch {
      // Firestore not enabled/reachable - nothing to recover into, the
      // person just stays on the regular player.
    } finally {
      setStarting(false);
    }
  };

  const PlayButton = ({ size = "size-9", icon = "size-5", className }) => (
    <button
      type="button"
      onClick={togglePlay}
      disabled={noAudio}
      title={noAudio ? NO_AUDIO_TEXT : undefined}
      aria-label={isPlaying ? "Pause" : "Play"}
      className={cn(
        "grid place-items-center text-black disabled:opacity-40",
        size,
        className,
      )}
    >
      {isPlaying ? (
        <Pause className={cn(icon, "fill-current")} />
      ) : (
        <Play className={cn(icon, "fill-current")} />
      )}
    </button>
  );

  return (
    <>
      {/* These two <audio> elements must always render, even before any
          song has ever been chosen - useAudioEngine wires up its
          timeupdate/loadedmetadata/ended listeners exactly once, on mount.
          If this component returned null until currentSong existed, that
          one-time setup would run while both refs were still null (nothing
          mounted yet), and listeners would never actually attach - audio
          would still play (loadTrack/play() act on the refs directly at
          click-time) but currentTime/duration would never update anywhere,
          which is exactly what a frozen progress bar looks like. */}
      <audio
        ref={engine.audioARef}
        preload="metadata"
        crossOrigin="anonymous"
      />
      <audio
        ref={engine.audioBRef}
        preload="metadata"
        crossOrigin="anonymous"
      />
      {currentSong && (
        <>
          <AnimatePresence mode="popLayout">
            {isMini ? (
              <motion.div
                key="mini"
                layoutId="player-shell"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                exit={{ opacity: 0 }}
                onPointerDown={handlePointerDown}
                onPointerMove={handlePointerMove}
                onPointerUp={handlePointerUp}
                onPointerCancel={handlePointerCancel}
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                style={
                  pos ? { left: pos.x, top: pos.y } : { left: 12, bottom: "6%" }
                }
                className={cn(
                  "fixed size-[72px] z-50 cursor-grab touch-none overflow-hidden rounded-full active:cursor-grabbing sm:size-[112px]",
                  NO_CALLOUT,
                )}
              >
                <div className="relative size-full shadow-[0.15em_0.25em_0.9em_rgba(0,0,0,0.35)]">
                  <VinylDisc labelId="mini" className="size-full" />
                  {/* Keep the shared-layout FLIP transform on the image separate
                  from the vinyl spin on its parent. Combining both on the
                  same element can make the shrink animation restart or drift. */}
                  <div className="absolute inset-0 flex items-center justify-center">
                    <motion.div
                      className="size-7 sm:size-11"
                      animate={{ rotate: isPlaying ? 360 : 0 }}
                      transition={
                        isPlaying
                          ? { repeat: Infinity, duration: 3, ease: "linear" }
                          : { duration: 0.3 }
                      }
                    >
                      <motion.img
                        layoutId="player-cover-art"
                        src={currentSong.coverSrc}
                        alt=""
                        draggable={false}
                        className="size-full rounded-full object-cover ring-2 ring-white/70"
                      />
                    </motion.div>
                  </div>
                </div>
              </motion.div>
            ) : (
              <motion.div
                key="full"
                layoutId="player-shell"
                initial={{ opacity: 0 }}
                animate={{
                  opacity: docked ? 0.001 : 1,
                  x: docked ? "-125%" : 0,
                }}
                exit={{ opacity: 0 }}
                aria-hidden={docked || undefined}
                inert={docked || undefined}
                transition={{ type: "spring", stiffness: 380, damping: 30 }}
                className={cn(
                  "fixed inset-x-3 bottom-[max(0.75rem,env(safe-area-inset-bottom))] z-50 flex h-[4.5rem] items-center gap-1.5 rounded-[2px] border border-ui-fg/15 bg-ui/85 p-0 pr-1 shadow-[0_8px_28px_rgba(0,0,0,0.16)] backdrop-blur-2xl sm:inset-x-[10%] sm:bottom-[6%] sm:h-[4.25rem] sm:gap-3 sm:rounded-[2px] sm:border-ui-fg/30 sm:bg-ui/75 sm:p-0 sm:pr-2 sm:shadow-[0.1em_0.2em_0.8em_rgba(0,0,0,0.25)] [html.glass_&]:border-white/25 [html.glass_&]:bg-white/[0.16] [html.glass_&]:text-white [html.glass_&]:shadow-[0_8px_32px_rgba(0,0,0,0.4)] [html.glass_&]:backdrop-blur-2xl sm:[html.glass_&]:border-white/25 sm:[html.glass_&]:bg-white/[0.16]",
                  NO_CALLOUT,
                  docked && "pointer-events-none",
                )}
                onTouchStart={handleBarTouchStart}
                onTouchMove={handleBarTouchMove}
                onTouchEnd={handleBarTouchEnd}
                onTouchCancel={clearLongPress}
              >
                <div className="relative flex h-full min-w-0 flex-1 sm:w-[12em] sm:flex-none md:w-[15em] lg:w-[18em]">
                <div
                  role="group"
                  aria-label="Now playing - hold for 1 second to minimize"
                  title="Hold for 1 second to minimize"
                  onPointerDown={(e) => {
                    if (e.button !== 0) return;
                    startMinimizeHold();
                  }}
                  onPointerUp={cancelMinimizeHold}
                  onPointerLeave={cancelMinimizeHold}
                  onPointerCancel={cancelMinimizeHold}
                  onClickCapture={(e) => {
                    if (suppressClickRef.current) {
                      suppressClickRef.current = false;
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  // The bar's own 750ms long-press opens fullscreen on touch -
                  // this block has its own (1s) hold, so don't let the touch
                  // reach the bar's handler.
                  onTouchStart={(e) => e.stopPropagation()}
                  className="relative flex h-full w-full min-w-0 select-none items-center overflow-hidden rounded-l-[2px] px-2"
                >
                  <motion.span
                    aria-hidden
                    className="pointer-events-none absolute inset-0 z-0 bg-juow-accent"
                    initial={false}
                    animate={{
                      clipPath: minimizeHold
                        ? "circle(75% at 50% 50%)"
                        : "circle(0% at 50% 50%)",
                    }}
                    transition={
                      minimizeHold
                        ? {
                            duration:
                              (MINIMIZE_HOLD_MS - MINIMIZE_VISUAL_DELAY_MS) /
                              1000,
                            ease: "linear",
                          }
                        : { duration: 0.3, ease: "easeOut" }
                    }
                  />
                  {nextUp.swapping && (
                    <OutgoingSong key={nextUp.swapping.from.slug} song={nextUp.swapping.from} />
                  )}
                  {/* Hidden while the "Tiếp theo" card travels into this slot. */}
                  <span
                    className={cn(
                      "relative z-10 flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5",
                      nextUp.swapping ? "opacity-0" : "opacity-100 transition-opacity duration-200",
                    )}
                  >
                    {/* layoutId shared with the mini widget's cover art below -
                    Framer Motion FLIP-animates this square thumbnail
                    morphing into the mini vinyl's circular center label
                    (position, size, and border-radius all interpolate)
                    instead of the two states just cross-fading in place. */}
                    <motion.img
                      layoutId="player-cover-art"
                      src={currentSong.coverSrc}
                      alt=""
                      draggable={false}
                      className="size-10 shrink-0 rounded-[2px] object-cover sm:size-11"
                      onError={handleImageError}
                    />
                    <div className="flex min-w-0 flex-1 flex-col text-left">
                      <MarqueeText className="w-full text-sm font-semibold text-ui-fg sm:text-base">
                        <Link
                          to={`/lyrics/${currentSong.slug}`}
                          draggable={false}
                          className="hover:underline"
                        >
                          {currentSong.songTitle}
                        </Link>
                      </MarqueeText>
                      <MarqueeText className="w-full text-xs text-ui-fg/60 sm:text-sm">
                        <ArtistLinks names={currentSong.artistName} />
                      </MarqueeText>
                    </div>
                  </span>
                </div>
                <NextUpCard song={nextUp.song} swapping={Boolean(nextUp.swapping)} left={nextUp.left} reduce={nextUp.reduce} />
                </div>

                <div className="flex shrink-0 items-center gap-0.5 sm:gap-1">
                  {canSkip && (
                    <button
                      type="button"
                      onClick={prev}
                      disabled={!canPrev}
                      aria-label="Previous track"
                      className="hidden size-8 place-items-center text-ui-fg disabled:opacity-30 sm:grid"
                    >
                      <SkipBack className="size-4 fill-current" />
                    </button>
                  )}
                  <PlayButton
                    size="size-10 sm:size-9"
                    className="rounded-full bg-juow-accent shadow-sm transition-transform active:scale-95 sm:bg-transparent sm:text-ui-fg sm:shadow-none"
                  />
                  {canSkip && (
                    <>
                      <button
                        type="button"
                        onClick={next}
                        disabled={!canNext}
                        aria-label="Next track"
                        className="hidden size-8 place-items-center text-ui-fg disabled:opacity-30 sm:grid"
                      >
                        <SkipForward className="size-4 fill-current" />
                      </button>
                      <button
                        type="button"
                        onClick={next}
                        disabled={!canNext}
                        aria-label="Next track"
                        className="grid size-9 place-items-center rounded-full text-ui-fg/60 transition-colors active:bg-ui-fg/5 disabled:opacity-30 sm:hidden"
                      >
                        <SkipForward className="size-4 fill-current" />
                      </button>
                    </>
                  )}
                </div>

                {/* Shared width for time/SeekBar/time - a single row now, no bars underneath. */}
                {noAudio ? (
                  <>
                    <div className="hidden min-w-0 flex-1 items-center sm:flex">
                      <NoAudioNotice className="w-full" />
                    </div>
                    <NoAudioNotice className="pointer-events-none absolute inset-x-2 bottom-0.5 text-[0.65rem] sm:hidden" />
                  </>
                ) : (
                  <>
                    <div className="hidden min-w-0 flex-1 items-center gap-3 sm:flex">
                      <span className="hidden w-10 shrink-0 text-xs tabular-nums text-ui-fg/70 sm:inline">
                        {formatTime(currentTime)}
                      </span>
                      <SeekBar
                        value={progress}
                        onChange={handleSeekChange}
                        onCommit={handleSeekCommit}
                        waveform={waveformBars}
                        waveformLoading={waveformLoading}
                        mutedColor={
                          onDark ? "rgba(255,255,255,0.3)" : undefined
                        }
                        playedColor={onDark ? "#ffffff" : undefined}
                      />
                      <span className="hidden w-10 shrink-0 text-right text-xs tabular-nums text-ui-fg/70 sm:inline">
                        -{formatTime(remaining)}
                      </span>
                    </div>

                    <div className="absolute inset-x-1.5 bottom-0 sm:hidden">
                      <SeekBar
                        value={progress}
                        onChange={handleSeekChange}
                        onCommit={handleSeekCommit}
                        compact
                      />
                    </div>
                  </>
                )}
                {/* Crossfade toggle - same control as the full-screen view's
                Blend icon (see below), just also reachable without going
                full-screen. Amber when on (the default), plain when off. */}
                <button
                  type="button"
                  onClick={toggleCrossfade}
                  disabled={inParty}
                  aria-label={
                    crossfadeOn
                      ? "Turn off crossfade"
                      : "Turn on crossfade"
                  }
                  aria-pressed={crossfadeOn}
                  title={crossfadeTitle}
                  className={cn(
                    "hidden shrink-0 rounded-full p-1.5 transition-colors disabled:opacity-40 sm:block hover:font-bold hover:text-ui-fg hover:[&>svg]:stroke-[2.5]",
                    crossfadeOn
                      ? "font-bold text-ui-fg [&>svg]:stroke-[2.5]"
                      : "text-ui-fg/40",
                  )}
                >
                  <Blend className="size-5" />
                </button>

                {/* Add to playlist. The wrapper keeps touches in its popover (a React child of the
                bar, even though portalled) from starting the bar's long-press. */}
                <div className="hidden shrink-0 sm:block" onTouchStart={(e) => e.stopPropagation()}>
                  <AddToCollection
                    key={currentSong.slug}
                    circle
                    songs={[currentSong]}
                    buttonClassName="size-8 text-ui-fg/60 hover:text-ui-fg"
                    iconClassName="size-5"
                  />
                </div>

                {/* Queue toggle - opens the same drag-reorderable "up next" panel
                as full-screen mode, right where the bass-reactive bars used
                to sit. */}
                <div className="relative hidden shrink-0 sm:block">
                  <button
                    type="button"
                    onClick={() => setQueueOpen((v) => !v)}
                    aria-label="Toggle queue"
                    className={cn(
                      "rounded-full p-1.5 transition-colors hover:font-bold hover:text-ui-fg hover:[&>svg]:stroke-[2.5]",
                      queueOpen
                        ? "font-bold text-ui-fg [&>svg]:stroke-[2.5]"
                        : "text-ui-fg/50",
                    )}
                  >
                    <ListMusic className="size-5" />
                  </button>

                  <AnimatePresence>
                    {queueOpen && (
                      <motion.div
                        initial={{ opacity: 0, y: -8, scale: 0.97 }}
                        animate={{ opacity: 1, y: 0, scale: 1 }}
                        exit={{ opacity: 0, y: -8, scale: 0.97 }}
                        transition={{ duration: 0.18, ease: "easeOut" }}
                        style={{ transformOrigin: "bottom right" }}
                        className="absolute bottom-[calc(100%+0.75rem)] right-0 z-10 w-80"
                      >
                        <QueuePanel
                          playlist={playlist}
                          playlistIndex={playlistIndex}
                          isPlaying={isPlaying}
                          playAt={playAt}
                          reorderQueue={reorderQueue}
                          className="max-h-[50dvh] shadow-2xl"
                        />
                      </motion.div>
                    )}
                  </AnimatePresence>
                </div>

                <button
                  type="button"
                  onClick={handleStartParty}
                  disabled={starting || silent}
                  aria-label="Start a listening party"
                  aria-pressed={partyActive}
                  aria-busy={starting}
                  title={
                    partyActive
                      ? "You're in a listening party"
                      : starting
                        ? "Starting listening party..."
                        : "Start a listening party"
                  }
                  className={cn(
                    "hidden shrink-0 rounded-full p-1.5 transition-colors sm:block",
                    partyActive || starting
                      ? "font-bold text-ui-fg [&>svg]:stroke-[2.5]"
                      : "text-ui-fg/50 hover:font-bold hover:text-ui-fg hover:[&>svg]:stroke-[2.5]",
                    starting && "cursor-wait",
                  )}
                >
                  <Users className="size-5" />
                </button>

                <button
                  type="button"
                  onClick={() => setFullscreen(true)}
                  aria-label="Full screen"
                  className="hidden shrink-0 rounded-full p-1.5 text-ui-fg/60 transition-colors hover:font-bold hover:text-ui-fg hover:[&>svg]:stroke-[2.5] active:font-bold active:text-ui-fg active:[&>svg]:stroke-[2.5] sm:block"
                >
                  <Expand className="size-5" />
                </button>

                <button
                  type="button"
                  onClick={() => setDock(true)}
                  aria-label="Hide player"
                  title="Hide player (music keeps playing)"
                  className="grid size-9 shrink-0 place-items-center rounded-full text-ui-fg/60 transition-colors hover:text-ui-fg"
                >
                  <X className="size-5" />
                </button>
              </motion.div>
            )}
          </AnimatePresence>

          {/* The docked bar leaves a small tab peeking out of the left edge. */}
          <AnimatePresence>
            {docked && !isMini && (
              <motion.button
                key="dock-tab"
                type="button"
                onClick={() => setDock(false)}
                aria-label="Show player"
                title="Show player"
                initial={{ x: "-100%" }}
                animate={{ x: 0 }}
                exit={{ x: "-100%" }}
                transition={{ type: "spring", stiffness: 380, damping: 32 }}
                className="fixed bottom-[max(0.75rem,env(safe-area-inset-bottom))] left-0 z-50 grid h-[4.5rem] w-6 place-items-center rounded-r-[4px] border border-l-0 border-ui-fg/25 bg-ui/85 text-ui-fg shadow-lg backdrop-blur-2xl transition-colors hover:bg-ui sm:bottom-[6%] sm:h-[4.25rem] [html.glass_&]:border-white/25 [html.glass_&]:bg-white/[0.16] [html.glass_&]:text-white"
              >
                <ChevronRight className="size-4" />
              </motion.button>
            )}
          </AnimatePresence>

          {/* Full-screen focus mode: reimplements the original (disabled/commented)
          full-screen player — big backdrop from the song cover, large controls. */}
          <AnimatePresence>
            {isFullscreen && (
              <motion.div
                initial={{ opacity: 0, scale: 0.4, y: 80 }}
                animate={{ opacity: 1, scale: 1, y: 0 }}
                exit={{ opacity: 0, scale: 0.4, y: 80 }}
                transition={{ type: "spring", stiffness: 300, damping: 30 }}
                style={{
                  transformOrigin: "bottom center",
                  backgroundImage: `linear-gradient(rgba(255,255,255,0), rgba(0,0,0,0.85) 80%), url(${currentSong.coverSrc})`,
                  backgroundSize: "cover",
                  backgroundPosition: "center",
                }}
                className={cn(
                  "fixed inset-0 z-[110] flex flex-col items-center justify-end gap-6 bg-black px-4 pb-[max(4rem,calc(1.5rem+env(safe-area-inset-bottom)))] pt-[calc(6rem+env(safe-area-inset-top))] text-white sm:px-6",
                  NO_CALLOUT,
                )}
              >
                <button
                  type="button"
                  onClick={() => {
                    vibrateTick();
                    setFullscreen(false);
                    // On mobile, "Shrink" should land you back on the smallest
                    // resting state (the vinyl), not the medium docked bar - most
                    // of that bar's own controls are hidden on small screens
                    // anyway, so it isn't really a meaningful "half-way" stop
                    // there the way it is on desktop (reached deliberately via
                    // the Expand button, where returning to the bar makes sense).
                    if (
                      !isMini &&
                      window.matchMedia("(max-width: 639px)").matches
                    )
                      toggleMini();
                  }}
                  aria-label="Exit full screen"
                  className="absolute right-1 top-[calc(0.5rem+env(safe-area-inset-top))] grid size-11 place-items-center text-white/80 hover:text-white"
                >
                  <Shrink className="size-5 sm:size-6" />
                </button>

                <button
                  type="button"
                  onClick={handleStartParty}
                  disabled={starting || silent}
                  aria-label="Start a listening party"
                  title="Start a listening party"
                  className="absolute right-[8.5rem] top-[calc(0.5rem+env(safe-area-inset-top))] grid size-11 place-items-center text-white/80 transition-colors hover:text-white disabled:opacity-50"
                >
                  <Users className="size-5 sm:size-6" />
                </button>

                <button
                  type="button"
                  onClick={toggleCrossfade}
                  disabled={inParty}
                  aria-label={
                    crossfadeOn
                      ? "Turn off crossfade"
                      : "Turn on crossfade"
                  }
                  aria-pressed={crossfadeOn}
                  title={crossfadeTitle}
                  className={cn(
                    "absolute right-[5.75rem] top-[calc(0.5rem+env(safe-area-inset-top))] grid size-11 place-items-center transition-colors disabled:opacity-40",
                    crossfadeOn
                      ? "text-juow-accent"
                      : "text-white/60 hover:text-white",
                  )}
                >
                  <Blend className="size-5 sm:size-6" />
                </button>

                <button
                  type="button"
                  onClick={() => setQueueOpen((v) => !v)}
                  aria-label="Toggle queue"
                  className={cn(
                    "absolute right-[3rem] top-[calc(0.5rem+env(safe-area-inset-top))] grid size-11 place-items-center transition-colors",
                    queueOpen
                      ? "text-juow-accent"
                      : "text-white/80 hover:text-white",
                  )}
                >
                  <ListMusic className="size-5 sm:size-6" />
                </button>

                <button
                  type="button"
                  onClick={toggleLyrics}
                  aria-label={lyricsOn ? "Hide lyrics" : "Show lyrics"}
                  aria-pressed={lyricsOn}
                  title={lyricsOn ? "Hide lyrics" : "Show lyrics"}
                  className={cn(
                    "absolute right-[11.25rem] top-[calc(0.5rem+env(safe-area-inset-top))] grid size-11 place-items-center transition-colors",
                    lyricsOn
                      ? "text-juow-accent"
                      : "text-white/60 hover:text-white",
                  )}
                >
                  <MicVocal className="size-5 sm:size-6" />
                </button>

                {/* Lyrics above the title. The queue panel takes their place while it is open. */}
                {lyricsOn && !queueOpen && (
                  <FullscreenLyrics
                    song={currentSong}
                    time={currentTime}
                    duration={duration}
                    onSeek={
                      noAudio
                        ? undefined
                        : (t) => {
                            engine.seek(t);
                            seek(t);
                          }
                    }
                  />
                )}

                <div className="text-center">
                  <div className="flex items-center justify-center gap-2">
                    <p className="font-[family-name:var(--font-anton)] text-2xl sm:text-3xl">
                      {currentSong.songTitle}
                    </p>
                    <AddToCollection
                      key={currentSong.slug}
                      circle
                      songs={[currentSong]}
                      className="shrink-0"
                      buttonClassName="text-white/80 hover:text-white"
                      iconClassName="size-6 sm:size-7"
                    />
                  </div>
                  <p className="mt-1 text-white/70">{currentSong.artistName}</p>
                </div>

                <div className="flex w-full max-w-md items-center justify-center gap-6">
                  {canSkip && (
                    <button
                      type="button"
                      onClick={prev}
                      disabled={!canPrev}
                      aria-label="Previous track"
                      className="grid size-10 place-items-center text-white disabled:opacity-30"
                    >
                      <SkipBack className="size-6 fill-current" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={togglePlay}
                    disabled={noAudio}
                    title={noAudio ? NO_AUDIO_TEXT : undefined}
                    aria-label={isPlaying ? "Pause" : "Play"}
                    className="grid size-16 place-items-center rounded-full bg-white text-black disabled:opacity-40"
                  >
                    {isPlaying ? (
                      <Pause className="size-7 fill-current" />
                    ) : (
                      <Play className="size-7 fill-current" />
                    )}
                  </button>
                  {canSkip && (
                    <button
                      type="button"
                      onClick={next}
                      disabled={!canNext}
                      aria-label="Next track"
                      className="grid size-10 place-items-center text-white disabled:opacity-30"
                    >
                      <SkipForward className="size-6 fill-current" />
                    </button>
                  )}
                </div>

                {noAudio ? (
                  <NoAudioNotice className="w-full max-w-md text-sm text-white/70" />
                ) : (
                  <div className="flex w-full max-w-md items-center gap-3">
                    <span className="w-10 shrink-0 text-right text-xs tabular-nums text-white/70">
                      {formatTime(currentTime)}
                    </span>
                    <SeekBar
                      value={progress}
                      onChange={handleSeekChange}
                      onCommit={handleSeekCommit}
                      dark
                      waveform={waveformBars}
                      waveformLoading={waveformLoading}
                    />
                    <span className="w-10 shrink-0 text-xs tabular-nums text-white/70">
                      -{formatTime(remaining)}
                    </span>
                  </div>
                )}

                <AnimatePresence>
                  {queueOpen && (
                    <motion.div
                      initial={{ opacity: 0, y: 24 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: 24 }}
                      transition={{ duration: 0.2, ease: "easeOut" }}
                      className="w-full max-w-md"
                    >
                      <QueuePanel
                        playlist={playlist}
                        playlistIndex={playlistIndex}
                        isPlaying={isPlaying}
                        playAt={playAt}
                        reorderQueue={reorderQueue}
                        className="max-h-[40dvh]"
                      />
                    </motion.div>
                  )}
                </AnimatePresence>
              </motion.div>
            )}
          </AnimatePresence>
        </>
      )}
    </>
  );
}
