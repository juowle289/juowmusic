import { create } from 'zustand';

const KEY = 'juowmusic-imports-v1';

function load() {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY));
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}
function save(items) {
  try {
    localStorage.setItem(KEY, JSON.stringify(items));
  } catch {
    // storage full / disabled - the list just won't survive a reload
  }
}

// Plain JSON only (Firestore rejects undefined).
const clean = (item) => JSON.parse(JSON.stringify(item));

/**
 * "My imports": songs added from a YouTube link or a Spotify playlist. Always
 * saved on this device (localStorage); for a signed-in account it is also
 * mirrored to Firestore users/{uid}/imports so it follows them across devices -
 * that part needs the matching rule in firestore.rules (see docs/THIRD_PARTY_APIS.md)
 * and quietly stays off until it is published.
 */
export const useImportsStore = create((set, get) => ({
  items: load(),
  uid: null,
  cloud: 'off', // 'off' | 'ok' | 'unavailable'

  async setUser(uid) {
    if (get().uid === uid) return;
    set({ uid, cloud: 'off' });
    if (!uid) return;
    try {
      const [{ db }, fs] = await Promise.all([import('@/firebaseFirestore'), import('firebase/firestore')]);
      const snap = await fs.getDocs(fs.collection(db, 'users', uid, 'imports'));
      const remote = snap.docs.map((d) => d.data());
      const local = get().items;
      const known = new Set(local.map((i) => i.id));
      const merged = [...local, ...remote.filter((r) => !known.has(r.id))].sort((a, b) => (b.addedAt || 0) - (a.addedAt || 0));
      save(merged);
      set({ items: merged, cloud: 'ok' });
      // Push anything that only exists on this device.
      const remoteIds = new Set(remote.map((r) => r.id));
      await Promise.all(local.filter((i) => !remoteIds.has(i.id)).map((i) => fs.setDoc(fs.doc(db, 'users', uid, 'imports', i.id), clean(i))));
    } catch {
      set({ cloud: 'unavailable' });
    }
  },

  async _push(item) {
    const { uid, cloud } = get();
    if (!uid || cloud !== 'ok') return;
    try {
      const [{ db }, fs] = await Promise.all([import('@/firebaseFirestore'), import('firebase/firestore')]);
      await fs.setDoc(fs.doc(db, 'users', uid, 'imports', item.id), clean(item));
    } catch {
      /* best effort */
    }
  },

  add(item) {
    const items = [item, ...get().items.filter((i) => i.id !== item.id)];
    save(items);
    set({ items });
    get()._push(item);
  },

  addMany(list) {
    const ids = new Set(list.map((i) => i.id));
    const items = [...list, ...get().items.filter((i) => !ids.has(i.id))];
    save(items);
    set({ items });
    list.forEach((i) => get()._push(i));
  },

  update(id, patch) {
    let updated = null;
    const items = get().items.map((i) => {
      if (i.id !== id) return i;
      updated = { ...i, ...patch };
      return updated;
    });
    save(items);
    set({ items });
    if (updated) get()._push(updated);
  },

  remove(id) {
    const items = get().items.filter((i) => i.id !== id);
    save(items);
    set({ items });
    const { uid, cloud } = get();
    if (uid && cloud === 'ok') {
      Promise.all([import('@/firebaseFirestore'), import('firebase/firestore')])
        .then(([{ db }, fs]) => fs.deleteDoc(fs.doc(db, 'users', uid, 'imports', id)))
        .catch(() => {});
    }
  },
}));
