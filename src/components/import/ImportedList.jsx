import { useState } from 'react';
import { AlertTriangle, ExternalLink, Loader2, Play, Search, Sparkles, Trash2 } from 'lucide-react';
import { searchYouTubeForTrack } from '@/lib/integrations/youtube';
import { useImportsStore } from '@/lib/integrations/importsStore';
import { handleImageError } from '@/lib/imageFallback';
import Pager from '@/components/import/Pager';
import { cn } from '@/lib/utils';

const fmt = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–');
const PAGE_SIZE = 10;
const AUTO_THRESHOLD = 70; // a candidate this good is accepted without asking

const STATUS = {
  ready: ['Ready', 'text-emerald-500'],
  pending: ['Needs a YouTube match', 'text-amber-500'],
  blocked: ['Cannot be played here', 'text-red-500'],
};

function Candidate({ c, onUse }) {
  return (
    <li className="flex items-center gap-3 py-2">
      <img src={c.thumbnail} alt="" onError={handleImageError} className="aspect-video w-20 shrink-0 rounded-[2px] object-cover" />
      <div className="min-w-0 flex-1">
        <p className="line-clamp-1 text-xs text-juow-soft">{c.title}</p>
        <p className="truncate text-[0.7rem] text-juow-soft/50">
          {c.channelTitle} · {fmt(c.durationSec)}
        </p>
      </div>
      <span className="font-mono text-[0.65rem] text-juow-soft/35" title="Match score">{c.score}</span>
      <button type="button" onClick={() => onUse(c)} className="h-7 shrink-0 rounded-[4px] bg-juow-accent px-2.5 text-[0.68rem] font-semibold uppercase tracking-wider text-black">
        Use
      </button>
    </li>
  );
}

/**
 * "My imports". YouTube links are ready as they are; Spotify rows are metadata
 * only and get a YouTube match on demand (search.list costs 100 quota units, so
 * it is never done in bulk behind the user's back).
 */
export default function ImportedList({ onPlay }) {
  const items = useImportsStore((s) => s.items);
  const update = useImportsStore((s) => s.update);
  const remove = useImportsStore((s) => s.remove);
  const cloud = useImportsStore((s) => s.cloud);
  const [busy, setBusy] = useState(null);
  const [options, setOptions] = useState({}); // id -> candidates awaiting a choice
  const [errors, setErrors] = useState({});
  const [bulk, setBulk] = useState(false);
  const [page, setPage] = useState(0);
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all'); // all | ready | pending | blocked

  const apply = (item, c) => {
    update(item.id, { videoId: c.videoId, channelTitle: c.channelTitle, matchStatus: 'ready', durationSec: item.durationSec || c.durationSec });
    setOptions((o) => ({ ...o, [item.id]: undefined }));
  };

  /** Returns true when a candidate was applied automatically. */
  const match = async (item, { auto = false } = {}) => {
    setBusy(item.id);
    setErrors((e) => ({ ...e, [item.id]: '' }));
    try {
      const results = await searchYouTubeForTrack({ title: item.title, artists: item.artists, artist: item.artist, durationSec: item.durationSec });
      if (results.length === 0) {
        setErrors((e) => ({ ...e, [item.id]: 'No playable upload found. Paste a link instead.' }));
        return false;
      }
      if (auto && results[0].score >= AUTO_THRESHOLD) {
        apply(item, results[0]);
        return true;
      }
      setOptions((o) => ({ ...o, [item.id]: results }));
      return false;
    } catch (error) {
      setErrors((e) => ({ ...e, [item.id]: error.message }));
      if (error.code === 'quota_exceeded' || error.code === 'rate_limited') throw error;
      return false;
    } finally {
      setBusy(null);
    }
  };

  const matchNext = async () => {
    setBulk(true);
    try {
      const todo = items.filter((i) => i.matchStatus === 'pending' && !i.videoId).slice(0, 5);
      for (const item of todo) await match(item, { auto: true }); // eslint-disable-line no-await-in-loop
    } catch {
      /* quota / rate limit: the message is already on the row */
    } finally {
      setBulk(false);
    }
  };

  const pending = items.filter((i) => i.matchStatus === 'pending' && !i.videoId).length;

  // A long import is shown ten songs at a time, with a filter on top.
  const needle = query.trim().toLowerCase();
  const filtered = items.filter(
    (i) => (filter === 'all' || i.matchStatus === filter) && (!needle || `${i.title} ${i.artist} ${i.album ?? ''}`.toLowerCase().includes(needle)),
  );
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const pageItems = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const FILTERS = [
    ['all', 'All', items.length],
    ['ready', 'Ready', items.filter((i) => i.matchStatus === 'ready').length],
    ['pending', 'Needs match', pending],
    ['blocked', 'Blocked', items.filter((i) => i.matchStatus === 'blocked').length],
  ];

  return (
    <section>
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h2 className="font-[family-name:var(--font-anton)] text-3xl uppercase tracking-wide text-juow-soft">My imports</h2>
          <p className="mt-1 text-xs text-juow-soft/45">
            {items.length} song{items.length === 1 ? '' : 's'} · saved on this device
            {cloud === 'ok' && ' and to your account'}
            {cloud === 'unavailable' && ' (account sync is off: publish the Firestore rule, see docs/THIRD_PARTY_APIS.md)'}
          </p>
        </div>
        {pending > 0 && (
          <button type="button" onClick={matchNext} disabled={bulk} className="inline-flex h-9 items-center gap-2 rounded-[4px] border border-juow-accent px-3 text-xs font-semibold uppercase tracking-wider text-juow-accent hover:bg-juow-accent hover:text-black disabled:opacity-50">
            {bulk ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Match next 5 of {pending}
          </button>
        )}
      </div>

      {items.length > 0 && (
        <div className="mt-4 flex flex-wrap items-center gap-3">
          <div className="relative min-w-48 flex-1">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-juow-soft/40" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Filter by title, artist or album"
              aria-label="Filter imports"
              className="h-9 w-full rounded-[4px] border border-page-fg/20 bg-transparent pl-9 pr-3 text-sm text-juow-soft outline-none placeholder:text-juow-soft/35 focus:border-juow-accent"
            />
          </div>
          <div className="flex flex-wrap gap-1.5" role="group" aria-label="Status filter">
            {FILTERS.map(([id, label, count]) => (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setFilter(id);
                  setPage(0);
                }}
                aria-pressed={filter === id}
                className={cn(
                  'h-8 rounded-full border px-3 text-xs transition-colors',
                  filter === id ? 'border-juow-accent bg-juow-accent/10 text-juow-accent' : 'border-page-fg/20 text-juow-soft/70 hover:border-juow-accent hover:text-juow-accent',
                )}
              >
                {label} <span className="ml-1 font-mono opacity-60">{count}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {items.length === 0 ? (
        <p className="mt-4 rounded-[4px] border border-dashed border-page-fg/25 px-4 py-8 text-center text-sm text-juow-soft/50">Nothing imported yet. Paste a YouTube link above to start.</p>
      ) : filtered.length === 0 ? (
        <p className="mt-4 rounded-[4px] border border-dashed border-page-fg/25 px-4 py-8 text-center text-sm text-juow-soft/50">No imported song matches that filter.</p>
      ) : (
        <ul className="mt-4 divide-y divide-page-fg/10 rounded-[4px] border border-page-fg/15">
          {pageItems.map((item) => {
            const [label, tone] = STATUS[item.matchStatus] ?? STATUS.ready;
            const choices = options[item.id];
            return (
              <li key={item.id} className="px-3 py-3">
                <div className="flex items-center gap-3">
                  <img src={item.coverUrl} alt="" onError={handleImageError} className="size-12 shrink-0 rounded-[2px] bg-page-fg/10 object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm font-medium text-juow-soft">{item.title}</p>
                    <p className="truncate text-xs text-juow-soft/50">
                      {item.artist}
                      {item.album ? ` · ${item.album}` : ''} · {fmt(item.durationSec)}
                    </p>
                    <p className={cn('mt-0.5 flex items-center gap-1.5 text-[0.68rem]', tone)}>
                      {label}
                      {item.source === 'spotify' && item.spotifyUrl && (
                        <a href={item.spotifyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-0.5 text-juow-soft/40 hover:text-juow-accent">
                          · Spotify <ExternalLink className="size-3" />
                        </a>
                      )}
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-1">
                    {item.videoId && item.matchStatus !== 'blocked' ? (
                      <button type="button" onClick={() => onPlay(item)} aria-label={`Play ${item.title}`} className="grid size-9 place-items-center rounded-full bg-juow-accent text-black hover:scale-105">
                        <Play className="ml-0.5 size-4 fill-current" />
                      </button>
                    ) : (
                      <button type="button" onClick={() => match(item).catch(() => {})} disabled={busy === item.id} className="inline-flex h-8 items-center gap-1.5 rounded-[4px] border border-page-fg/25 px-2.5 text-[0.68rem] font-semibold uppercase tracking-wider text-juow-soft hover:border-juow-accent disabled:opacity-50">
                        {busy === item.id ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />} Find on YouTube
                      </button>
                    )}
                    <button type="button" onClick={() => remove(item.id)} aria-label={`Remove ${item.title}`} className="grid size-8 place-items-center rounded-[4px] text-juow-soft/40 hover:text-red-500">
                      <Trash2 className="size-4" />
                    </button>
                  </div>
                </div>
                {errors[item.id] && (
                  <p className="mt-2 flex items-start gap-1.5 text-xs text-red-500">
                    <AlertTriangle className="mt-0.5 size-3.5 shrink-0" /> {errors[item.id]}
                  </p>
                )}
                {choices && (
                  <div className="mt-2 rounded-[4px] border border-page-fg/15 px-3">
                    <p className="pt-2 text-[0.68rem] font-semibold uppercase tracking-wider text-juow-soft/45">Pick the right upload</p>
                    <ul className="divide-y divide-page-fg/10">
                      {choices.map((c) => (
                        <Candidate key={c.videoId} c={c} onUse={(x) => apply(item, x)} />
                      ))}
                    </ul>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <Pager page={current} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />
    </section>
  );
}
