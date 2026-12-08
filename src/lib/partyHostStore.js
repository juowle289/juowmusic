import { create } from 'zustand';
import { toQueueItem } from '@/lib/trackCatalog';

export const MAX_QUEUE = 30;

/**
 * What the host has lined up for the room: a manual queue ("Up next") and the
 * autoplay mode that takes over when the queue is empty - 'random' songs, or
 * looping through the host's own collection (liked songs). Broadcast to guests
 * on the party document by usePartySync; consumed by usePartyConductor.
 */
export const usePartyHostStore = create((set, get) => ({
  partyId: null,
  queue: [],
  autoplay: 'random', // 'random' | 'collection'

  /** Load what's already on the party document (host reloaded the page). */
  hydrate: (partyId, party) => {
    if (get().partyId === partyId) return;
    set({
      partyId,
      queue: Array.isArray(party?.queue) ? party.queue.slice(0, MAX_QUEUE) : [],
      autoplay: party?.autoplay === 'collection' ? 'collection' : 'random',
    });
  },
  reset: () => set({ partyId: null, queue: [], autoplay: 'random' }),

  /** Append to the end (no duplicates, capped). Returns false if refused. */
  add: (track) => {
    const { queue } = get();
    if (queue.length >= MAX_QUEUE || queue.some((q) => q.slug === track.slug)) return false;
    set({ queue: [...queue, toQueueItem(track)] });
    return true;
  },
  /** Put a song at the very front of the queue. */
  playNext: (track) => {
    const rest = get().queue.filter((q) => q.slug !== track.slug);
    set({ queue: [toQueueItem(track), ...rest].slice(0, MAX_QUEUE) });
  },
  removeAt: (index) => set({ queue: get().queue.filter((_, i) => i !== index) }),
  move: (index, delta) => {
    const q = get().queue.slice();
    const to = index + delta;
    if (to < 0 || to >= q.length) return;
    [q[index], q[to]] = [q[to], q[index]];
    set({ queue: q });
  },
  clear: () => set({ queue: [] }),
  setAutoplay: (mode) => set({ autoplay: mode === 'collection' ? 'collection' : 'random' }),
}));
