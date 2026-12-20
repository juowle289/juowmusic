import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { AlertTriangle, ExternalLink, Loader2, Play, Search, Sparkles, Trash2, X } from 'lucide-react';
import DataTable from '@/components/admin/DataTable';
import Toolbar, { FilterSelect } from '@/components/admin/Toolbar';
import Pagination from '@/components/admin/Pagination';
import AddToCollection from '@/components/collections/AddToCollection';
import { searchYouTubeForTrack } from '@/lib/integrations/youtube';
import { useImportsStore } from '@/lib/integrations/importsStore';
import { youtubeTrackFrom } from '@/lib/partySong';
import { handleImageError } from '@/lib/imageFallback';
import { cn } from '@/lib/utils';

const fmt = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–');
const AUTO_THRESHOLD = 70; // a candidate this good is accepted without asking

const STATUS = {
  ready: ['Ready', 'text-emerald-500'],
  pending: ['Needs match', 'text-amber-500'],
  blocked: ['Blocked', 'text-red-500'],
};
const STATUS_ORDER = { ready: 0, pending: 1, blocked: 2 };

const STATUS_OPTIONS = [
  ['all', 'All'],
  ['ready', 'Ready'],
  ['pending', 'Needs match'],
  ['blocked', 'Blocked'],
];
const SOURCE_OPTIONS = [
  ['all', 'All'],
  ['youtube', 'YouTube'],
  ['spotify', 'Spotify'],
];

const SORTERS = {
  title: (a, b) => a.title.localeCompare(b.title),
  artist: (a, b) => a.artist.localeCompare(b.artist),
  album: (a, b) => (a.album || '').localeCompare(b.album || ''),
  durationSec: (a, b) => (a.durationSec || 0) - (b.durationSec || 0),
  source: (a, b) => a.source.localeCompare(b.source),
  matchStatus: (a, b) => (STATUS_ORDER[a.matchStatus] ?? 0) - (STATUS_ORDER[b.matchStatus] ?? 0),
  addedAt: (a, b) => (a.addedAt || 0) - (b.addedAt || 0),
};

/** Pick the right upload for one song (shown after "Find on YouTube" when nothing was clear-cut). */
function MatchDialog({ item, results, onUse, onClose }) {
  return createPortal(
    <AnimatePresence>
      <motion.div key="o" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} className="fixed inset-0 z-[300] grid place-items-center bg-black/60 p-4 backdrop-blur-sm" onPointerDown={(e) => e.target === e.currentTarget && onClose()}>
        <motion.div initial={{ opacity: 0, y: 24, scale: 0.97 }} animate={{ opacity: 1, y: 0, scale: 1 }} exit={{ opacity: 0, y: 12 }} transition={{ type: 'spring', stiffness: 380, damping: 32 }} role="dialog" aria-modal="true" aria-label="Pick the right upload" className="max-h-[calc(100dvh-2rem)] w-full max-w-lg overflow-y-auto rounded-[4px] border border-border bg-background p-5 text-foreground shadow-2xl">
          <div className="mb-3 flex items-start justify-between gap-3">
            <div className="min-w-0">
              <p className="text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">Pick the right upload for</p>
              <h2 className="truncate font-[family-name:var(--font-anton)] text-xl uppercase tracking-wide">{item.title}</h2>
              <p className="truncate text-xs text-muted-foreground">{item.artist}</p>
            </div>
            <button type="button" onClick={onClose} aria-label="Close" className="grid size-10 shrink-0 place-items-center rounded-[2px] text-muted-foreground hover:text-foreground">
              <X className="size-5" />
            </button>
          </div>
          <ul className="divide-y divide-border rounded-[4px] border border-border">
            {results.map((c, i) => (
              <motion.li key={c.videoId} initial={{ opacity: 0, x: 12 }} animate={{ opacity: 1, x: 0 }} transition={{ delay: i * 0.05 }} className="flex items-center gap-3 px-3 py-2.5">
                <img src={c.thumbnail} alt="" onError={handleImageError} className="aspect-video w-24 shrink-0 rounded-[2px] object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="line-clamp-2 text-xs">{c.title}</p>
                  <p className="truncate text-[0.7rem] text-muted-foreground">
                    {c.channelTitle} · {fmt(c.durationSec)}
                  </p>
                </div>
                <span className="font-mono text-[0.65rem] text-muted-foreground" title="Match score">{c.score}</span>
                <button type="button" onClick={() => onUse(c)} className="h-8 shrink-0 rounded-[3px] bg-juow-accent px-3 text-[0.68rem] font-semibold uppercase tracking-wider text-black hover:bg-juow-accent/85">
                  Use
                </button>
              </motion.li>
            ))}
          </ul>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}

/**
 * "My imports" as a table, like the admin's Songs / Artists: search, status + source filters, sortable
 * columns, multi-select with a floating action bar, and pagination. YouTube links are ready as they are;
 * Spotify rows are metadata only and get a YouTube match on demand (search.list costs 100 quota units,
 * so it is never done in bulk behind the user's back).
 */
export default function ImportedList({ onPlay }) {
  const items = useImportsStore((s) => s.items);
  const update = useImportsStore((s) => s.update);
  const remove = useImportsStore((s) => s.remove);
  const cloud = useImportsStore((s) => s.cloud);

  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [source, setSource] = useState('all');
  const [sort, setSort] = useState({ key: 'addedAt', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [selected, setSelected] = useState([]);
  const [busy, setBusy] = useState(null);
  const [bulk, setBulk] = useState(false);
  const [errors, setErrors] = useState({});
  const [match, setMatch] = useState(null); // { item, results }
  const [confirmRemove, setConfirmRemove] = useState(false);
  const confirmTimer = useRef(null);

  useEffect(() => () => clearTimeout(confirmTimer.current), []);

  // ---- derived list --------------------------------------------------------------------------
  const needle = query.trim().toLowerCase();
  const filtered = useMemo(() => {
    const list = items.filter(
      (i) =>
        (status === 'all' || i.matchStatus === status) &&
        (source === 'all' || i.source === source) &&
        (!needle || `${i.title} ${i.artist} ${i.album ?? ''}`.toLowerCase().includes(needle)),
    );
    const cmp = SORTERS[sort.key] ?? SORTERS.addedAt;
    return [...list].sort((a, b) => (sort.dir === 'asc' ? cmp(a, b) : cmp(b, a)));
  }, [items, status, source, needle, sort]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pageCount);
  const rows = filtered.slice((current - 1) * pageSize, current * pageSize);
  const pending = items.filter((i) => i.matchStatus === 'pending' && !i.videoId);

  const allOnPage = rows.length > 0 && rows.every((r) => selected.includes(r.id));
  const someOnPage = rows.some((r) => selected.includes(r.id)) && !allOnPage;
  const selectedItems = items.filter((i) => selected.includes(i.id));
  const selectedPlayable = selectedItems.filter((i) => i.videoId && i.matchStatus !== 'blocked');

  const toggleSort = (key) => {
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'addedAt' || key === 'durationSec' ? 'desc' : 'asc' }));
    setPage(1);
  };
  const toggleRow = (id) => setSelected((s) => (s.includes(id) ? s.filter((x) => x !== id) : [...s, id]));
  const toggleAll = () => setSelected((s) => (allOnPage ? s.filter((id) => !rows.some((r) => r.id === id)) : [...new Set([...s, ...rows.map((r) => r.id)])]));
  const resetFilters = () => {
    setQuery('');
    setStatus('all');
    setSource('all');
    setPage(1);
  };

  // ---- matching to YouTube -------------------------------------------------------------------
  const apply = (item, c) => {
    update(item.id, { videoId: c.videoId, channelTitle: c.channelTitle, matchStatus: 'ready', durationSec: item.durationSec || c.durationSec });
    setMatch(null);
  };

  /** Returns true when a candidate was accepted automatically. */
  const findOnYouTube = async (item, { auto = false } = {}) => {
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
      if (!auto) setMatch({ item, results });
      else setErrors((e) => ({ ...e, [item.id]: 'Not sure which upload - use Find on YouTube to choose.' }));
      return false;
    } catch (error) {
      setErrors((e) => ({ ...e, [item.id]: error.message }));
      if (error.code === 'quota_exceeded' || error.code === 'rate_limited') throw error;
      return false;
    } finally {
      setBusy(null);
    }
  };

  const matchMany = async (list) => {
    setBulk(true);
    try {
      for (const item of list) await findOnYouTube(item, { auto: true }); // eslint-disable-line no-await-in-loop
    } catch {
      /* quota / rate limit: the message is already on the row */
    } finally {
      setBulk(false);
    }
  };

  const removeSelected = () => {
    if (!confirmRemove) {
      setConfirmRemove(true);
      clearTimeout(confirmTimer.current);
      confirmTimer.current = setTimeout(() => setConfirmRemove(false), 3000);
      return;
    }
    selected.forEach((id) => remove(id));
    setSelected([]);
    setConfirmRemove(false);
  };

  // ---- columns -------------------------------------------------------------------------------
  const columns = [
    {
      id: 'title',
      label: 'Song',
      sortable: true,
      cell: (r) => (
        <div className="flex items-center gap-3">
          <img src={r.coverUrl} alt="" onError={handleImageError} className="size-10 shrink-0 rounded-[2px] bg-muted object-cover" />
          <div className="min-w-0">
            <p className="max-w-64 truncate text-sm font-medium text-foreground">{r.title}</p>
            {errors[r.id] && (
              <p className="mt-0.5 flex max-w-64 items-start gap-1 text-[0.68rem] text-red-500">
                <AlertTriangle className="mt-0.5 size-3 shrink-0" /> {errors[r.id]}
              </p>
            )}
          </div>
        </div>
      ),
    },
    { id: 'artist', label: 'Artist', sortable: true, cell: (r) => <span className="block max-w-44 truncate text-sm text-muted-foreground">{r.artist}</span> },
    { id: 'album', label: 'Album', sortable: true, className: 'hidden lg:table-cell', cell: (r) => <span className="block max-w-40 truncate text-sm text-muted-foreground">{r.album || '–'}</span> },
    { id: 'durationSec', label: 'Length', sortable: true, align: 'right', cell: (r) => <span className="font-mono text-xs tabular-nums text-muted-foreground">{fmt(r.durationSec)}</span> },
    {
      id: 'source',
      label: 'Source',
      sortable: true,
      className: 'hidden md:table-cell',
      cell: (r) =>
        r.source === 'spotify' && r.spotifyUrl ? (
          <a href={r.spotifyUrl} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-juow-accent">
            Spotify <ExternalLink className="size-3" />
          </a>
        ) : (
          <span className="text-xs text-muted-foreground">{r.source === 'spotify' ? 'Spotify' : 'YouTube'}</span>
        ),
    },
    {
      id: 'matchStatus',
      label: 'Status',
      sortable: true,
      cell: (r) => {
        const [label, tone] = STATUS[r.matchStatus] ?? STATUS.ready;
        return <span className={cn('whitespace-nowrap text-xs font-medium', tone)}>{label}</span>;
      },
    },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (r) => {
        const canPlay = r.videoId && r.matchStatus !== 'blocked';
        return (
          <div className="flex items-center justify-end gap-1">
            {canPlay ? (
              <button type="button" onClick={() => onPlay(r)} aria-label={`Play ${r.title}`} className="grid size-8 place-items-center rounded-full bg-juow-accent text-black transition-colors hover:bg-juow-accent/80">
                <Play className="ml-0.5 size-3.5 fill-current" />
              </button>
            ) : (
              <button type="button" onClick={() => findOnYouTube(r).catch(() => {})} disabled={busy === r.id} className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-border px-2.5 text-[0.68rem] font-semibold uppercase tracking-wider text-foreground hover:border-juow-accent disabled:opacity-50">
                {busy === r.id ? <Loader2 className="size-3.5 animate-spin" /> : <Search className="size-3.5" />} Find on YouTube
              </button>
            )}
            {canPlay && <AddToCollection songs={[youtubeTrackFrom({ videoId: r.videoId, title: r.title, artist: r.artist, coverUrl: r.coverUrl, durationSec: r.durationSec, start: r.start })]} />}
            <button type="button" onClick={() => remove(r.id)} aria-label={`Remove ${r.title}`} className="grid size-8 place-items-center rounded-[4px] text-muted-foreground transition-colors hover:text-red-500">
              <Trash2 className="size-4" />
            </button>
          </div>
        );
      },
    },
  ];

  const canClear = Boolean(query) || status !== 'all' || source !== 'all';
  const collectionSongs = selectedPlayable.map((r) => youtubeTrackFrom({ videoId: r.videoId, title: r.title, artist: r.artist, coverUrl: r.coverUrl, durationSec: r.durationSec, start: r.start }));
  const selectedPending = selectedItems.filter((i) => i.matchStatus === 'pending' && !i.videoId);

  return (
    <section>
      <div className="mb-3">
        <h2 className="font-[family-name:var(--font-anton)] text-3xl uppercase tracking-wide text-juow-soft">My imports</h2>
        <p className="mt-1 text-xs text-juow-soft/45">
          {items.length} song{items.length === 1 ? '' : 's'} · saved on this device
          {cloud === 'ok' && ' and to your account'}
          {cloud === 'unavailable' && ' (account sync is off: publish the Firestore rule, see docs/THIRD_PARTY_APIS.md)'}
        </p>
      </div>

      <Toolbar
        query={query}
        onQuery={(v) => {
          setQuery(v);
          setPage(1);
        }}
        placeholder="Title, artist or album"
        canClear={canClear}
        onClear={resetFilters}
        actions={
          pending.length > 0 && (
            <button type="button" onClick={() => matchMany(pending.slice(0, 5))} disabled={bulk} className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-juow-accent px-3 text-xs font-medium text-[#8a6d00] transition-colors hover:bg-juow-accent hover:text-black disabled:opacity-50 dark:text-juow-accent dark:hover:text-black">
              {bulk ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Match next 5 of {pending.length}
            </button>
          )
        }
      >
        <FilterSelect label="Status" value={status} onChange={(v) => { setStatus(v); setPage(1); }} options={STATUS_OPTIONS} />
        <FilterSelect label="Source" value={source} onChange={(v) => { setSource(v); setPage(1); }} options={SOURCE_OPTIONS} />
      </Toolbar>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        sort={sort}
        onSort={toggleSort}
        selectable
        selectedIds={selected}
        onToggleRow={toggleRow}
        allSelected={allOnPage}
        someSelected={someOnPage}
        onToggleAll={toggleAll}
        empty={items.length === 0 ? 'Nothing imported yet. Paste a YouTube link above to start.' : 'No imported song matches these filters.'}
      />

      <div className="mt-3">
        <Pagination page={current} pageCount={pageCount} onChange={setPage} pageSize={pageSize} total={filtered.length} onPageSize={(n) => { setPageSize(n); setPage(1); }} pageSizes={[10, 25, 50]} />
      </div>

      {/* Floating bar while rows are ticked */}
      {createPortal(
        <AnimatePresence>
          {selected.length > 0 && (
            <motion.div
              role="toolbar"
              aria-label="Bulk actions"
              initial={{ opacity: 0, y: 32, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 24, scale: 0.97 }}
              transition={{ type: 'spring', stiffness: 460, damping: 34 }}
              className="fixed bottom-[calc(6.5rem+env(safe-area-inset-bottom))] left-1/2 z-[60] flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-border bg-background/95 px-3 py-2 text-foreground shadow-2xl shadow-black/30 backdrop-blur"
            >
              <span className="px-2 text-sm font-semibold">{selected.length} selected</span>
              <span className="mx-1 h-5 w-px bg-border" aria-hidden />
              <AddToCollection songs={collectionSongs} label={`Add ${collectionSongs.length} to collection`} buttonClassName="text-foreground" />
              {selectedPending.length > 0 && (
                <button type="button" onClick={() => matchMany(selectedPending)} disabled={bulk} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium hover:bg-muted disabled:opacity-40">
                  {bulk ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Match {selectedPending.length}
                </button>
              )}
              <button type="button" onClick={removeSelected} className={cn('inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors', confirmRemove ? 'bg-red-500 text-white' : 'text-destructive hover:bg-destructive/10')}>
                <Trash2 className="size-3.5" /> {confirmRemove ? `Really remove ${selected.length}?` : 'Remove'}
              </button>
              <span className="mx-1 h-5 w-px bg-border" aria-hidden />
              <button type="button" onClick={() => { setSelected([]); setConfirmRemove(false); }} className="inline-flex h-8 items-center gap-1.5 rounded-full px-3 text-xs font-medium text-muted-foreground hover:bg-muted hover:text-foreground">
                <X className="size-3.5" /> Clear
              </button>
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}

      {match && <MatchDialog item={match.item} results={match.results} onUse={(c) => apply(match.item, c)} onClose={() => setMatch(null)} />}
    </section>
  );
}
