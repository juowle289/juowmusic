import { useEffect, useRef } from 'react';
import { Loader2 } from 'lucide-react';
import useSongLyrics from '@/hooks/useSongLyrics';
import { findActiveLine } from '@/lib/integrations/lrclib';
import { cn } from '@/lib/utils';

/**
 * Lyrics shown above the title in the full-screen player. Synced lyrics follow the song and keep
 * the current line centred; plain lyrics are just a scrollable list. Mounted only while the
 * lyrics are visible, so nothing is fetched until someone asks for them.
 *
 * @param {object} song - the song in the player
 * @param {number} time - current playback time in seconds
 * @param {number} duration - length in seconds (helps the lookup find the right version)
 * @param {(t: number) => void} [onSeek] - tap a line to jump there (omit when there is no audio)
 */
export default function FullscreenLyrics({ song, time, duration, onSeek, className }) {
  const lyrics = useSongLyrics(song, duration);
  const boxRef = useRef(null);
  const synced = lyrics.status === 'ok' && lyrics.synced && lyrics.lines.length > 0;
  const active = synced ? findActiveLine(lyrics.lines, time) : -1;

  // Keep the current line in the middle of the box (the box scrolls itself, never the page).
  useEffect(() => {
    const box = boxRef.current;
    const el = box?.querySelector('[data-active="true"]');
    if (!box || !el) return;
    box.scrollTo({ top: el.offsetTop - box.clientHeight / 2 + el.clientHeight / 2, behavior: 'smooth' });
  }, [active, lyrics.status]);

  const notice =
    lyrics.status === 'loading' ? (
      <span className="flex items-center gap-2">
        <Loader2 className="size-4 animate-spin" /> Looking for lyrics…
      </span>
    ) : lyrics.status === 'error' ? (
      'The lyrics service is not reachable right now.'
    ) : lyrics.status === 'none' ? (
      'No lyrics found for this song yet.'
    ) : lyrics.instrumental ? (
      'Instrumental: no lyrics.'
    ) : null;

  return (
    <div className={cn('w-full max-w-md', className)}>
      <div className="relative h-[clamp(7rem,24dvh,13rem)]">
        {notice ? (
          <p className="grid size-full place-items-center px-4 text-center text-sm text-white/60">{notice}</p>
        ) : (
          <div
            ref={boxRef}
            style={{ scrollbarWidth: 'none' }}
            className="relative size-full overflow-y-auto overscroll-contain [mask-image:linear-gradient(to_bottom,transparent,#000_22%,#000_78%,transparent)] [&::-webkit-scrollbar]:hidden"
          >
            <ul className={cn('space-y-3 px-2 text-center', synced ? 'py-[calc(clamp(7rem,24dvh,13rem)/2)]' : 'py-10')}>
              {lyrics.lines.map((line, i) => {
                const isActive = i === active;
                return (
                  <li key={`${line.t ?? 'p'}-${i}`} data-active={isActive}>
                    <button
                      type="button"
                      onClick={() => synced && onSeek?.(line.t)}
                      disabled={!synced || !onSeek}
                      className={cn(
                        'block w-full text-balance font-bold leading-snug transition-all duration-500 disabled:cursor-default',
                        synced ? 'text-lg sm:text-xl' : 'text-base font-semibold',
                        !synced && 'text-white/80',
                        synced && (isActive ? 'scale-105 text-white' : i < active ? 'text-white/25' : 'text-white/40'),
                        synced && onSeek && !isActive && 'hover:text-white/75',
                      )}
                    >
                      {line.text || '♪'}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        )}
      </div>
      {!notice && (
        <p className="mt-1 text-center text-[0.65rem] text-white/35">
          {lyrics.source === 'LRCLIB' ? 'Lyrics from LRCLIB' : ''}
          {lyrics.status === 'ok' && !lyrics.synced ? `${lyrics.source === 'LRCLIB' ? ' · ' : ''}Not synced to the song` : ''}
        </p>
      )}
    </div>
  );
}
