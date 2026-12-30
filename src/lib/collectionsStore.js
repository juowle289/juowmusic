import { create } from 'zustand';
import { partySongFields } from '@/lib/partySong';

// One cache per account plus one for signed-out visitors: a shared cache got merged into whoever
// signed in next. The old shared 'juowmusic-collections-v1' key is deliberately no longer read,
// since there is no telling whose data it holds.
const PREFIX = 'juowmusic-collections-v2:';
const keyFor = (uid) => PREFIX + (uid ?? 'guest');
export const MAX_ITEMS = 200;
export const MAX_COLLECTIONS = 50;

// ---- pure helpers (unit-tested) ---------------------------------------------------------------

/** Adds songs (any shape the player knows) to a list: no duplicates, capped at MAX_ITEMS. */
export function addUnique(items, songs, max = MAX_ITEMS) {
  const have = new Set(items.map((i) => i.slug));
  const out = [...items];
  let added = 0;
  for (const song of songs) {
    const rec = partySongFields(song);
    if (!rec.slug || have.has(rec.slug) || out.length >= max) continue;
    have.add(rec.slug);
    out.push(rec);
    added += 1;
  }
  return { items: out, added };
}

/** Replaces the slice of `items` shown on `page` (1-based) by its re-ordered version. */
export function applyPageReorder(items, page, pageSize, reorderedSlice) {
  const start = (page - 1) * pageSize;
  return [...items.slice(0, start), ...reorderedSlice, ...items.slice(start + pageSize)];
}

/** Account copy + device copy: same id -> the one edited last wins; the rest are kept. */
export function mergeCollections(local, remote) {
  const byId = new Map(local.map((c) => [c.id, c]));
  for (const r of remote) {
    const l = byId.get(r.id);
    if (!l || (r.updatedAt ?? 0) > (l.updatedAt ?? 0)) byId.set(r.id, r);
  }
  return [...byId.values()].sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0));
}

// ---- persistence ------------------------------------------------------------------------------

function load(uid) {
  try {
    const parsed = JSON.parse(localStorage.getItem(keyFor(uid)));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function save(uid, collections) {
  try {
    localStorage.setItem(keyFor(uid), JSON.stringify(collections));
  } catch {
    // storage full / disabled: kept in memory for this session
  }
}
const clean = (c) => JSON.parse(JSON.stringify(c)); // Firestore rejects undefined

const newId = () => `c_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;

/**
 * The account's collections (playlists you build yourself). Saved on this device; for a signed-in
 * account also mirrored to Firestore users/{uid}/collections/{id} so they follow the person around -
 * that part needs the matching rule in firestore.rules and stays quietly off until it is published.
 */
export const useCollectionsStore = create((set, get) => {
  const commit = (collections, changed) => {
    save(get().uid, collections);
    set({ collections });
    changed?.forEach((c) => get()._push(c));
  };
  const touch = (id, patch) => {
    let changed = null;
    const next = get().collections.map((c) => {
      if (c.id !== id) return c;
      changed = { ...c, ...patch, updatedAt: Date.now() };
      return changed;
    });
    if (changed) commit(next, [changed]);
    return changed;
  };

  return {
    collections: load(null),
    uid: null,
    cloud: 'off', // 'off' | 'ok' | 'unavailable'

    /** Call on every sign-in / sign-out (see AppLayout): swaps in that account's own cache. */
    async setUser(uid) {
      if (get().uid === uid) return;
      set({ uid, cloud: 'off', collections: load(uid) });
      if (!uid) return;
      try {
        const [{ db }, fs] = await Promise.all([import('@/firebaseFirestore'), import('firebase/firestore')]);
        const snap = await fs.getDocs(fs.collection(db, 'users', uid, 'collections'));
        // Signed out or switched accounts while loading: this answer belongs to someone else.
        if (get().uid !== uid) return;
        const remote = snap.docs.map((d) => d.data());
        const local = get().collections;
        const merged = mergeCollections(local, remote);
        save(uid, merged);
        set({ collections: merged, cloud: 'ok' });
        // push whatever is newer here than on the account
        const remoteById = new Map(remote.map((r) => [r.id, r]));
        await Promise.all(
          merged
            .filter((c) => (remoteById.get(c.id)?.updatedAt ?? -1) < (c.updatedAt ?? 0))
            .map((c) => fs.setDoc(fs.doc(db, 'users', uid, 'collections', c.id), clean(c))),
        );
      } catch {
        if (get().uid === uid) set({ cloud: 'unavailable' });
      }
    },

    async _push(collection) {
      const { uid, cloud } = get();
      if (!uid || cloud !== 'ok') return;
      try {
        const [{ db }, fs] = await Promise.all([import('@/firebaseFirestore'), import('firebase/firestore')]);
        await fs.setDoc(fs.doc(db, 'users', uid, 'collections', collection.id), clean(collection));
      } catch {
        /* best effort */
      }
    },

    /** Drops an account's cache from this device (account deletion). */
    forgetUser(uid) {
      if (!uid) return;
      try {
        localStorage.removeItem(keyFor(uid));
      } catch {
        // storage disabled: there is nothing cached to remove
      }
    },

    create(name, songs = []) {
      if (get().collections.length >= MAX_COLLECTIONS) return null;
      const { items } = addUnique([], songs);
      const now = Date.now();
      const c = { id: newId(), name: String(name).trim().slice(0, 80) || 'Untitled collection', items, createdAt: now, updatedAt: now };
      commit([c, ...get().collections], [c]);
      return c.id;
    },

    rename: (id, name) => touch(id, { name: String(name).trim().slice(0, 80) || 'Untitled collection' }),

    remove(id) {
      commit(get().collections.filter((c) => c.id !== id));
      const { uid, cloud } = get();
      if (uid && cloud === 'ok') {
        Promise.all([import('@/firebaseFirestore'), import('firebase/firestore')])
          .then(([{ db }, fs]) => fs.deleteDoc(fs.doc(db, 'users', uid, 'collections', id)))
          .catch(() => {});
      }
    },

    /** Returns how many songs were actually added (duplicates are ignored). */
    addSongs(id, songs) {
      const c = get().collections.find((x) => x.id === id);
      if (!c) return 0;
      const { items, added } = addUnique(c.items, songs);
      if (added > 0) touch(id, { items });
      return added;
    },

    removeSongs(id, slugs) {
      const c = get().collections.find((x) => x.id === id);
      if (!c) return;
      const drop = new Set(slugs);
      touch(id, { items: c.items.filter((i) => !drop.has(i.slug)) });
    },

    setItems: (id, items) => touch(id, { items }),
  };
});
