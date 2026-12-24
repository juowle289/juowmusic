import { useMemo, useState } from 'react';
import { ArrowDown, ArrowUp, ChevronDown, Heart, Link2, Loader2, Play, Plus, Search, Shuffle, Users, X } from 'lucide-react';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { usePartyHostStore } from '@/lib/partyHostStore';
import { useLikesStore } from '@/stores/useLikesStore';
import useResolvedTracks from '@/hooks/useResolvedTracks';
import { usePublicSongsStore } from '@/lib/publicSongsCache';
import { searchCatalog } from '@/lib/trackCatalog';
import { handleImageError } from '@/lib/imageFallback';
import { cleanTrackTitle, fetchYouTubeVideo, parseYouTubeInput } from '@/lib/integrations/youtube';
import { useImportsStore } from '@/lib/integrations/importsStore';
import { youtubeTrackFrom } from '@/lib/partySong';
import { cn } from '@/lib/utils';

function Cover({ src, size = 'size-10' }) {
  return <img src={src} alt="" loading="lazy" className={cn(size, 'shrink-0 rounded-[2px] object-cover')} onError={handleImageError} />;
}

function AutoplaySwitch({ isHost, mode, collectionCount }) {
  const setAutoplay = usePartyHostStore((s) => s.setAutoplay);
  const options = [
    { id: 'room', label: 'Gu phòng', icon: Users, hint: 'Songs matching the shared taste of signed-in listeners; random until someone has a taste' },
    { id: 'random', label: 'Random', icon: Shuffle, hint: 'Songs picked at random from the catalogue' },
    { id: 'collection', label: `My collection${collectionCount ? ` · ${collectionCount}` : ''}`, icon: Heart, hint: 'Loops through the songs you liked, in order', disabled: collectionCount === 0 },
  ];
  if (!isHost) {
    return (
      <p className="text-xs text-white/50">
        After the queue: <span className="font-semibold text-white/80">{mode === 'collection' ? "the host's collection, on repeat" : mode === 'room' ? "songs for the room's shared taste" : 'random songs'}</span>
      </p>
    );
  }
  return (
    <div>
      <p className="mb-2 text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-white/45">When the queue is empty, play</p>
      <div className="grid grid-cols-3 gap-px bg-white/15" role="radiogroup" aria-label="Autoplay mode">
        {options.map((o) => (
          <button
            key={o.id}
            type="button"
            role="radio"
            aria-checked={mode === o.id}
            disabled={o.disabled}
            title={o.disabled ? 'Like some songs to build your collection first' : o.hint}
            onClick={() => setAutoplay(o.id)}
            className={cn(
              'flex items-center justify-center gap-2 px-3 py-2.5 text-xs font-semibold transition-colors disabled:cursor-not-allowed disabled:opacity-35',
              mode === o.id ? 'bg-juow-accent text-black' : 'bg-black/60 text-white/75 hover:bg-white/10',
            )}
          >
            <o.icon className="size-3.5" /> {o.label}
          </button>
        ))}
      </div>
      {mode === 'room' && <p className="mt-2 text-[0.7rem] text-white/45">Uses only artist / genre preferences that signed-in listeners share with this room, never their history.</p>}
      {mode === 'collection' && <p className="mt-2 text-[0.7rem] text-white/45">Queued songs and anything you play yourself go first; the collection resumes after them.</p>}
    </div>
  );
}


/**
 * Host only: line up a YouTube video - by pasting a link, or from "My imports". Everyone in
 * the room then watches the same video in the stage (YouTube's own player, in sync).
 */
function YouTubeAdd() {
  const imports = useImportsStore((s) => s.items).filter((i) => i.videoId && i.matchStatus !== 'blocked');
  const queue = usePartyHostStore((s) => s.queue);
  const [open, setOpen] = useState(false);
  const [link, setLink] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const host = usePartyHostStore.getState;
  const inQueue = (slug) => queue.some((t) => t.slug === slug);

  const addLink = async (e) => {
    e.preventDefault();
    setError('');
    const parsed = parseYouTubeInput(link);
    if (!parsed) return setError('That does not look like a YouTube video link.');
    setBusy(true);
    try {
      const v = await fetchYouTubeVideo(parsed.videoId);
      if (!v.playable) return setError(v.regionBlocked ? 'This video is blocked in your region.' : 'The owner does not allow this video to be played on other sites.');
      const c = cleanTrackTitle(v.title, v.channelTitle);
      const ok = host().add(youtubeTrackFrom({ videoId: v.videoId, title: c.title || v.title, artist: c.artist || v.channelTitle, coverUrl: v.thumbnail, durationSec: v.durationSec, start: parsed.start }));
      if (!ok) return setError('Already in the queue (or the queue is full).');
      setLink('');
    } catch (err) {
      setError(err.message || 'Could not look that video up.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="mb-4 rounded-[4px] border border-white/15">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center justify-between px-3 py-2.5 text-xs font-semibold uppercase tracking-[0.16em] text-white/70 hover:text-white">
        <span className="inline-flex items-center gap-2">
          <Link2 className="size-3.5" /> Add a YouTube video
        </span>
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>
      {open && (
        <div className="space-y-3 border-t border-white/10 p-3">
          <form onSubmit={addLink} className="flex gap-2">
            <input value={link} onChange={(e) => setLink(e.target.value)} placeholder="Paste a YouTube link" aria-label="YouTube link" className="h-9 min-w-0 flex-1 rounded-[4px] border border-white/20 bg-black/40 px-3 text-sm text-white placeholder:text-white/35 focus:border-juow-accent focus:outline-none" />
            <button type="submit" disabled={busy || !link.trim()} className="inline-flex h-9 items-center gap-1.5 rounded-[4px] bg-juow-accent px-3 text-xs font-semibold uppercase tracking-wider text-black disabled:opacity-40">
              {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Plus className="size-3.5" />} Add
            </button>
          </form>
          {error && <p className="text-xs text-red-400">{error}</p>}

          {imports.length > 0 && (
            <div>
              <p className="mb-1 text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-white/40">From My imports</p>
              <ul className="max-h-44 divide-y divide-white/10 overflow-y-auto rounded-[4px] border border-white/10">
                {imports.map((i) => {
                  const t = youtubeTrackFrom({ videoId: i.videoId, title: i.title, artist: i.artist, coverUrl: i.coverUrl, durationSec: i.durationSec, start: i.start });
                  return (
                    <li key={i.id} className="flex items-center gap-2 px-2 py-1.5">
                      <Cover src={i.coverUrl} size="size-8" />
                      <p className="min-w-0 flex-1 truncate text-xs">
                        {i.title} <span className="text-white/45">· {i.artist}</span>
                      </p>
                      <button type="button" onClick={() => host().playNext(t)} className="px-1.5 text-[0.68rem] font-semibold uppercase text-white/65 hover:text-juow-accent">
                        Next
                      </button>
                      <button type="button" onClick={() => host().add(t)} disabled={inQueue(t.slug)} className="rounded-[2px] bg-juow-accent px-2 py-1 text-[0.68rem] font-semibold uppercase text-black disabled:bg-white/15 disabled:text-white/40">
                        {inQueue(t.slug) ? 'Added' : 'Add'}
                      </button>
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/**
 * "Up next". Everyone sees the queue and the autoplay mode; only the host edits
 * it (search -> add / play next, reorder, remove, play now) and picks the
 * autoplay mode.
 */
export default function QueuePanel({ role, queue: roomQueue, autoplay: roomAutoplay }) {
  const isHost = role === 'host';
  const hostQueue = usePartyHostStore((s) => s.queue);
  const hostAutoplay = usePartyHostStore((s) => s.autoplay);
  const queue = isHost ? hostQueue : roomQueue ?? [];
  const autoplay = isHost ? hostAutoplay : roomAutoplay ?? 'random';

  const likedSlugs = useLikesStore((s) => s.likedSlugs);
  const resolved = useResolvedTracks(likedSlugs);
  const collectionCount = likedSlugs.filter((s) => resolved[s]?.audioSrc).length;
  const indexed = usePublicSongsStore((s) => s.songs);

  const [q, setQ] = useState('');
  const [focused, setFocused] = useState(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  const results = useMemo(() => (isHost && (focused || q) ? searchCatalog(q, 6) : []), [q, focused, isHost, indexed]);
  const inQueue = (slug) => queue.some((t) => t.slug === slug);
  const host = usePartyHostStore.getState;

  return (
    <section className="p-4">
      <p className="mb-3 flex items-center justify-between text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-white/50">
        Up next <span className="font-mono text-xs normal-case tracking-normal tabular-nums text-white/45">{queue.length} queued</span>
      </p>

      {isHost && (
        <div className="relative mb-4">
          <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-white/40" />
          <input
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onFocus={() => setFocused(true)}
            onBlur={() => setTimeout(() => setFocused(false), 150)}
            placeholder="Find a song to queue…"
            className="h-10 w-full rounded-[4px] border border-white/20 bg-black/40 pl-9 pr-3 text-sm text-white placeholder:text-white/35 focus:border-juow-accent focus:outline-none"
          />
          {results.length > 0 && (
            <ul className="absolute inset-x-0 top-[calc(100%+4px)] z-20 max-h-72 overflow-y-auto border border-white/20 bg-[#0c0c0d] shadow-2xl">
              {results.map((t) => (
                <li key={t.slug} className="flex items-center gap-3 border-b border-white/10 px-3 py-2 last:border-b-0">
                  <Cover src={t.coverSrc} size="size-9" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium">{t.songTitle}</p>
                    <p className="truncate text-xs text-white/50">{t.artistName}</p>
                  </div>
                  <button type="button" onMouseDown={(e) => e.preventDefault()} onClick={() => host().playNext(t)} className="px-2 py-1 text-[0.7rem] font-semibold uppercase tracking-wider text-white/70 hover:text-juow-accent">
                    Next
                  </button>
                  <button
                    type="button"
                    onMouseDown={(e) => e.preventDefault()}
                    onClick={() => host().add(t)}
                    disabled={inQueue(t.slug)}
                    className="inline-flex items-center gap-1 bg-juow-accent px-2.5 py-1.5 text-[0.7rem] font-semibold uppercase tracking-wider text-black disabled:bg-white/15 disabled:text-white/40"
                  >
                    <Plus className="size-3" /> {inQueue(t.slug) ? 'Added' : 'Add'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {isHost && <YouTubeAdd />}

      {queue.length === 0 ? (
        <p className="border border-dashed border-white/20 px-4 py-5 text-sm text-white/50">
          {isHost ? 'Nothing queued. Search above to line up songs — until then the room keeps playing on its own.' : 'The host has not queued anything yet.'}
        </p>
      ) : (
        <ol className="divide-y divide-white/10 border border-white/15">
          {queue.map((t, i) => (
            <li key={t.slug} className="flex items-center gap-3 bg-black/30 px-3 py-2">
              <span className="w-5 text-center font-mono text-xs tabular-nums text-white/40">{i + 1}</span>
              <Cover src={t.coverSrc} size="size-9" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-medium">{t.songTitle}</p>
                <p className="truncate text-xs text-white/50">{t.artistName}</p>
              </div>
              {isHost && (
                <div className="flex items-center">
                  <button type="button" onClick={() => usePlayerStore.getState().playSong(t, true)} className="p-1.5 text-white/55 hover:text-juow-accent" aria-label={`Play ${t.songTitle} now`} title="Play now">
                    <Play className="size-4" />
                  </button>
                  <button type="button" onClick={() => host().move(i, -1)} disabled={i === 0} className="p-1.5 text-white/55 hover:text-white disabled:opacity-25" aria-label="Move up">
                    <ArrowUp className="size-4" />
                  </button>
                  <button type="button" onClick={() => host().move(i, 1)} disabled={i === queue.length - 1} className="p-1.5 text-white/55 hover:text-white disabled:opacity-25" aria-label="Move down">
                    <ArrowDown className="size-4" />
                  </button>
                  <button type="button" onClick={() => host().removeAt(i)} className="p-1.5 text-white/55 hover:text-red-400" aria-label="Remove from queue">
                    <X className="size-4" />
                  </button>
                </div>
              )}
            </li>
          ))}
        </ol>
      )}
      {isHost && queue.length > 1 && (
        <button type="button" onClick={() => host().clear()} className="mt-2 text-[0.7rem] uppercase tracking-wider text-white/40 underline underline-offset-4 hover:text-white">
          Clear queue
        </button>
      )}

      <div className="mt-5 border-t border-white/10 pt-4">
        <AutoplaySwitch isHost={isHost} mode={autoplay} collectionCount={collectionCount} />
      </div>
    </section>
  );
}
