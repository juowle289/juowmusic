import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle } from 'lucide-react';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { loadYouTubeIframeApi, YT_PLAYER_ERRORS } from '@/lib/integrations/youtube';
import { fetchLyrics, findActiveLine } from '@/lib/integrations/lrclib';
import { ytBridge } from '@/lib/ytBridge';
import { cn } from '@/lib/utils';

// IFrame Player API states
const ENDED = 0;
const PLAYING = 1;
const PAUSED = 2;

/**
 * The room's stage for a YouTube song: YouTube's own player, visible and unobscured
 * (the API terms forbid hiding it), plus a karaoke strip underneath. It is a view
 * onto the shared player store, exactly like the <audio> engine is for MP3 songs:
 *   store.isPlaying / volume  -> play, pause, volume
 *   ytBridge.seek             -> seekTo (host scrub, guest drift correction)
 *   position / duration       -> written back to the store 4x per second, so the
 *                                host's broadcast, the progress bar and the sync
 *                                diagnostics all read the real playhead.
 * One iframe is created and then reused for every following song (loadVideoById):
 * on iPhone, a brand-new iframe may be refused autoplay again, a reused one keeps
 * the permission the join tap earned.
 */
export default function PartyYouTube({ song, isHost }) {
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const loadedRef = useRef(null);
  const stateRef = useRef(-1);
  const lastCmdRef = useRef(0);
  const songRef = useRef(song);
  const hostFlagRef = useRef(isHost);
  songRef.current = song;
  hostFlagRef.current = isHost;

  const [ready, setReady] = useState(false);
  const [error, setError] = useState(null);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const volume = usePlayerStore((s) => s.volume);

  const command = (name) => {
    const p = playerRef.current;
    if (!p?.[name]) return;
    lastCmdRef.current = performance.now();
    p[name]();
  };

  // ---- create the player once -------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    let timer;
    const controller = {
      getCurrentTime: () => playerRef.current?.getCurrentTime?.() ?? 0,
      seek: (t) => {
        const p = playerRef.current;
        if (!p?.seekTo || loadedRef.current !== songRef.current.videoId) return false;
        p.seekTo(Math.max(0, t), true);
        return true;
      },
      unlock: () => {
        // Inside the join tap: un-mute and start, which is what iOS needs to allow audio.
        const p = playerRef.current;
        p?.unMute?.();
        if (usePlayerStore.getState().isPlaying) command('playVideo');
      },
    };

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        const mount = document.createElement('div');
        hostRef.current.replaceChildren(mount);
        const first = songRef.current;
        const startAt = ytBridge.takePending(first.videoId) ?? first.start ?? 0;
        playerRef.current = new YT.Player(mount, {
          width: '100%',
          height: '100%',
          videoId: first.videoId,
          playerVars: { autoplay: 0, start: Math.floor(startAt), playsinline: 1, rel: 0, origin: window.location.origin },
          events: {
            onReady: () => {
              loadedRef.current = first.videoId;
              ytBridge.attach(controller);
              setReady(true);
            },
            onStateChange: (e) => {
              const st = e.data;
              stateRef.current = st;
              const store = usePlayerStore.getState();
              const justCommanded = performance.now() - lastCmdRef.current < 800;
              if (st === PLAYING) {
                setError(null);
                if (store.playbackBlocked) usePlayerStore.setState({ playbackBlocked: false });
                // The host clicking YouTube's own play/pause button must reach the room.
                if (hostFlagRef.current && !store.isPlaying && !justCommanded) store.setPlaying(true);
              } else if (st === PAUSED) {
                if (hostFlagRef.current && store.isPlaying && !justCommanded) store.setPlaying(false);
              } else if (st === ENDED && hostFlagRef.current) {
                const p = playerRef.current;
                if (store.repeatOne) {
                  p.seekTo(0, true);
                  command('playVideo');
                } else if (store.playlistIndex < store.playlist.length - 1) {
                  store.next();
                } else {
                  store.setPlaying(false);
                }
              }
            },
            onError: (e) => {
              const [message] = YT_PLAYER_ERRORS[e.data] ?? ['This video could not be played.'];
              setError(hostFlagRef.current ? `${message} Skipping to the next song…` : `${message} It will resume with the next song.`);
              // Embedding blocked / removed: the host's room should not stall on it.
              if (hostFlagRef.current) setTimeout(() => usePlayerStore.getState().next(), 2500);
            },
          },
        });
      })
      .catch((err) => !cancelled && setError(err.message));

    // Position / duration into the store; keep guests from drifting into a paused state.
    timer = setInterval(() => {
      const p = playerRef.current;
      if (!p?.getCurrentTime || !loadedRef.current) return;
      const store = usePlayerStore.getState();
      const t = p.getCurrentTime();
      if (Number.isFinite(t)) store.setCurrentTime(t);
      const d = p.getDuration?.();
      if (d && Math.abs(d - store.duration) > 0.5) store.setDuration(d);

      const sinceCmd = performance.now() - lastCmdRef.current;
      if (store.isPlaying && !hostFlagRef.current && stateRef.current === PAUSED && sinceCmd > 1500) command('playVideo');
      // Asked to play for a few seconds but still not playing: the browser refused (autoplay
      // policy) - bring the "tap to start" gate back instead of staying silently stuck.
      if (store.isPlaying && [-1, 5].includes(stateRef.current) && sinceCmd > 3000 && !store.playbackBlocked) {
        usePlayerStore.setState({ playbackBlocked: true });
      }
    }, 250);

    return () => {
      cancelled = true;
      clearInterval(timer);
      ytBridge.detach(controller);
      playerRef.current?.destroy?.();
      playerRef.current = null;
      loadedRef.current = null;
    };
  }, []);

  // ---- a different video -------------------------------------------------------
  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p || loadedRef.current === song.videoId) return;
    const startAt = ytBridge.takePending(song.videoId) ?? song.start ?? 0;
    loadedRef.current = song.videoId;
    setError(null);
    const playing = usePlayerStore.getState().isPlaying;
    lastCmdRef.current = performance.now();
    if (playing) p.loadVideoById({ videoId: song.videoId, startSeconds: startAt });
    else p.cueVideoById({ videoId: song.videoId, startSeconds: startAt });
  }, [song.videoId, song.start, ready]);

  // ---- store -> player ---------------------------------------------------------
  useEffect(() => {
    if (!ready) return;
    command(isPlaying ? 'playVideo' : 'pauseVideo');
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isPlaying, ready]);

  useEffect(() => {
    const p = playerRef.current;
    if (!ready || !p) return;
    p.setVolume?.(Math.round(volume * 100));
    if (volume === 0) p.mute?.();
    else p.unMute?.();
  }, [volume, ready]);

  return (
    <div className="w-full">
      {/* Visible and at least 200 px tall, as the YouTube API terms require. */}
      <div className="relative w-full overflow-hidden rounded-[4px] bg-black shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)]" style={{ aspectRatio: '16 / 9', minHeight: 200 }}>
        <div ref={hostRef} className="absolute inset-0 [&>iframe]:size-full" />
        {error && (
          <div className="absolute inset-x-0 bottom-0 flex items-start gap-2 bg-black/80 p-3 text-left text-xs text-white">
            <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-400" /> {error}
          </div>
        )}
      </div>
      <KaraokeStrip song={song} />
    </div>
  );
}

/** Three lines of synced lyrics (LRCLIB) that follow the room's playhead. Fixed height, so a
 * song with no lyrics does not make the stage jump. */
function KaraokeStrip({ song }) {
  const time = usePlayerStore((s) => s.currentTime);
  const [state, setState] = useState({ key: null, lines: [] });
  const key = song.videoId;

  useEffect(() => {
    let cancelled = false;
    fetchLyrics({ title: song.songTitle, artist: song.artistName, durationSec: song.durationSec })
      .then((data) => !cancelled && setState({ key, lines: data.found ? (data.lines ?? []) : [] }))
      .catch(() => !cancelled && setState({ key, lines: [] }));
    return () => {
      cancelled = true;
    };
  }, [key, song.songTitle, song.artistName, song.durationSec]);

  const lines = state.key === key ? state.lines : [];
  const active = useMemo(() => (lines.length ? findActiveLine(lines, time) : -1), [lines, time]);
  const row = (i, tone) => (
    <p className={cn('truncate px-2 text-center transition-all duration-300', tone)}>{lines[i]?.text || (lines[i] ? '♪' : '\u00a0')}</p>
  );

  return (
    <div className="mt-3 h-[4.25rem] overflow-hidden text-sm leading-snug" aria-live="off">
      {lines.length === 0 ? (
        <p className="pt-5 text-center text-xs text-white/35">{state.key === key ? 'No synced lyrics for this video' : 'Looking for lyrics…'}</p>
      ) : (
        <>
          {row(active - 1, 'text-white/35')}
          {row(active, 'text-lg font-semibold text-juow-accent')}
          {row(active + 1, 'text-white/50')}
        </>
      )}
    </div>
  );
}
