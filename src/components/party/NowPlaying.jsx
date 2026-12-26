import { useEffect, useRef, useState } from 'react';
import ElasticScrubber from '@/components/party/ElasticScrubber';
import { Pause, Play, Radio, Repeat1, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { motion, AnimatePresence, useMotionValue, useReducedMotion, useSpring } from 'motion/react';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { getCatalog, shuffled } from '@/lib/trackCatalog';
import { handleImageError } from '@/lib/imageFallback';
import PartyYouTube from '@/components/party/PartyYouTube';
import { isYouTubeSong } from '@/lib/partySong';
import { cn } from '@/lib/utils';
import useNextUp, { NEXT_UP_SECONDS } from '@/hooks/useNextUp';

const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

/** Tilts its content towards the mouse. The outer box is measured and never transforms, so the
 * tilt cannot feed back into the pointer maths. Off for touch and prefers-reduced-motion. */
function TiltCover({ children }) {
  const reduce = useReducedMotion();
  const x = useMotionValue(0);
  const y = useMotionValue(0);
  const rotateX = useSpring(x, { stiffness: 220, damping: 20 });
  const rotateY = useSpring(y, { stiffness: 220, damping: 20 });
  const reset = () => {
    x.set(0);
    y.set(0);
  };
  return (
    <div
      className="relative z-10 size-full [perspective:800px]"
      onPointerMove={(e) => {
        if (reduce || e.pointerType !== 'mouse') return;
        const r = e.currentTarget.getBoundingClientRect();
        x.set((0.5 - (e.clientY - r.top) / r.height) * 16);
        y.set(((e.clientX - r.left) / r.width - 0.5) * 16);
      }}
      onPointerLeave={reset}
    >
      <motion.div className="relative size-full" style={{ rotateX, rotateY }}>
        {children}
      </motion.div>
    </div>
  );
}

const EASE = [0.22, 1, 0.36, 1];
const IN_PLACE = 'translate3d(0px, 0%, 0px) scale(1)';

/** The waiting song during the last seconds. Only transform / opacity animate (opacity alone with reduced motion). */
function UpNextCard({ song, left, reduce, className }) {
  return (
    <AnimatePresence>
      {song && (
        <motion.div
          key={song.slug}
          className={cn('pointer-events-none absolute z-20 flex items-center gap-2.5 overflow-hidden rounded-[4px] bg-black/80 p-2 text-left', className)}
          initial={{ opacity: 0, transform: reduce ? IN_PLACE : 'translate3d(0px, 24%, 0px) scale(1)' }}
          animate={{ opacity: 1, transform: IN_PLACE }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.4, ease: EASE }}
        >
          <img src={song.coverSrc} alt="" onError={handleImageError} className="size-11 shrink-0 rounded-[2px] object-cover" />
          <span className="min-w-0 flex-1">
            <span className="block text-[0.6rem] font-bold uppercase tracking-[0.14em] text-juow-accent">Up next</span>
            <span className="block truncate text-sm font-semibold text-white">{song.songTitle}</span>
            <span className="block truncate text-xs text-white/65">{song.artistName}</span>
          </span>
          <span
            aria-hidden
            className="absolute inset-x-0 bottom-0 h-0.5 origin-left bg-juow-accent transition-transform duration-300 ease-linear motion-reduce:transition-none"
            style={{ transform: `scaleX(${left / NEXT_UP_SECONDS})` }}
          />
        </motion.div>
      )}
    </AnimatePresence>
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
export default function NowPlaying({ song, isPlaying, role, compact = false, guestNext = null }) {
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

  // Unmuting goes back to the level from before the mute.
  const lastVolumeRef = useRef(0.85);
  const toggleMute = () => {
    if (volume > 0) lastVolumeRef.current = volume;
    store.getState().setVolume(volume > 0 ? 0 : lastVolumeRef.current);
  };
  // Time under the finger while the progress bar is being dragged.
  const [seekPreview, setSeekPreview] = useState(null);

  // Last 5 s: preview the song that follows (picture only - /party never crossfades audio).
  // The host's follower is in its own playlist; a guest only knows the room's queue.
  const hostNext = usePlayerStore((s) => (s.playlistIndex >= 0 ? s.playlist[s.playlistIndex + 1] : null));
  const localSlug = usePlayerStore((s) => s.currentSong?.slug);
  const follower = isHost ? hostNext : guestNext;
  const upNext = useNextUp({
    // The clock must belong to the song on stage (a guest's player can lag the room for a moment).
    enabled: Boolean(song) && localSlug === song?.slug && currentTime > 0 && !(isHost && repeatOne),
    current: song,
    next: follower && follower.slug !== song?.slug ? follower : null,
    currentTime,
    duration,
  });
  // The previewed song grows into the main slot when it becomes the current one.
  const previewedRef = useRef(null);
  if (upNext.song) previewedRef.current = upNext.song.slug;
  const arriving = Boolean(song) && previewedRef.current === song.slug;
  const coverFrom = upNext.reduce ? IN_PLACE : arriving ? 'translate3d(0px, 34%, 0px) scale(0.3)' : 'translate3d(0px, 0%, 0px) scale(0.96)';

  // --- one width for the whole card -------------------------------------------------------
  // The cover's height follows the window height (so the card always fits without scrolling);
  // the card is never narrower than the controls need (18rem).
  const cover = compact ? 'clamp(8rem, calc(100svh - 25rem), 18rem)' : 'clamp(8rem, calc(100svh - 25rem), 26rem)';
  const videoWidth = compact ? '22.5rem' : 'clamp(22.5rem, calc((100svh - 25rem) * 1.7778), 40rem)';
  const widthClass = isYouTube
    ? compact
      ? 'w-full max-w-sm lg:w-[22.5rem]'
      : 'w-full max-w-md lg:w-[var(--video-w)] lg:max-w-full'
    : 'w-[min(18rem,100%)] lg:w-[max(var(--cover-h),18rem)] lg:max-w-full';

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
              {/* Soft glow in the cover's own colours. */}
              <img aria-hidden src={song.coverSrc} alt="" className="pointer-events-none absolute inset-0 size-full scale-105 rounded-[4px] object-cover opacity-55 blur-3xl" />
            </>
          )}
          <TiltCover>
          <AnimatePresence initial={false}>
            {song ? (
              <motion.img
                key={song.slug}
                src={song.coverSrc}
                alt={`${song.songTitle} cover`}
                onError={handleImageError}
                initial={{ opacity: 0, transform: coverFrom }}
                animate={{ opacity: 1, transform: IN_PLACE }}
                exit={{ opacity: 0, transition: { duration: 0.3 } }}
                transition={{ duration: 0.5, ease: EASE }}
                className={cn('absolute inset-0 z-10 size-full rounded-[4px] object-cover shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] ring-1 ring-white/20 transition-[filter] duration-500', !isPlaying && 'brightness-75')}
              />
            ) : (
              <div className="grid size-full place-items-center rounded-[4px] border border-dashed border-white/25 text-white/30">
                <Radio className="size-12" />
              </div>
            )}
          </AnimatePresence>
          </TiltCover>
          <UpNextCard song={upNext.song} left={upNext.left} reduce={upNext.reduce} className="inset-x-2 bottom-2" />
        </div>
      )}

      {/* Title */}
      <div className="relative mt-3 w-full lg:mt-6">
        {/* Never over a YouTube video: there the preview sits on the title instead. */}
        {isYouTube && <UpNextCard song={upNext.song} left={upNext.left} reduce={upNext.reduce} className="inset-0" />}
        {song ? (
          <motion.div key={song.slug} initial={{ opacity: 0, transform: upNext.reduce ? IN_PLACE : 'translate3d(0px, 12%, 0px) scale(1)' }} animate={{ opacity: 1, transform: IN_PLACE }} transition={{ duration: 0.4, ease: EASE }}>
            <h2 className={cn('font-[family-name:var(--font-anton)] leading-[0.95]', compact ? 'text-2xl lg:text-[clamp(1.4rem,3.4vh,2rem)]' : 'text-2xl sm:text-4xl lg:text-[clamp(1.75rem,4.4vh,3rem)]')}>{song.songTitle}</h2>
            <p className="mt-2 text-base text-white/65">{song.artistName}</p>
          </motion.div>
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
      <div className="mt-1 w-full lg:mt-4">
        <ElasticScrubber value={currentTime} max={duration} disabled={!isHost || !song} label="Seek" onSeek={(t) => store.getState().requestSeek(t)} onPreview={setSeekPreview} />
        <div className="flex justify-between text-xs tabular-nums text-white/65">
          <span>{fmt(seekPreview ?? currentTime)}</span>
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
          <button type="button" onClick={toggleMute} aria-label={volume > 0 ? 'Mute' : 'Unmute'} title={volume > 0 ? 'Mute' : 'Unmute'} className={ghostBtn}>
            {volume > 0 ? <Volume2 className="size-5" /> : <VolumeX className="size-5" />}
          </button>
        </div>
      </div>
    </div>
  );
}
