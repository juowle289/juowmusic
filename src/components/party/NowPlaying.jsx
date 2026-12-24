import { useEffect } from 'react';
import { Pause, Play, Radio, Repeat1, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { motion, AnimatePresence } from 'motion/react';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { getCatalog, shuffled } from '@/lib/trackCatalog';
import { handleImageError } from '@/lib/imageFallback';
import PartyYouTube from '@/components/party/PartyYouTube';
import VinylDisc from '@/components/VinylDisc';
import { isYouTubeSong } from '@/lib/partySong';
import { cn } from '@/lib/utils';

const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

function Range({ value, max, onChange, disabled, label }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="group relative h-5">
      <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 rounded-full bg-white/20">
        <div className="h-full rounded-full bg-white" style={{ width: `${pct}%` }} />
      </div>
      {!disabled && (
        <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 rounded-full bg-white opacity-0 transition-opacity group-hover:opacity-100" style={{ left: `${pct}%` }} />
      )}
      <input
        type="range"
        min={0}
        max={Math.max(max, 1)}
        step={0.1}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(Number(e.target.value))}
        className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-default"
      />
    </div>
  );
}

// Hover effects below never scale the *button* itself (its hit area would move
// under the pointer and flicker between hover / not-hover). Colour changes only,
// or the scale goes on an inner element while the button stays put.
const ghostBtn = 'grid size-11 place-items-center rounded-full text-white/85 transition-colors duration-150 hover:bg-white/10 hover:text-white active:bg-white/20';

/**
 * The room's stage, drawn as ONE rectangular card: the cover (or the YouTube video) and the
 * player controls under it are exactly the same width. It is sized to fit the screen with no
 * scrolling - on a short window the cover gets less tall (and is cropped) rather than the card
 * getting taller.
 *
 * Host controls: previous / play-pause / next and repeat-this-song. Guests get a read-only
 * progress bar. Reactions live behind a small toggle so they never take up room.
 * `compact` is the smaller card used beside the large lyrics.
 *
 * Important: this component is rendered at the same place in the tree in every layout, so a
 * YouTube iframe inside it is never torn down (and the video never restarts) when the layout
 * changes - only the classes change.
 */
export default function NowPlaying({ song, isPlaying, role, compact = false }) {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const repeatOne = usePlayerStore((s) => s.repeatOne);
  const store = usePlayerStore;
  const isHost = role === 'host';
  const isYouTube = isYouTubeSong(song);

  // Repeat applies to the song it was switched on for.
  useEffect(() => {
    store.getState().setRepeatOne(false);
  }, [song?.slug, store]);

  // "Previous" restarts the song after 3 s (the store only resets its own clock; a YouTube
  // video needs the explicit seek).
  const goPrev = () => {
    const s = store.getState();
    if (isYouTubeSong(s.currentSong) && s.currentTime > 3) s.requestSeek(0);
    else s.prev();
  };

  const startRandom = () => {
    const pick = shuffled(getCatalog())[0];
    if (pick) store.getState().playSong(pick, true);
  };

  // --- one width for the whole card -------------------------------------------------------
  // The cover's height follows the window height (so the card always fits without scrolling);
  // the card is never narrower than the controls need (18rem).
  const cover = compact ? 'clamp(8rem, calc(100svh - 25rem), 18rem)' : 'clamp(8rem, calc(100svh - 25rem), 26rem)';
  const videoWidth = compact ? '22.5rem' : 'clamp(22.5rem, calc((100svh - 25rem) * 1.7778), 40rem)';
  const widthClass = isYouTube
    ? compact
      ? 'w-full max-w-sm lg:w-[22.5rem]'
      : 'w-full max-w-md lg:w-[var(--video-w)] lg:max-w-none'
    : 'w-[min(18rem,100%)] lg:w-[max(var(--cover-h),18rem)]';

  return (
    <div className={cn('mx-auto flex flex-col items-center text-center', widthClass)} style={{ '--cover-h': cover, '--video-w': videoWidth }}>
      {isYouTube ? (
        // The video is shown as it is - unobscured and uncropped, never as a backdrop.
        <div className="w-full" data-yt-stage>
          <PartyYouTube song={song} isHost={isHost} />
        </div>
      ) : (
        <div className={cn('relative aspect-square shrink-0 lg:aspect-auto lg:h-[var(--cover-h)] lg:w-full', compact ? 'w-full' : 'w-[clamp(8rem,calc(100dvh-26rem),100%)]')}>
          {song && (
            <>
              {/* Soft glow in the cover's own colours, and the site's vinyl sliding out from behind it. */}
              <img aria-hidden src={song.coverSrc} alt="" className="pointer-events-none absolute inset-0 size-full scale-105 rounded-[4px] object-cover opacity-55 blur-3xl" />
              <VinylDisc
                labelId="party"
                labelSrc={song.coverSrc}
                spinning={isPlaying}
                className={cn('pointer-events-none absolute right-0 top-[4%] z-0 hidden aspect-square h-[92%] transition-transform duration-700 ease-out lg:block', isPlaying ? 'translate-x-[30%]' : 'translate-x-[4%]')}
              />
            </>
          )}
          <AnimatePresence mode="wait" initial={false}>
            {song ? (
              <motion.img
                key={song.slug}
                src={song.coverSrc}
                alt={`${song.songTitle} cover`}
                onError={handleImageError}
                initial={{ opacity: 0, scale: 0.96 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0, scale: 1.02 }}
                transition={{ duration: 0.5, ease: [0.22, 1, 0.36, 1] }}
                className={cn('relative z-10 size-full rounded-[4px] object-cover shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/20 transition-[filter] duration-500', !isPlaying && 'brightness-75')}
              />
            ) : (
              <div className="grid size-full place-items-center rounded-[4px] border border-dashed border-white/25 text-white/30">
                <Radio className="size-12" />
              </div>
            )}
          </AnimatePresence>
        </div>
      )}

      {/* Title */}
      <div className="mt-3 w-full lg:mt-6">
        {song ? (
          <>
            <h2 className={cn('font-[family-name:var(--font-anton)] leading-[0.95]', compact ? 'text-2xl lg:text-[clamp(1.4rem,3.4vh,2rem)]' : 'text-2xl sm:text-4xl lg:text-[clamp(1.75rem,4.4vh,3rem)]')}>{song.songTitle}</h2>
            <p className="mt-2 text-base text-white/65">{song.artistName}</p>
          </>
        ) : (
          <>
            <h2 className="font-[family-name:var(--font-anton)] text-3xl leading-[0.95] text-white/50">Nothing playing yet</h2>
            <p className="mt-2 text-sm text-white/55">{isHost ? 'Pick a song from Up next, or start with a random one.' : 'Waiting for the host to start the music…'}</p>
            {isHost && (
              <button type="button" onClick={startRandom} className="mt-3 inline-flex h-10 items-center gap-2 rounded-[4px] bg-juow-accent px-4 text-sm font-semibold text-black transition-colors hover:bg-juow-accent/85">
                <Play className="size-4 fill-black" /> Start with a random song
              </button>
            )}
          </>
        )}
      </div>

      {/* Progress */}
      <div className="mt-2 w-full lg:mt-5">
        <Range value={currentTime} max={duration} disabled={!isHost || !song} label="Seek" onChange={(t) => store.getState().requestSeek(t)} />
        <div className="mt-1 flex justify-between font-mono text-[0.7rem] tabular-nums text-white/50">
          <span>{fmt(currentTime)}</span>
          <span>{fmt(duration)}</span>
        </div>
      </div>

      {/* Controls: [repeat · reactions]  [prev · play · next]  [volume] */}
      <div className="mt-2 grid w-full grid-cols-[1fr_auto_1fr] items-center gap-1 sm:gap-2">
        <div className="flex items-center justify-start gap-0.5">
          {isHost && (
            <button
              type="button"
              onClick={() => store.getState().setRepeatOne(!repeatOne)}
              aria-pressed={repeatOne}
              aria-label={repeatOne ? 'Stop repeating this song' : 'Repeat this song'}
              title={repeatOne ? 'Repeating this song' : 'Repeat this song'}
              className={cn(ghostBtn, repeatOne && 'bg-juow-accent/15 text-juow-accent hover:bg-juow-accent/25 hover:text-juow-accent')}
            >
              <Repeat1 className="size-5" />
            </button>
          )}

        </div>

        {isHost ? (
          <div className="flex items-center gap-1 sm:gap-2" role="group" aria-label="Playback controls">
            <button type="button" onClick={goPrev} className={ghostBtn} aria-label="Previous">
              <SkipBack className="size-5 fill-current" />
            </button>
            <button
              type="button"
              onClick={() => (song ? store.getState().togglePlay() : startRandom())}
              className="grid size-14 place-items-center rounded-full bg-white text-black shadow-[0_8px_30px_rgba(255,255,255,0.25)] transition-colors duration-150 hover:bg-white/85 active:bg-white/70 sm:size-16"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="size-6 fill-black sm:size-7" /> : <Play className="ml-0.5 size-6 fill-black sm:size-7" />}
            </button>
            <button type="button" onClick={() => store.getState().next()} className={ghostBtn} aria-label="Next">
              <SkipForward className="size-5 fill-current" />
            </button>
          </div>
        ) : (
          <p className="max-w-[9rem] text-[0.68rem] leading-snug text-white/50">
            <span className="font-semibold uppercase tracking-[0.12em] text-white/70">Host controls playback.</span>
          </p>
        )}

        <div className="flex items-center justify-end text-white/60">
          <button type="button" onClick={() => store.getState().setVolume(volume > 0 ? 0 : 0.85)} aria-label={volume > 0 ? 'Mute' : 'Unmute'} title={volume > 0 ? 'Mute' : 'Unmute'} className={ghostBtn}>
            {volume > 0 ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
