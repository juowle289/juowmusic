import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, Loader2, Minus, Plus, RefreshCw, X } from 'lucide-react';
import { loadYouTubeIframeApi, YT_PLAYER_ERRORS } from '@/lib/integrations/youtube';
import { fetchLyrics, findActiveLine } from '@/lib/integrations/lrclib';
import { cn } from '@/lib/utils';

const OFFSET_KEY = 'juow:lyrics-offset:';
const readOffset = (id) => {
  try {
    return Number(localStorage.getItem(OFFSET_KEY + id)) || 0;
  } catch {
    return 0;
  }
};

/**
 * Plays one imported song: YouTube's own embedded player (kept visible and at
 * least 200x200, as the API terms require - no hidden "audio only" player) next
 * to LRCLIB lyrics that follow the playhead. Click a line to seek.
 *
 * Player errors 100 / 101 / 150 (removed, or the owner blocked embedding) are
 * reported and `onRematch` lets the parent look for another upload.
 */
export default function YouTubeStage({ item, onClose, onRematch, onEnded }) {
  const onEndedRef = useRef(onEnded);
  onEndedRef.current = onEnded;
  const hostRef = useRef(null);
  const playerRef = useRef(null);
  const listRef = useRef(null);
  const [time, setTime] = useState(0);
  const [playerError, setPlayerError] = useState(null); // { message, canRematch }
  const [loadingPlayer, setLoadingPlayer] = useState(true);
  const [lyrics, setLyrics] = useState({ status: 'loading' });
  const [offset, setOffset] = useState(() => readOffset(item.id));
  const [videoDuration, setVideoDuration] = useState(item.durationSec || 0);

  // ---- player ---------------------------------------------------------------
  useEffect(() => {
    let cancelled = false;
    let timer;
    setPlayerError(null);
    setLoadingPlayer(true);
    setTime(item.start || 0);

    loadYouTubeIframeApi()
      .then((YT) => {
        if (cancelled || !hostRef.current) return;
        const mount = document.createElement('div');
        hostRef.current.replaceChildren(mount);
        playerRef.current = new YT.Player(mount, {
          width: '100%',
          height: '100%',
          videoId: item.videoId,
          playerVars: { autoplay: 1, start: Math.floor(item.start || 0), playsinline: 1, rel: 0, origin: window.location.origin },
          events: {
            onReady: (e) => {
              setLoadingPlayer(false);
              setVideoDuration(e.target.getDuration() || item.durationSec || 0);
            },
            onStateChange: (e) => {
              if (e.data === 0) onEndedRef.current?.(); // 0 = ended
            },
            onError: (e) => {
              const [message, canRematch] = YT_PLAYER_ERRORS[e.data] ?? ['The video could not be played.', true];
              setPlayerError({ message, canRematch });
              setLoadingPlayer(false);
            },
          },
        });
        timer = setInterval(() => {
          const p = playerRef.current;
          if (p?.getCurrentTime && p.getPlayerState?.() === 1) setTime(p.getCurrentTime());
        }, 250);
      })
      .catch((error) => {
        if (cancelled) return;
        setPlayerError({ message: error.message, canRematch: false });
        setLoadingPlayer(false);
      });

    return () => {
      cancelled = true;
      clearInterval(timer);
      playerRef.current?.destroy?.();
      playerRef.current = null;
    };
  }, [item.videoId, item.start, item.durationSec]);

  // ---- lyrics (LRCLIB via /api/lyrics) --------------------------------------
  useEffect(() => {
    let cancelled = false;
    setLyrics({ status: 'loading' });
    fetchLyrics({ title: item.title, artist: item.artist, album: item.album, durationSec: item.durationSec })
      .then((data) => !cancelled && setLyrics({ status: data.found ? 'ok' : 'none', data }))
      .catch((error) => !cancelled && setLyrics({ status: 'error', message: error.message }));
    return () => {
      cancelled = true;
    };
  }, [item.id, item.title, item.artist, item.album, item.durationSec]);

  const lines = lyrics.data?.lines ?? [];
  const synced = lines.length > 0;
  const active = synced ? findActiveLine(lines, time - offset) : -1;

  useEffect(() => {
    const box = listRef.current;
    const el = box?.querySelector('[data-active="true"]');
    if (!box || !el) return;
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' });
  }, [active]);

  const shift = (delta) => {
    const next = Math.round((offset + delta) * 10) / 10;
    setOffset(next);
    try {
      localStorage.setItem(OFFSET_KEY + item.id, String(next));
    } catch {
      // not worth failing over
    }
  };
  const seek = (t) => {
    playerRef.current?.seekTo?.(Math.max(0, t + offset), true);
    setTime(t + offset);
  };

  const lengthMismatch = useMemo(() => {
    const d = lyrics.data?.duration;
    return d && videoDuration && Math.abs(d - videoDuration) > 6 ? Math.round(videoDuration - d) : 0;
  }, [lyrics.data, videoDuration]);

  return (
    <section className="rounded-[4px] border border-page-fg/15 bg-page-fg/[0.04] p-4 sm:p-5">
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-juow-accent">Now playing</p>
          <h2 className="truncate font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide text-juow-soft">{item.title}</h2>
          <p className="truncate text-sm text-juow-soft/60">{item.artist}</p>
        </div>
        <button type="button" onClick={onClose} aria-label="Close player" className="grid size-10 shrink-0 place-items-center rounded-[2px] text-juow-soft/60 hover:text-juow-soft">
          <X className="size-5" />
        </button>
      </div>

      <div className="grid gap-5 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <div>
          {/* Visible, >= 200px tall: required by the YouTube API terms. */}
          <div className="relative w-full overflow-hidden rounded-[4px] bg-black" style={{ aspectRatio: '16 / 9', minHeight: 200 }}>
            <div ref={hostRef} className="absolute inset-0 [&>iframe]:size-full" />
            {loadingPlayer && !playerError && (
              <div className="pointer-events-none absolute inset-0 grid place-items-center text-white/60">
                <Loader2 className="size-6 animate-spin" />
              </div>
            )}
          </div>
          {playerError && (
            <div className="mt-3 flex items-start gap-3 rounded-[4px] border border-amber-500/40 bg-amber-500/10 p-3 text-sm text-juow-soft">
              <AlertTriangle className="mt-0.5 size-4 shrink-0 text-amber-500" />
              <div className="flex-1">
                <p>{playerError.message}</p>
                {playerError.canRematch && onRematch && (
                  <button type="button" onClick={() => onRematch(item)} className="mt-2 inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-wider text-juow-accent hover:underline">
                    <RefreshCw className="size-3.5" /> Find another version
                  </button>
                )}
              </div>
            </div>
          )}
          <p className="mt-2 text-[0.7rem] text-juow-soft/45">Video and audio are streamed by YouTube.</p>
        </div>

        {/* Lyrics */}
        <div className="flex min-h-0 flex-col">
          <div className="mb-2 flex items-center justify-between gap-2 text-[0.68rem] font-semibold uppercase tracking-[0.2em] text-juow-soft/50">
            Lyrics
            {synced && (
              <span className="flex items-center gap-1 normal-case tracking-normal" title="Shift the lyrics if they run early or late (music videos often have an intro)">
                <button type="button" onClick={() => shift(-0.5)} aria-label="Lyrics earlier" className="grid size-9 place-items-center rounded-[2px] border border-page-fg/20 hover:border-juow-accent sm:size-6">
                  <Minus className="size-3" />
                </button>
                <span className="w-12 text-center font-mono text-xs tabular-nums text-juow-soft/70">{offset > 0 ? '+' : ''}{offset.toFixed(1)}s</span>
                <button type="button" onClick={() => shift(0.5)} aria-label="Lyrics later" className="grid size-9 place-items-center rounded-[2px] border border-page-fg/20 hover:border-juow-accent sm:size-6">
                  <Plus className="size-3" />
                </button>
              </span>
            )}
          </div>

          <div ref={listRef} className="relative h-[min(22rem,50svh)] overflow-y-auto overscroll-contain rounded-[4px] border border-page-fg/10 bg-page-fg/[0.03] px-4 py-3" style={{ scrollbarWidth: 'thin' }}>
            {lyrics.status === 'loading' && (
              <p className="flex items-center gap-2 py-6 text-sm text-juow-soft/50">
                <Loader2 className="size-4 animate-spin" /> Looking for lyrics…
              </p>
            )}
            {lyrics.status === 'error' && <p className="py-6 text-sm text-juow-soft/55">The lyrics service is not reachable right now.</p>}
            {lyrics.status === 'none' && <p className="py-6 text-sm text-juow-soft/55">No lyrics found for this upload. (It may be a remix, a live cut, or too new for the community database.)</p>}
            {lyrics.status === 'ok' && lyrics.data.instrumental && <p className="py-6 text-sm text-juow-soft/55">Instrumental - no lyrics.</p>}
            {lyrics.status === 'ok' && !lyrics.data.instrumental && synced && (
              <ul className="space-y-2.5 py-[30%]">
                {lines.map((l, i) => (
                  <li key={`${l.t}-${i}`} data-active={i === active}>
                    <button
                      type="button"
                      onClick={() => seek(l.t)}
                      className={cn(
                        'block w-full text-left text-lg leading-snug transition-all duration-300',
                        i === active ? 'font-semibold text-juow-accent' : i < active ? 'text-juow-soft/35' : 'text-juow-soft/60 hover:text-juow-soft',
                      )}
                    >
                      {l.text || '♪'}
                    </button>
                  </li>
                ))}
              </ul>
            )}
            {lyrics.status === 'ok' && !lyrics.data.instrumental && !synced && lyrics.data.plain && (
              <p className="whitespace-pre-line text-sm leading-relaxed text-juow-soft/85">{lyrics.data.plain}</p>
            )}
          </div>

          {lengthMismatch !== 0 && synced && (
            <p className="mt-2 text-xs text-amber-500">
              This upload is {Math.abs(lengthMismatch)}s {lengthMismatch > 0 ? 'longer' : 'shorter'} than the version the lyrics were timed for - use the +/- buttons if they drift.
            </p>
          )}
          {lyrics.status === 'ok' && (
            <p className="mt-2 text-[0.7rem] text-juow-soft/45">
              {synced ? 'Synced' : 'Plain'} lyrics from{' '}
              <a href="https://lrclib.net" target="_blank" rel="noreferrer" className="underline underline-offset-2 hover:text-juow-accent">
                LRCLIB
              </a>
              , contributed by its community.
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
