import { useEffect, useMemo, useRef, useState } from 'react';
import { AnimatePresence, motion, Reorder, useDragControls } from 'motion/react';
import { ArrowLeft, Check, GripVertical, ListMusic, Music4, Pencil, Play, Plus, Trash2, Video, X } from 'lucide-react';
import AddSongsDialog from '@/components/collections/AddSongsDialog';
import YouTubeStage from '@/components/import/YouTubeStage';
import Pager from '@/components/import/Pager';
import { useAuth } from '@/context/AuthContext';
import { applyPageReorder, useCollectionsStore, MAX_COLLECTIONS } from '@/lib/collectionsStore';
import { isYouTubeSong } from '@/lib/partySong';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { handleImageError } from '@/lib/imageFallback';
import { cn } from '@/lib/utils';

const PAGE_SIZE = 12;
const fmt = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '');
const stageItem = (rec) => ({ id: rec.slug, title: rec.songTitle, artist: rec.artistName, album: '', durationSec: rec.durationSec, videoId: rec.videoId, start: rec.start || 0 });

/** A 2x2 mosaic of the first covers (or a placeholder for an empty collection). */
function Mosaic({ items, className }) {
  const covers = items.slice(0, 4);
  return (
    <div className={cn('grid aspect-square grid-cols-2 grid-rows-2 overflow-hidden rounded-[4px] bg-page-fg/10', className)}>
      {covers.length === 0 ? (
        <div className="col-span-2 row-span-2 grid place-items-center text-juow-soft/30">
          <ListMusic className="size-8" />
        </div>
      ) : (
        covers.map((s, i) => (
          <img key={s.slug} src={s.coverSrc} alt="" onError={handleImageError} className={cn('size-full object-cover', covers.length === 1 && 'col-span-2 row-span-2', covers.length === 2 && 'row-span-2', covers.length === 3 && i === 0 && 'row-span-2')} />
        ))
      )}
    </div>
  );
}

/** One draggable row. Only the grip starts a drag, so clicks and text selection still work. */
function SongRow({ song, index, isNow, onPlay, onRemove }) {
  const controls = useDragControls();
  return (
    <Reorder.Item
      value={song}
      dragListener={false}
      dragControls={controls}
      layout="position"
      whileDrag={{ scale: 1.015, boxShadow: '0 12px 32px rgba(0,0,0,0.35)', zIndex: 20 }}
      transition={{ type: 'spring', stiffness: 520, damping: 38 }}
      className="relative flex items-center gap-3 border-b border-page-fg/10 bg-page px-2 py-2 last:border-b-0"
    >
      <button type="button" onPointerDown={(e) => controls.start(e)} aria-label="Drag to reorder" className="grid size-10 shrink-0 cursor-grab touch-none place-items-center text-juow-soft/35 hover:text-juow-soft active:cursor-grabbing sm:size-8">
        <GripVertical className="size-4" />
      </button>
      <span className="w-5 shrink-0 text-center font-mono text-xs text-juow-soft/40">{index + 1}</span>
      <img src={song.coverSrc} alt="" onError={handleImageError} className="size-10 shrink-0 rounded-[2px] bg-page-fg/10 object-cover" />
      <div className="min-w-0 flex-1">
        <p className={cn('truncate text-sm', isNow ? 'font-semibold text-juow-accent' : 'text-juow-soft')}>{song.songTitle}</p>
        <p className="truncate text-xs text-juow-soft/50">{song.artistName}</p>
      </div>
      {isYouTubeSong(song) ? (
        <span className="hidden items-center gap-1 text-[0.65rem] uppercase tracking-wider text-juow-soft/45 sm:inline-flex" title="Plays in YouTube's player">
          <Video className="size-3.5" /> YouTube
        </span>
      ) : (
        <span className="hidden text-[0.65rem] uppercase tracking-wider text-juow-soft/45 sm:inline">Catalogue</span>
      )}
      {song.durationSec > 0 && <span className="hidden w-10 text-right font-mono text-xs tabular-nums text-juow-soft/45 sm:inline">{fmt(song.durationSec)}</span>}
      <button type="button" onClick={() => onPlay(song)} aria-label={`Play ${song.songTitle}`} className="grid size-9 shrink-0 place-items-center rounded-full bg-juow-accent text-black transition-colors hover:bg-juow-accent/80 sm:size-8">
        <Play className="ml-0.5 size-3.5 fill-current" />
      </button>
      <button type="button" onClick={() => onRemove(song)} aria-label={`Remove ${song.songTitle}`} className="grid size-9 shrink-0 place-items-center rounded-[4px] text-juow-soft/40 transition-colors hover:text-red-500 sm:size-8">
        <X className="size-4" />
      </button>
    </Reorder.Item>
  );
}

function Detail({ id, onBack }) {
  const collection = useCollectionsStore((s) => s.collections.find((c) => c.id === id));
  const { rename, remove, removeSongs, setItems } = useCollectionsStore.getState();
  const playSong = usePlayerStore((s) => s.playSong);
  const setPlaylist = usePlayerStore((s) => s.setPlaylist);
  const currentSlug = usePlayerStore((s) => s.currentSong?.slug);
  const [adding, setAdding] = useState(false);
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState('');
  const [confirmDelete, setConfirmDelete] = useState(false);
  const [page, setPage] = useState(1);
  const [stage, setStage] = useState(null);
  const stageRef = useRef(null);

  useEffect(() => {
    if (stage) stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [stage?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  if (!collection) return null;
  const items = collection.items;
  const pageCount = Math.max(1, Math.ceil(items.length / PAGE_SIZE));
  const current = Math.min(page, pageCount);
  const slice = items.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);

  /** Plays from `startSlug` (default: the first song). A catalogue song plays in the site's player (the
   * catalogue songs of the collection form its queue); a YouTube song plays in YouTube's own player
   * above, and when it ends the next song of the collection follows. */
  const play = (startSlug) => {
    const first = startSlug ? items.find((i) => i.slug === startSlug) : items[0];
    if (!first) return;
    if (isYouTubeSong(first)) {
      usePlayerStore.getState().setPlaying(false); // never two sounds at once
      setStage(stageItem(first));
      return;
    }
    const queue = items.filter((i) => !isYouTubeSong(i) && i.audioSrc);
    setStage(null);
    setPlaylist(queue, first.slug);
    playSong(first, true);
  };
  const playNextAfter = (slug) => {
    const i = items.findIndex((x) => x.slug === slug);
    const next = items[i + 1];
    if (next) play(next.slug);
    else setStage(null);
  };

  const commitName = () => {
    rename(id, draft);
    setEditing(false);
  };

  return (
    <motion.div initial={{ opacity: 0, x: 24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: -24 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
      <button type="button" onClick={onBack} className="mb-4 inline-flex items-center gap-2 text-sm text-juow-soft/60 transition-colors hover:text-juow-accent">
        <ArrowLeft className="size-4" /> All collections
      </button>

      <div className="flex flex-wrap items-end gap-5">
        <Mosaic items={items} className="size-28 shrink-0 sm:size-36" />
        <div className="min-w-0 flex-1">
          <p className="text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-juow-accent">Collection</p>
          {editing ? (
            <form onSubmit={(e) => { e.preventDefault(); commitName(); }} className="mt-1 flex items-center gap-2">
              <input autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} onBlur={commitName} maxLength={80} aria-label="Collection name" className="h-11 min-w-0 flex-1 border-b-2 border-juow-accent bg-transparent font-[family-name:var(--font-anton)] text-3xl uppercase tracking-wide text-juow-soft outline-none" />
              <button type="submit" aria-label="Save name" className="grid size-9 place-items-center rounded-full text-juow-accent"><Check className="size-5" /></button>
            </form>
          ) : (
            <h3 className="group mt-1 flex items-center gap-2 font-[family-name:var(--font-anton)] text-3xl uppercase tracking-wide text-juow-soft sm:text-4xl">
              <span className="truncate">{collection.name}</span>
              <button type="button" onClick={() => { setDraft(collection.name); setEditing(true); }} aria-label="Rename" className="grid size-9 shrink-0 place-items-center text-juow-soft/30 transition-colors hover:text-juow-accent">
                <Pencil className="size-4" />
              </button>
            </h3>
          )}
          <p className="mt-1 text-sm text-juow-soft/55">{items.length} song{items.length === 1 ? '' : 's'}</p>
          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" onClick={() => play()} disabled={items.length === 0} className="inline-flex h-10 items-center gap-2 rounded-full bg-juow-accent px-5 text-xs font-semibold uppercase tracking-wider text-black transition-colors hover:bg-juow-accent/85 disabled:opacity-40">
              <Play className="size-4 fill-current" /> Play
            </button>
            <button type="button" onClick={() => setAdding(true)} className="inline-flex h-10 items-center gap-2 rounded-full border border-page-fg/25 px-4 text-xs font-semibold uppercase tracking-wider text-juow-soft transition-colors hover:border-juow-accent hover:text-juow-accent">
              <Plus className="size-4" /> Add songs
            </button>
            <AnimatePresence mode="wait" initial={false}>
              {confirmDelete ? (
                <motion.span key="confirm" initial={{ opacity: 0, x: 8 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="inline-flex items-center gap-2 text-xs text-juow-soft/70">
                  Delete this collection?
                  <button type="button" onClick={() => { remove(id); onBack(); }} className="rounded-full bg-red-500 px-3 py-2 font-semibold text-white">Delete</button>
                  <button type="button" onClick={() => setConfirmDelete(false)} className="px-1 py-2 underline underline-offset-4">Keep</button>
                </motion.span>
              ) : (
                <motion.button key="trash" type="button" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setConfirmDelete(true)} aria-label="Delete collection" className="grid size-10 place-items-center rounded-full text-juow-soft/40 transition-colors hover:text-red-500">
                  <Trash2 className="size-4" />
                </motion.button>
              )}
            </AnimatePresence>
          </div>
        </div>
      </div>

      <div ref={stageRef} className="scroll-mt-24">
        <AnimatePresence>
          {stage && (
            <motion.div initial={{ opacity: 0, height: 0 }} animate={{ opacity: 1, height: 'auto' }} exit={{ opacity: 0, height: 0 }} className="mt-6 overflow-hidden">
              <YouTubeStage key={stage.id} item={stage} onClose={() => setStage(null)} onEnded={() => playNextAfter(stage.id)} />
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {items.length === 0 ? (
        <p className="mt-8 rounded-[4px] border border-dashed border-page-fg/25 px-4 py-10 text-center text-sm text-juow-soft/50">This collection is empty. Use “Add songs” to fill it from the catalogue or from your imports.</p>
      ) : (
        <>
          <Reorder.Group axis="y" values={slice} onReorder={(next) => setItems(id, applyPageReorder(items, current, PAGE_SIZE, next))} className="mt-6 overflow-hidden rounded-[4px] border border-page-fg/15">
            {slice.map((song, i) => (
              <SongRow key={song.slug} song={song} index={(current - 1) * PAGE_SIZE + i} isNow={song.slug === currentSlug || song.slug === stage?.id} onPlay={(s) => play(s.slug)} onRemove={(s) => removeSongs(id, [s.slug])} />
            ))}
          </Reorder.Group>
          <p className="mt-2 text-[0.7rem] text-juow-soft/35">Drag the handle to reorder (within a page).</p>
          <Pager page={current - 1} pageSize={PAGE_SIZE} total={items.length} onPage={(p) => setPage(p + 1)} />
        </>
      )}

      {adding && <AddSongsDialog collectionId={id} onClose={() => setAdding(false)} />}
    </motion.div>
  );
}

/** Library -> Collections: playlists the person builds themselves from catalogue songs and imports. */
export default function CollectionsSection() {
  const { user } = useAuth();
  const collections = useCollectionsStore((s) => s.collections);
  const setUser = useCollectionsStore((s) => s.setUser);
  const createCollection = useCollectionsStore((s) => s.create);
  const cloud = useCollectionsStore((s) => s.cloud);
  const playSong = usePlayerStore((s) => s.playSong);
  const setPlaylist = usePlayerStore((s) => s.setPlaylist);
  const [openId, setOpenId] = useState(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');

  useEffect(() => {
    setUser(user?.uid ?? null);
  }, [user, setUser]);

  const quickPlay = (e, c) => {
    e.stopPropagation();
    const queue = c.items.filter((i) => !isYouTubeSong(i) && i.audioSrc);
    if (queue.length === 0) {
      setOpenId(c.id); // YouTube-only: its player lives inside the collection page
      return;
    }
    setPlaylist(queue, queue[0].slug);
    playSong(queue[0], true);
  };

  const submit = (e) => {
    e.preventDefault();
    const id = createCollection(name);
    setName('');
    setCreating(false);
    if (id) setOpenId(id);
  };

  const mosaics = useMemo(() => new Map(collections.map((c) => [c.id, c])), [collections]);

  return (
    <section className="mb-12" aria-label="Collections">
      <AnimatePresence mode="wait" initial={false}>
        {openId && mosaics.has(openId) ? (
          <Detail key={openId} id={openId} onBack={() => setOpenId(null)} />
        ) : (
          <motion.div key="list" initial={{ opacity: 0, x: -24 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0, x: 24 }} transition={{ type: 'spring', stiffness: 380, damping: 34 }}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide text-juow-soft">Collections</h2>
                <p className="text-xs text-juow-soft/45">
                  Your own playlists{cloud === 'ok' ? ' - saved to your account too' : ' - saved on this device'}.
                </p>
              </div>
              <AnimatePresence mode="wait" initial={false}>
                {creating ? (
                  <motion.form key="form" onSubmit={submit} initial={{ opacity: 0, x: 10 }} animate={{ opacity: 1, x: 0 }} exit={{ opacity: 0 }} className="flex w-full items-center gap-2 sm:w-auto">
                    <input autoFocus value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder="Collection name" aria-label="Collection name" className="h-10 min-w-0 flex-1 rounded-[4px] border border-page-fg/25 bg-transparent px-3 text-sm text-juow-soft outline-none placeholder:text-juow-soft/35 focus:border-juow-accent sm:w-52 sm:flex-none" />
                    <button type="submit" className="h-10 shrink-0 rounded-[4px] bg-juow-accent px-3 text-xs font-semibold uppercase tracking-wider text-black">Create</button>
                    <button type="button" onClick={() => setCreating(false)} aria-label="Cancel" className="grid size-10 shrink-0 place-items-center text-juow-soft/50 hover:text-juow-soft"><X className="size-4" /></button>
                  </motion.form>
                ) : (
                  <motion.button key="new" type="button" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} onClick={() => setCreating(true)} disabled={collections.length >= MAX_COLLECTIONS} className="inline-flex h-9 items-center gap-2 rounded-[4px] border border-juow-accent px-4 text-xs font-semibold uppercase tracking-wider text-juow-accent transition-colors hover:bg-juow-accent hover:text-black disabled:opacity-40">
                    <Plus className="size-4" /> New collection
                  </motion.button>
                )}
              </AnimatePresence>
            </div>

            {collections.length === 0 ? (
              <div className="mt-5 grid place-items-center rounded-[4px] border border-dashed border-page-fg/25 px-4 py-12 text-center">
                <Music4 className="size-8 text-juow-soft/30" />
                <p className="mt-3 text-sm text-juow-soft/55">No collections yet. Create one, then add songs from the catalogue or from your imports.</p>
              </div>
            ) : (
              <motion.ul layout className="mt-5 grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4">
                <AnimatePresence initial={false}>
                  {collections.map((c, i) => (
                    <motion.li
                      key={c.id}
                      layout
                      initial={{ opacity: 0, y: 16 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, scale: 0.94 }}
                      transition={{ type: 'spring', stiffness: 420, damping: 34, delay: Math.min(i, 8) * 0.03 }}
                    >
                      {/* The card never moves on hover (its hit area would flicker); the cover inside it does. */}
                      <motion.div initial="rest" whileHover="hover" className="group relative cursor-pointer" onClick={() => setOpenId(c.id)} role="button" tabIndex={0} onKeyDown={(e) => e.key === 'Enter' && setOpenId(c.id)} aria-label={`Open ${c.name}`}>
                        <div className="relative overflow-hidden rounded-[4px]">
                          <motion.div variants={{ rest: { scale: 1 }, hover: { scale: 1.06 } }} transition={{ type: 'spring', stiffness: 300, damping: 26 }}>
                            <Mosaic items={c.items} className="rounded-none" />
                          </motion.div>
                          <button type="button" onClick={(e) => quickPlay(e, c)} disabled={c.items.length === 0} aria-label={`Play ${c.name}`} className="absolute bottom-2 right-2 grid size-11 place-items-center rounded-full bg-juow-accent text-black opacity-0 shadow-lg transition-opacity duration-200 hover:bg-juow-accent/85 focus-visible:opacity-100 group-hover:opacity-100 disabled:hidden [@media(hover:none)]:opacity-100">
                            <Play className="ml-0.5 size-4 fill-current" />
                          </button>
                        </div>
                        <p className="mt-2.5 truncate text-sm font-medium text-juow-soft">{c.name}</p>
                        <p className="text-xs text-juow-soft/50">{c.items.length} song{c.items.length === 1 ? '' : 's'}</p>
                      </motion.div>
                    </motion.li>
                  ))}
                </AnimatePresence>
              </motion.ul>
            )}
          </motion.div>
        )}
      </AnimatePresence>
    </section>
  );
}
