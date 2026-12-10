import { Pause, Play, Radio, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { motion, AnimatePresence } from 'framer-motion';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { getCatalog, shuffled } from '@/lib/trackCatalog';
import { REACTIONS } from '@/lib/partyEmojis';
import { handleImageError } from '@/lib/imageFallback';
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

/**
 * The room's stage: big cover, title, progress, transport controls (HOST ONLY),
 * your own volume, and one-tap reactions that float across everyone's screen.
 * Guests see a read-only progress bar - the host drives the room's playback.
 */
export default function NowPlaying({ song, isPlaying, role, onReact }) {
  const currentTime = usePlayerStore((s) => s.currentTime);
  const duration = usePlayerStore((s) => s.duration);
  const volume = usePlayerStore((s) => s.volume);
  const store = usePlayerStore;
  const isHost = role === 'host';

  const startRandom = () => {
    const pick = shuffled(getCatalog())[0];
    if (pick) store.getState().playSong(pick, true);
  };

  return (
    <div className="mx-auto flex w-full max-w-xl flex-col items-center text-center">
      {/* Cover */}
      <div className="relative aspect-square w-[min(24rem,72vw)] lg:w-[min(26rem,38vh+8rem)]">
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
              className={cn('size-full rounded-[4px] object-cover shadow-[0_30px_80px_-20px_rgba(0,0,0,0.8)] transition-[filter] duration-500', !isPlaying && 'brightness-75')}
            />
          ) : (
            <div className="grid size-full place-items-center rounded-[4px] border border-dashed border-white/25 text-white/30">
              <Radio className="size-12" />
            </div>
          )}
        </AnimatePresence>
        {song && (
          <span className="absolute left-3 top-3 inline-flex items-center gap-1.5 rounded-[2px] bg-black/70 px-2 py-1 text-[0.62rem] font-semibold uppercase tracking-[0.18em] backdrop-blur-sm">
            <span className={cn('size-1.5 rounded-full', isPlaying ? 'animate-pulse bg-juow-accent' : 'bg-white/40')} />
            {isPlaying ? 'Playing' : 'Paused'}
          </span>
        )}
      </div>

      {/* Title */}
      <div className="mt-7 w-full">
        {song ? (
          <>
            <h2 className="font-[family-name:var(--font-anton)] text-4xl leading-[0.95] sm:text-5xl">{song.songTitle}</h2>
            <p className="mt-2 text-base text-white/65">{song.artistName}</p>
          </>
        ) : (
          <>
            <h2 className="font-[family-name:var(--font-anton)] text-3xl leading-[0.95] text-white/50">Nothing playing yet</h2>
            <p className="mt-2 text-sm text-white/55">{isHost ? 'Pick a song from Up next, or start with a random one.' : 'Waiting for the host to start the music…'}</p>
            {isHost && (
              <button type="button" onClick={startRandom} className="mt-4 inline-flex h-10 items-center gap-2 rounded-[4px] bg-juow-accent px-4 text-sm font-semibold text-black hover:bg-juow-accent/90">
                <Play className="size-4 fill-black" /> Start with a random song
              </button>
            )}
          </>
        )}
      </div>

      {/* Progress */}
      <div className="mt-6 w-full">
        <Range value={currentTime} max={duration} disabled={!isHost || !song} label="Seek" onChange={(t) => store.getState().requestSeek(t)} />
        <div className="mt-1 flex justify-between font-mono text-[0.7rem] tabular-nums text-white/50">
          <span>{fmt(currentTime)}</span>
          <span>{fmt(duration)}</span>
        </div>
      </div>

      {/* Controls */}
      <div className="mt-3 flex w-full items-center justify-between gap-4">
        <div className="w-28 shrink-0" />
        {isHost ? (
          <div className="flex items-center gap-3" role="group" aria-label="Playback controls">
            <button type="button" onClick={() => store.getState().prev()} className="grid size-11 place-items-center rounded-full text-white/85 transition-colors hover:bg-white/10 hover:text-white" aria-label="Previous">
              <SkipBack className="size-5 fill-current" />
            </button>
            <button
              type="button"
              onClick={() => (song ? store.getState().togglePlay() : startRandom())}
              className="grid size-16 place-items-center rounded-full bg-white text-black transition-transform hover:scale-[1.05] active:scale-95"
              aria-label={isPlaying ? 'Pause' : 'Play'}
            >
              {isPlaying ? <Pause className="size-7 fill-black" /> : <Play className="ml-0.5 size-7 fill-black" />}
            </button>
            <button type="button" onClick={() => store.getState().next()} className="grid size-11 place-items-center rounded-full text-white/85 transition-colors hover:bg-white/10 hover:text-white" aria-label="Next">
              <SkipForward className="size-5 fill-current" />
            </button>
          </div>
        ) : (
          <p className="max-w-[15rem] text-xs leading-relaxed text-white/50">
            <span className="font-semibold uppercase tracking-[0.16em] text-white/70">The host controls playback.</span> Your player follows automatically.
          </p>
        )}
        <label className="flex w-28 shrink-0 items-center justify-end gap-2 text-white/60">
          <button type="button" onClick={() => store.getState().setVolume(volume > 0 ? 0 : 0.85)} aria-label={volume > 0 ? 'Mute' : 'Unmute'} className="hover:text-white">
            {volume > 0 ? <Volume2 className="size-4" /> : <VolumeX className="size-4" />}
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={volume}
            onChange={(e) => store.getState().setVolume(Number(e.target.value))}
            aria-label="Your volume"
            className="h-1 w-16 cursor-pointer accent-white"
          />
        </label>
      </div>

      {/* Reactions */}
      <div className="mt-6 flex items-center justify-center gap-1.5 rounded-full border border-white/15 bg-black/30 px-2 py-1.5 backdrop-blur-md" role="group" aria-label="Reactions">
        {REACTIONS.map((emoji) => (
          <button key={emoji} type="button" onClick={() => onReact(emoji)} aria-label={`React ${emoji}`} className="grid size-10 place-items-center rounded-full text-xl transition-transform hover:scale-125 hover:bg-white/10 active:scale-90">
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}
