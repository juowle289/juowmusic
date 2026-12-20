import { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Search, X } from 'lucide-react';
import useCatalogTracks from '@/hooks/useCatalogTracks';
import { useCollectionsStore } from '@/lib/collectionsStore';
import { useImportsStore } from '@/lib/integrations/importsStore';
import { youtubeTrackFrom } from '@/lib/partySong';
import ThemedCheckbox from '@/components/ui/themed-checkbox';
import Pager from '@/components/import/Pager';
import { handleImageError } from '@/lib/imageFallback';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 8;

/** Pick songs from the catalogue or from My imports and put them into one collection. */
export default function AddSongsDialog({ collectionId, onClose }) {
  const collection = useCollectionsStore((s) => s.collections.find((c) => c.id === collectionId));
  const addSongs = useCollectionsStore((s) => s.addSongs);
  const catalog = useCatalogTracks();
  const imports = useImportsStore((s) => s.items);
  const [source, setSource] = useState('catalog'); // catalog | imports
  const [query, setQuery] = useState('');
  const [page, setPage] = useState(0);
  const [picked, setPicked] = useState({}); // slug -> song record

  const pool = useMemo(() => {
    if (source === 'catalog') return catalog;
    return imports
      .filter((i) => i.videoId && i.matchStatus !== 'blocked')
      .map((i) => youtubeTrackFrom({ videoId: i.videoId, title: i.title, artist: i.artist, coverUrl: i.coverUrl, durationSec: i.durationSec, start: i.start }));
  }, [source, catalog, imports]);

  const needle = query.trim().toLowerCase();
  const filtered = pool.filter((t) => !needle || `${t.songTitle} ${t.artistName}`.toLowerCase().includes(needle));
  const pageCount = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const current = Math.min(page, pageCount - 1);
  const rows = filtered.slice(current * PAGE_SIZE, (current + 1) * PAGE_SIZE);
  const have = new Set(collection?.items.map((i) => i.slug));
  const count = Object.keys(picked).length;

  const toggle = (t) =>
    setPicked((p) => {
      const next = { ...p };
      if (next[t.slug]) delete next[t.slug];
      else next[t.slug] = t;
      return next;
    });

  const submit = () => {
    addSongs(collectionId, Object.values(picked));
    onClose();
  };

  return createPortal(
    <AnimatePresence>
      <motion.div
        key="overlay"
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        exit={{ opacity: 0 }}
        className="fixed inset-0 z-[300] grid place-items-center overflow-y-auto bg-black/60 p-4 backdrop-blur-sm"
        onPointerDown={(e) => e.target === e.currentTarget && onClose()}
      >
        <motion.div
          initial={{ opacity: 0, y: 24, scale: 0.97 }}
          animate={{ opacity: 1, y: 0, scale: 1 }}
          exit={{ opacity: 0, y: 12, scale: 0.98 }}
          transition={{ type: 'spring', stiffness: 380, damping: 32 }}
          role="dialog"
          aria-modal="true"
          aria-label="Add songs"
          className="w-full max-w-xl rounded-[4px] border border-border bg-background p-5 text-foreground shadow-2xl"
        >
          <div className="mb-4 flex items-center justify-between gap-3">
            <h2 className="font-[family-name:var(--font-anton)] text-xl uppercase tracking-wide">Add songs{collection ? ` to ${collection.name}` : ''}</h2>
            <button type="button" onClick={onClose} aria-label="Close" className="grid size-10 shrink-0 place-items-center rounded-[2px] text-muted-foreground hover:text-foreground">
              <X className="size-5" />
            </button>
          </div>

          <div className="mb-3 flex gap-1.5" role="tablist">
            {[
              ['catalog', 'Catalogue'],
              ['imports', 'My imports'],
            ].map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={source === id}
                onClick={() => {
                  setSource(id);
                  setPage(0);
                }}
                className={cn('h-10 rounded-full border px-4 text-xs transition-colors sm:h-8 sm:px-3', source === id ? 'border-juow-accent bg-juow-accent/10 text-juow-accent' : 'border-border text-muted-foreground hover:text-foreground')}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="relative">
            <Search className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
            <input
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setPage(0);
              }}
              placeholder="Search by title or artist"
              aria-label="Search songs"
              className="h-10 w-full rounded-[4px] border border-input bg-transparent pl-9 pr-3 text-sm outline-none placeholder:text-muted-foreground focus:border-juow-accent"
            />
          </div>

          {/* Enter-only fade: an exit animation would empty the list and make the dialog shrink and
              grow on every page change. */}
          <motion.ul
            key={`${source}-${current}`}
            initial={{ opacity: 0, x: 12 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.18 }}
            className="mt-3 divide-y divide-border rounded-[4px] border border-border"
          >
              {rows.length === 0 && <li className="px-4 py-8 text-center text-sm text-muted-foreground">{source === 'imports' ? 'Nothing playable in My imports yet.' : 'No songs match.'}</li>}
              {rows.map((t) => {
                const already = have.has(t.slug);
                return (
                  <li key={t.slug} className={cn('flex items-center gap-3 px-3 py-2', already && 'opacity-50')}>
                    <ThemedCheckbox checked={already || Boolean(picked[t.slug])} disabled={already} onChange={() => toggle(t)} label={`Select ${t.songTitle}`} />
                    <img src={t.coverSrc} alt="" onError={handleImageError} className="size-10 shrink-0 rounded-[2px] bg-muted object-cover" />
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm">{t.songTitle}</p>
                      <p className="truncate text-xs text-muted-foreground">{t.artistName}</p>
                    </div>
                    {already && <span className="text-[0.68rem] text-muted-foreground">Added</span>}
                  </li>
                );
              })}
          </motion.ul>

          <Pager page={current} pageSize={PAGE_SIZE} total={filtered.length} onPage={setPage} />

          <div className="mt-5 flex items-center justify-end gap-2">
            <button type="button" onClick={onClose} className="h-9 rounded-[4px] border border-border px-4 text-xs font-medium text-muted-foreground hover:text-foreground">
              Cancel
            </button>
            <button type="button" onClick={submit} disabled={count === 0} className="h-9 rounded-[4px] bg-juow-accent px-4 text-xs font-semibold uppercase tracking-wider text-black hover:bg-juow-accent/85 disabled:opacity-40">
              Add {count || ''} song{count === 1 ? '' : 's'}
            </button>
          </div>
        </motion.div>
      </motion.div>
    </AnimatePresence>,
    document.body,
  );
}
