import { Pause, Play, Radio, SkipBack, SkipForward, Volume2, VolumeX } from 'lucide-react';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { getCatalog, shuffled } from '@/lib/trackCatalog';
import { handleImageError } from '@/lib/imageFallback';
import { cn } from '@/lib/utils';

const fmt = (s) => {
  if (!Number.isFinite(s) || s < 0) return '0:00';
  return `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;
};

/** Numbered section label used across the party page ("01 - NOW PLAYING"). */
export function SectionLabel({ index, children, right }) {
  return (
    <div className="mb-3 flex items-center justify-between gap-3">
      <p className="flex items-center gap-2 text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-white/50">
        <span className="font-mono text-juow-accent">{index}</span>
        <span className="h-px w-5 bg-white/25" />
        {children}
      </p>
      {right}
    </div>
  );
}

function Range({ value, max, onChange, disabled, label }) {
  const pct = max > 0 ? Math.min(100, (value / max) * 100) : 0;
  return (
    <div className="group relative h-5">
      <div className="absolute inset-x-0 top-1/2 h-[3px] -translate-y-1/2 bg-white/20">
        <div className="h-full bg-juow-accent" style={{ width: `${pct}%` }} />
      </div>
      {!disabled && (
        <span className="absolute top-1/2 size-3 -translate-x-1/2 -translate-y-1/2 bg-white opacity-0 transition-opacity group-hover:opacity-100" style={{ left: `${pct}%` }} />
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
 * Hero block of the room: the cover, title, a progress bar and - for the HOST
 * ONLY - the transport controls. Guests see a read-only progress bar and their
 * own volume; the room's playback is driven by the host.
 */
export default function NowPlaying({ song, isPlaying, role, partyId, listeners }) {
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
    <section className="border border-white/15 bg-black/45 backdrop-blur-md">
      <div className="grid gap-6 p-5 sm:grid-cols-[minmax(0,14rem)_minmax(0,1fr)] sm:p-6">
        <div className="relative mx-auto aspect-square w-full max-w-[14rem] sm:mx-0">
          {song ? (
            <img src={song.coverSrc} alt={`${song.songTitle} cover`} className="size-full rounded-[2px] object-cover shadow-[0_24px_60px_-12px_rgba(0,0,0,0.7)]" onError={handleImageError} />
          ) : (
            <div className="grid size-full place-items-center rounded-[2px] border border-dashed border-white/25 text-white/30">
              <Radio className="size-10" />
            </div>
          )}
          {song && (
            <span className="absolute left-2 top-2 inline-flex items-center gap-1.5 bg-black/75 px-2 py-1 text-[0.6rem] font-semibold uppercase tracking-[0.18em]">
              <span className={cn('size-1.5 rounded-full', isPlaying ? 'animate-pulse bg-juow-accent' : 'bg-white/40')} />
              {isPlaying ? 'Live' : 'Paused'}
            </span>
          )}
        </div>

        <div className="flex min-w-0 flex-col justify-between gap-5">
          <div>
            <SectionLabel index="01">Now playing</SectionLabel>
            {song ? (
              <>
                <h2 className="font-[family-name:var(--font-anton)] text-4xl leading-[0.95] sm:text-5xl">{song.songTitle}</h2>
                <p className="mt-2 text-base text-white/70">{song.artistName}</p>
              </>
            ) : (
              <>
                <h2 className="font-[family-name:var(--font-anton)] text-3xl leading-[0.95] text-white/50">Nothing playing yet</h2>
                <p className="mt-2 text-sm text-white/55">{isHost ? 'Pick a song below, or start with a random one.' : 'Waiting for the host to start the music…'}</p>
                {isHost && (
                  <button type="button" onClick={startRandom} className="mt-4 inline-flex h-10 items-center gap-2 bg-juow-accent px-4 text-sm font-semibold text-black hover:bg-juow-accent/90">
                    <Play className="size-4 fill-black" /> Start with a random song
                  </button>
                )}
              </>
            )}
          </div>

          <div>
            <Range
              value={currentTime}
              max={duration}
              disabled={!isHost || !song}
              label="Seek"
              onChange={(t) => store.getState().requestSeek(t)}
            />
            <div className="mt-1 flex justify-between font-mono text-[0.7rem] tabular-nums text-white/50">
              <span>{fmt(currentTime)}</span>
              <span>{fmt(duration)}</span>
            </div>

            <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-3">
              {isHost ? (
                <div className="flex items-center gap-2" role="group" aria-label="Playback controls">
                  <button type="button" onClick={() => store.getState().prev()} className="grid size-10 place-items-center border border-white/20 text-white transition-colors hover:border-juow-accent hover:text-juow-accent" aria-label="Previous">
                    <SkipBack className="size-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => (song ? store.getState().togglePlay() : startRandom())}
                    className="grid size-12 place-items-center bg-juow-accent text-black transition-transform hover:scale-[1.04] active:scale-95"
                    aria-label={isPlaying ? 'Pause' : 'Play'}
                  >
                    {isPlaying ? <Pause className="size-5 fill-black" /> : <Play className="size-5 fill-black" />}
                  </button>
                  <button type="button" onClick={() => store.getState().next()} className="grid size-10 place-items-center border border-white/20 text-white transition-colors hover:border-juow-accent hover:text-juow-accent" aria-label="Next">
                    <SkipForward className="size-4" />
                  </button>
                </div>
              ) : (
                <p className="max-w-[16rem] text-xs leading-relaxed text-white/50">
                  <span className="font-semibold uppercase tracking-[0.16em] text-white/70">The host controls playback.</span> Your player stays in sync automatically.
                </p>
              )}

              <label className="ml-auto flex items-center gap-2 text-white/60">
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
                  className="h-1 w-24 cursor-pointer accent-[#feec93]"
                />
              </label>
            </div>
          </div>
        </div>
      </div>

      <div className="flex items-center justify-between border-t border-white/10 px-5 py-2 text-[0.65rem] uppercase tracking-[0.2em] text-white/40 sm:px-6">
        <span>Room {partyId?.slice(0, 6).toUpperCase()}</span>
        <span>
          {listeners} listening{isHost ? ' · you are the host' : ''}
        </span>
      </div>
    </section>
  );
}
