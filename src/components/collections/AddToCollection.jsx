import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AnimatePresence, motion } from 'motion/react';
import { Check, CircleCheck, CirclePlus, ListMusic, ListPlus, Plus } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { useAuthModal } from '@/context/AuthModalContext';
import { MAX_COLLECTIONS, useCollectionsStore } from '@/lib/collectionsStore';
import { cn } from '@/lib/utils';

/**
 * "Add to collection" popover for one or several songs. Lists the person's collections (a tick shows
 * which already hold the songs) and lets them start a new one on the spot. Rendered in a portal and
 * placed from the button's position, so a table's scroll area can never clip it.
 *
 *   <AddToCollection songs={[track]} />                       // icon button
 *   <AddToCollection songs={selected} label="Add to collection" className="..." />
 *
 * `circle` is the player / song page variant (one song): a round (+) button like the artist Follow
 * button. It asks guests to log in, a row click adds OR removes the song, and the popover stays open.
 */
export default function AddToCollection({ songs, label, className, buttonClassName, circle = false, iconClassName = 'size-6' }) {
  const { user } = useAuth();
  const { openAuth } = useAuthModal();
  const setUser = useCollectionsStore((s) => s.setUser);
  const removeSongs = useCollectionsStore((s) => s.removeSongs);
  const collections = useCollectionsStore((s) => s.collections);
  const addSongs = useCollectionsStore((s) => s.addSongs);
  const createCollection = useCollectionsStore((s) => s.create);
  const [open, setOpen] = useState(false);
  const [name, setName] = useState('');
  const [note, setNote] = useState('');
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const popRef = useRef(null);
  const slug = songs?.[0]?.slug;
  const saved = circle && Boolean(user) && collections.some((c) => c.items.some((i) => i.slug === slug));

  // Without this the account's collections only load after visiting the Library.
  useEffect(() => {
    if (circle && user) setUser(user.uid);
  }, [circle, user, setUser]);

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const width = 272;
    const left = Math.min(Math.max(8, r.right - width), window.innerWidth - width - 8);
    const up = window.innerHeight - r.bottom < 340 && r.top > 340;
    setPos({ left, top: up ? undefined : r.bottom + 8, bottom: up ? window.innerHeight - r.top + 8 : undefined });
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (btnRef.current?.contains(e.target) || popRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const onKey = (e) => e.key === 'Escape' && setOpen(false);
    const startY = window.scrollY;
    const onScroll = (e) => {
      if (popRef.current?.contains(e.target)) return;
      // Typing in the "new collection" field opens the iOS keyboard, which scrolls the page a little:
      // that must not close the popover under the user's fingers.
      if (popRef.current?.contains(document.activeElement)) return;
      // Circle variant sits in the full-screen player, whose lyrics scroll by themselves.
      if (circle && e.target !== document) return;
      if (e.target === document && Math.abs(window.scrollY - startY) < 12) return;
      setOpen(false);
    };
    // pointerdown (not mousedown): iOS does not send mouse events for taps on non-clickable areas.
    document.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    window.addEventListener('scroll', onScroll, true);
    return () => {
      document.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
      window.removeEventListener('scroll', onScroll, true);
    };
  }, [open, circle]);

  const finish = (text) => {
    setNote(text);
    setTimeout(() => {
      setOpen(false);
      setNote('');
      setName('');
    }, 900);
  };
  const addTo = (c) => {
    if (circle) {
      if (c.items.some((i) => i.slug === slug)) {
        removeSongs(c.id, [slug]);
        setNote('');
      } else {
        setNote(addSongs(c.id, songs) > 0 ? '' : `“${c.name}” is full`);
      }
      return;
    }
    const added = addSongs(c.id, songs);
    finish(added > 0 ? `Added ${added} to “${c.name}”` : 'Already in that collection');
  };
  const createNew = (e) => {
    e.preventDefault();
    const id = createCollection(name, songs);
    if (circle) {
      if (id) setName('');
      setNote(id ? '' : `You can have up to ${MAX_COLLECTIONS} playlists`);
      return;
    }
    finish(id ? `Created “${name.trim() || 'Untitled collection'}”` : 'You have reached the collection limit');
  };

  const disabled = !songs || songs.length === 0;
  const noun = circle ? 'playlist' : 'collection';
  const toggleOpen = (e) => {
    e.stopPropagation();
    if (circle && !user) {
      openAuth('login');
      return;
    }
    setNote('');
    setOpen((o) => !o);
  };
  const TriggerIcon = saved ? CircleCheck : CirclePlus;

  return (
    <div className={cn('relative inline-block', className)}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        onClick={toggleOpen}
        aria-haspopup="dialog"
        aria-expanded={open}
        aria-label={label ?? `Add to ${noun}`}
        title={saved ? 'Saved to a playlist' : `Add to ${noun}`}
        className={cn(
          circle
            ? 'grid size-10 place-items-center rounded-full transition-[opacity,transform] hover:scale-110 active:scale-95 disabled:opacity-40'
            : label
            ? 'inline-flex h-10 items-center gap-1.5 rounded-full px-3 text-xs font-medium transition-colors hover:bg-muted disabled:opacity-40 sm:h-8'
            : 'grid size-10 place-items-center rounded-[4px] text-muted-foreground transition-colors hover:text-juow-accent disabled:opacity-40 sm:size-8',
          buttonClassName,
        )}
      >
        {circle ? <TriggerIcon className={iconClassName} strokeWidth={1.75} /> : <ListPlus className="size-4" />}
        {label}
      </button>

      {createPortal(
        <AnimatePresence>
          {open && pos && (
            <motion.div
              ref={popRef}
              role="dialog"
              aria-label={`Add to ${noun}`}
              initial={{ opacity: 0, y: 8, scale: 0.97 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              exit={{ opacity: 0, y: 6, scale: 0.98 }}
              transition={{ type: 'spring', stiffness: 520, damping: 34 }}
              style={{ left: pos.left, top: pos.top, bottom: pos.bottom, width: 272 }}
              className="fixed z-[400] rounded-[4px] border border-border bg-popover p-2 text-popover-foreground shadow-2xl"
            >
              {note && !circle ? (
                <p className="flex items-center gap-2 px-2 py-4 text-sm">
                  <Check className="size-4 text-emerald-500" /> {note}
                </p>
              ) : (
                <>
                  <p className="px-2 pb-1.5 pt-1 text-[0.65rem] font-semibold uppercase tracking-[0.2em] text-muted-foreground">
                    {circle ? 'Save to playlist' : `Add ${songs.length} song${songs.length === 1 ? '' : 's'} to…`}
                  </p>
                  <ul className="max-h-52 overflow-y-auto">
                    {collections.length === 0 && <li className="px-2 py-2 text-xs text-muted-foreground">No {noun}s yet - create the first one below.</li>}
                    {collections.map((c) => {
                      const has = songs.every((s) => c.items.some((i) => i.slug === s.slug));
                      return (
                        <li key={c.id}>
                          <button type="button" onClick={() => addTo(c)} aria-pressed={circle ? has : undefined} className="flex w-full items-center gap-2.5 rounded-[3px] px-2 py-2 text-left text-sm hover:bg-juow-accent/15">
                            <ListMusic className="size-4 shrink-0 text-muted-foreground" />
                            <span className="min-w-0 flex-1 truncate">{c.name}</span>
                            <span className="font-mono text-[0.68rem] text-muted-foreground">{c.items.length}</span>
                            {has && <Check className="size-3.5 text-emerald-500" />}
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                  {circle && note && <p role="status" className="px-2 py-1 text-xs text-muted-foreground">{note}</p>}
                  <form onSubmit={createNew} className="mt-1 flex gap-1.5 border-t border-border pt-2">
                    <input value={name} onChange={(e) => setName(e.target.value)} maxLength={80} placeholder={`New ${noun}`} aria-label={`New ${noun} name`} className="h-8 min-w-0 flex-1 rounded-[3px] border border-input bg-transparent px-2 text-sm outline-none placeholder:text-muted-foreground focus:border-juow-accent" />
                    <button type="submit" className="inline-flex h-8 shrink-0 items-center gap-1 rounded-[3px] bg-juow-accent px-2.5 text-xs font-semibold text-black hover:bg-juow-accent/85">
                      <Plus className="size-3.5" /> Create
                    </button>
                  </form>
                </>
              )}
            </motion.div>
          )}
        </AnimatePresence>,
        document.body,
      )}
    </div>
  );
}
