import { useEffect, useRef, useState } from 'react';
import { Loader2, Maximize2, Minimize2, Minus, Plus } from 'lucide-react';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { findActiveLine } from '@/lib/integrations/lrclib';
import { cn } from '@/lib/utils';

const OFFSET_KEY = 'juow:lyrics-offset:';
const readOffset = (slug) => {
  try {
    return Number(localStorage.getItem(OFFSET_KEY + slug)) || 0;
  } catch {
    return 0;
  }
};

/**
 * Synced lyrics that follow the room's playhead (the shared player store's clock, so it is the same
 * for an MP3 and for a YouTube video, on the host and on every guest).
 *
 *   variant="panel"  the Lyrics tab of the side panel: compact, with the timing offset and a button
 *                    that expands lyrics into the main view
 *   variant="stage"  that main view: large type, left aligned (like Spotify's lyrics screen)
 * Only the host can click a line to jump there (it moves the whole room).
 */
export default function LyricsView({ slug, lyrics, variant = 'panel', canSeek = false, focus = false, onToggleFocus, className }) {
  const time = usePlayerStore((s) => s.currentTime);
  const boxRef = useRef(null);
  const [offsets, setOffsets] = useState({});
  const offset = offsets[slug] ?? readOffset(slug);
  const stage = variant === 'stage';

  const lines = lyrics.data?.lines ?? [];
  const synced = lines.length > 0;
  const active = synced ? findActiveLine(lines, time - offset) : -1;

  useEffect(() => {
    const box = boxRef.current;
    const el = box?.querySelector('[data-active="true"]');
    if (!box || !el) return;
    box.scrollTo({ top: el.offsetTop - box.clientHeight * (stage ? 0.38 : 0.5) + el.clientHeight / 2, behavior: 'smooth' });
  }, [active, stage]);

  const shift = (delta) => {
    const next = Math.round((offset + delta) * 10) / 10;
    setOffsets((o) => ({ ...o, [slug]: next }));
    try {
      localStorage.setItem(OFFSET_KEY + slug, String(next));
    } catch {
      // not remembered
    }
  };
  const seek = (t) => canSeek && usePlayerStore.getState().requestSeek(Math.max(0, t + offset));

  const body = (
    <>
      {lyrics.status === 'loading' && (
        <p className="flex items-center gap-2 py-8 text-sm text-white/55">
          <Loader2 className="size-4 animate-spin" /> Looking for lyrics…
        </p>
      )}
      {lyrics.status === 'error' && <p className="py-8 text-sm text-white/55">The lyrics service is not reachable right now.</p>}
      {lyrics.status === 'none' && <p className="py-8 text-sm text-white/55">No lyrics found for this song.</p>}
      {lyrics.status === 'ok' && lyrics.data.instrumental && <p className="py-8 text-sm text-white/55">Instrumental - no lyrics.</p>}
      {lyrics.status === 'ok' && !lyrics.data.instrumental && synced && (
        <ul className={cn(stage ? 'space-y-5 py-[35%]' : 'space-y-2.5 py-[30%]')}>
          {lines.map((l, i) => (
            <li key={`${l.t}-${i}`} data-active={i === active}>
              <button
                type="button"
                onClick={() => seek(l.t)}
                disabled={!canSeek}
                style={stage && i !== active ? { filter: `blur(${Math.min(2.6, 0.7 + Math.abs(i - active) * 0.45)}px)` } : undefined}
                className={cn(
                  'block w-full origin-left text-left font-bold leading-tight transition-all duration-500 disabled:cursor-default',
                  stage ? 'text-[clamp(1.5rem,2.6vw,2.75rem)]' : 'text-lg',
                  // The current line stands out; everything else recedes (more so in the large view).
                  i === active
                    ? cn('text-white', stage && 'scale-[1.03]')
                    : stage
                      ? i < active
                        ? 'text-white/[0.14]'
                        : 'text-white/[0.24]'
                      : i < active
                        ? 'text-white/25'
                        : 'text-white/45',
                  canSeek && i !== active && (stage ? 'hover:!blur-0 hover:text-white/70' : 'hover:text-white/80'),
                )}
              >
                {l.text || '♪'}
              </button>
            </li>
          ))}
        </ul>
      )}
      {lyrics.status === 'ok' && !lyrics.data.instrumental && !synced && lyrics.data.plain && (
        <p className={cn('whitespace-pre-line py-4 leading-relaxed text-white/85', stage ? 'text-2xl font-semibold' : 'text-sm')}>{lyrics.data.plain}</p>
      )}
    </>
  );

  if (stage) {
    return (
      <div className={cn('relative flex min-h-0 flex-col', className)}>
        <div
          ref={boxRef}
          style={{ scrollbarWidth: 'none' }}
          className="min-h-0 flex-1 overflow-y-auto pr-4 [mask-image:linear-gradient(to_bottom,transparent,#000_14%,#000_80%,transparent)] [&::-webkit-scrollbar]:hidden"
        >
          {body}
        </div>
        <p className="pt-2 text-[0.68rem] text-white/35">{lyrics.status === 'ok' ? 'Lyrics from LRCLIB' : ''}</p>
      </div>
    );
  }

  return (
    <div className={cn('flex h-full min-h-0 flex-col p-4', className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        {synced ? (
          <span className="flex items-center gap-1 text-xs text-white/50" title="Shift the lyrics if they run early or late for you">
            <button type="button" onClick={() => shift(-0.5)} aria-label="Lyrics earlier" className="grid size-6 place-items-center rounded-[2px] border border-white/20 hover:border-juow-accent">
              <Minus className="size-3" />
            </button>
            <span className="w-12 text-center font-mono tabular-nums">{offset > 0 ? '+' : ''}{offset.toFixed(1)}s</span>
            <button type="button" onClick={() => shift(0.5)} aria-label="Lyrics later" className="grid size-6 place-items-center rounded-[2px] border border-white/20 hover:border-juow-accent">
              <Plus className="size-3" />
            </button>
          </span>
        ) : (
          <span />
        )}
        <button
          type="button"
          onClick={onToggleFocus}
          aria-pressed={focus}
          className={cn(
            'inline-flex h-8 items-center gap-1.5 rounded-[4px] border px-2.5 text-[0.68rem] font-semibold uppercase tracking-wider transition-colors',
            focus ? 'border-juow-accent bg-juow-accent/15 text-juow-accent' : 'border-white/25 text-white/75 hover:border-juow-accent hover:text-juow-accent',
          )}
        >
          {focus ? <Minimize2 className="size-3.5" /> : <Maximize2 className="size-3.5" />} {focus ? 'Back to player' : 'Lyrics view'}
        </button>
      </div>
      {focus && <p className="mb-2 text-xs text-white/45">The lyrics are showing in the main view.</p>}
      <div ref={boxRef} className="relative min-h-0 flex-1 overflow-y-auto rounded-[4px]">
        {body}
      </div>
      {lyrics.status === 'ok' && <p className="mt-2 text-[0.68rem] text-white/35">{synced ? 'Synced' : 'Plain'} lyrics from LRCLIB</p>}
    </div>
  );
}
