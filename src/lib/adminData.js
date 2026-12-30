import {
  addDoc,
  collection,
  deleteDoc,
  doc,
  getCountFromServer,
  getDoc,
  getDocs,
  query,
  serverTimestamp,
  setDoc,
  updateDoc,
  where,
  writeBatch,
} from 'firebase/firestore';
import { db, auth } from '@/firebase';
import { buildPublicIndexFrom, usePublicSongsStore } from '@/lib/publicSongsCache';
import { usePublicArtistsStore } from '@/lib/publicArtistsCache';

/** Writes one entry to the admin audit log - who did what, to which
 * song/artist, which fields changed, and when. Best-effort: a failed log
 * write never blocks or fails the actual create/update/delete it's recording. */
async function logAuditEvent(action, collectionName, docId, label, changed) {
  try {
    const user = auth.currentUser;
    await addDoc(collection(db, 'adminAuditLog'), {
      action, // 'create' | 'update' | 'delete'
      collection: collectionName,
      docId,
      label: label || docId,
      changed: Array.isArray(changed) ? changed.slice(0, 30) : [],
      actorUid: user?.uid ?? null,
      actorEmail: user?.email ?? null,
      createdAt: serverTimestamp(),
    });
  } catch {
    // Logging is a nice-to-have, never worth surfacing to the admin doing
    // the actual save/delete.
  }
}

/** Best-guess human label for a song/artist doc, for the audit log. */
function labelFor(data) {
  return data?.songTitle || data?.displayName || data?.name || null;
}

/** The public site caches songs/artists once per session (search index,
 * "You may also like", similar artists...). After any admin write, reload
 * those caches in the background so the admin doesn't see stale results
 * when they hop over to the public site. */
export function refreshPublicCaches() {
  return rebuildPublicIndex()
    .catch((error) => {
      // The save itself succeeded, but visitors read the *index*: if it could not be
      // rebuilt the new song is invisible to search. Don't swallow that silently -
      // tell the admin UI (AdminLayout shows a banner).
      console.warn('[admin] public index rebuild failed:', error);
      window.dispatchEvent(new CustomEvent('juow:index-error', { detail: error?.message || String(error) }));
    })
    .then(() => {
      usePublicSongsStore.getState().refresh();
      usePublicArtistsStore.getState().refresh();
    });
}

/**
 * Once per browser session, for an admin: compare the public index with the real
 * collection (two cheap aggregation reads) and rebuild it if a published song is
 * missing - e.g. one added while the rebuild failed, or by a path that never rebuilt.
 * Visitors cannot read the collection, so only an admin's visit can repair the index.
 */
export async function healPublicIndex() {
  try {
    if (sessionStorage.getItem('juow:index-healed')) return false;
    sessionStorage.setItem('juow:index-healed', '1');
  } catch {
    // no sessionStorage: just run
  }
  const songsCol = collection(db, 'songs');
  const [all, drafts] = await Promise.all([getCountFromServer(songsCol), getCountFromServer(query(songsCol, where('status', '==', 'draft')))]);
  const expected = all.data().count - drafts.data().count;
  await usePublicSongsStore.getState().loadAll();
  if (usePublicSongsStore.getState().songs.length === expected) return false;
  await rebuildPublicIndex();
  await Promise.all([usePublicSongsStore.getState().refresh(), usePublicArtistsStore.getState().refresh()]);
  return true;
}

const isPublishedDoc = (data) => (data?.status ?? 'published') !== 'draft';

/**
 * Rebuilds `meta/publicIndex`: ONE small document holding just the fields the
 * public site needs for search, "You may also like", Similar Artists, Popular
 * Songs and the "New arrivals" shelf (published songs/artists only, no
 * lyrics). Visitors read this one doc instead of downloading every song
 * document - lyrics, Q&A and all - on every page load, and Firestore rules
 * can now keep the full collections (and therefore drafts) admin-only.
 * Called automatically after every admin write; also exposed as a manual
 * "Rebuild" button on the dashboard.
 */
export async function rebuildPublicIndex() {
  const [songSnap, artistSnap] = await Promise.all([getDocs(collection(db, 'songs')), getDocs(collection(db, 'artists'))]);
  const pub = buildPublicIndexFrom(songSnap, artistSnap);
  const adm = buildAdminIndexFrom(songSnap, artistSnap);
  await Promise.all([
    setDoc(doc(db, 'meta', 'publicIndex'), { ...pub, updatedAt: serverTimestamp() }),
    setDoc(doc(db, 'meta', 'adminIndex'), { ...adm, updatedAt: serverTimestamp() }),
  ]);
  return { songs: pub.songs.length, artists: pub.artists.length };
}

// ---- Admin list index ------------------------------------------------------
//
// The admin lists used to download every song/artist document (lyrics, Q&A,
// bio... and all) just to draw a table row - fine for 20 items, painful for
// 1,000. `meta/adminIndex` is ONE admin-only document with just the columns
// the lists/dashboard need (drafts included), rebuilt together with the
// public index after every save. The lists read it with a single request and
// then search / filter / sort / paginate in memory.

const ms = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0);

function songSummary(id, x) {
  return {
    id,
    songTitle: x.songTitle || '',
    artistName: x.artistName || '',
    artistSlug: x.artistSlug || '',
    genre: x.genre || '',
    coverSrc: x.coverSrc || '',
    audioSrc: x.audioSrc ? '1' : '',
    views: typeof x.views === 'number' ? x.views : 0,
    status: x.status === 'draft' ? 'draft' : 'published',
    updatedAt: typeof x.updatedAt === 'number' ? x.updatedAt : ms(x.updatedAt),
    createdAt: typeof x.createdAt === 'number' ? x.createdAt : ms(x.createdAt),
    // Flags (not the content itself) for the dashboard's content-health checks.
    lyrics: String(x.lyrics ?? '').trim() ? '1' : '',
    description: String(x.description ?? '').trim() ? '1' : '',
    lineTimestamps: x.lineTimestamps?.length ? [1] : [],
  };
}

function artistSummary(id, x) {
  return {
    id,
    displayName: x.displayName || '',
    genre: x.genre || '',
    country: x.country || '',
    countryFlag: x.countryFlag || '',
    avatarImg: x.avatarImg || '',
    status: x.status === 'draft' ? 'draft' : 'published',
    updatedAt: typeof x.updatedAt === 'number' ? x.updatedAt : ms(x.updatedAt),
    createdAt: typeof x.createdAt === 'number' ? x.createdAt : ms(x.createdAt),
    bio: x.bio?.length ? [1] : [],
    links: x.links?.length ?? 0,
  };
}

function buildAdminIndexFrom(songSnap, artistSnap) {
  return {
    songs: songSnap.docs.map((d) => songSummary(d.id, d.data())),
    artists: artistSnap.docs.map((d) => artistSummary(d.id, d.data())),
  };
}

/** { songs, artists } summaries for the admin tables (drafts included).
 * One document read; if the index doesn't exist yet it falls back to reading
 * the collections once and writes the index for next time. */
export async function readAdminIndex() {
  try {
    const snap = await getDoc(doc(db, 'meta', 'adminIndex'));
    if (snap.exists()) {
      const d = snap.data();
      return { songs: d.songs ?? [], artists: d.artists ?? [] };
    }
  } catch {
    // unreadable (rules not published yet) - fall through to the full read
  }
  const [songSnap, artistSnap] = await Promise.all([getDocs(collection(db, 'songs')), getDocs(collection(db, 'artists'))]);
  rebuildPublicIndex().catch(() => {});
  return buildAdminIndexFrom(songSnap, artistSnap);
}

// ---- Payload hygiene -------------------------------------------------------

// Fields that belong to Firestore/the server, never to the form. The old
// forms spread the whole loaded doc back into updateDoc(), which wrote a
// stray `id` field into every document and re-sent createdAt.
const SERVER_FIELDS = new Set(['id', 'createdAt', 'updatedAt']);

function deepClean(value) {
  if (typeof value === 'string') return value.replace(/\r\n?/g, '\n').trim();
  if (Array.isArray(value)) return value.map(deepClean);
  if (value && typeof value === 'object' && typeof value.toDate !== 'function') {
    const out = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) out[k] = deepClean(v);
    }
    return out;
  }
  return value;
}

/** Trims every string, drops `undefined` (Firestore rejects it) and the
 * server-owned fields. */
export function cleanPayload(data) {
  const out = {};
  for (const [k, v] of Object.entries(data ?? {})) {
    if (SERVER_FIELDS.has(k) || v === undefined) continue;
    out[k] = deepClean(v);
  }
  return out;
}

/** Drops repeater rows whose listed fields are all blank (an "Add question"
 * click that was never filled in used to be saved as an empty row). */
export function pruneRows(rows, keys) {
  return (rows ?? []).filter((row) => keys.some((k) => String(row?.[k] ?? '').trim() !== ''));
}

const norm = (v) => (v === undefined || v === '' ? null : v);
const sameValue = (a, b) => JSON.stringify(norm(a) ?? null) === JSON.stringify(norm(b) ?? null);

export function toMillis(ts) {
  if (!ts) return null;
  if (typeof ts.toMillis === 'function') return ts.toMillis();
  const d = new Date(ts).getTime();
  return Number.isNaN(d) ? null : d;
}

/** Newest-updated first; docs without updatedAt sort last. Done client-side
 * so a legacy doc missing the field still shows up (Firestore's orderBy()
 * silently drops docs that lack the ordered field). */
function byUpdatedDesc(a, b) {
  return (toMillis(b.updatedAt) ?? 0) - (toMillis(a.updatedAt) ?? 0);
}

/**
 * Generic CRUD wrapper around a Firestore collection - used by the admin
 * Songs and Artists screens; each screen's form owns its own field list.
 *
 * NOTE: the original, hand-written songs/artists still live in static files
 * (src/data/...) and are untouched by this. Anything saved here is merged in
 * on top for search and for /lyrics/:slug and /artist/:slug - see
 * src/lib/publicSongsCache.js and publicArtistsCache.js.
 */
export function makeAdminCollection(name) {
  const col = collection(db, name);

  const api = {
    /** All documents, newest-updated first. */
    async list() {
      const snap = await getDocs(col);
      return snap.docs.map((d) => ({ id: d.id, ...d.data() })).sort(byUpdatedDesc);
    },

    async get(id) {
      const snap = await getDoc(doc(db, name, id));
      return snap.exists() ? { id: snap.id, ...snap.data() } : null;
    },

    async exists(id) {
      return (await getDoc(doc(db, name, id))).exists();
    },

    /** Creates a new doc. If `id` is given (e.g. a slug) it's used as the
     * document id so the record is reachable by slug. Throws if a doc with
     * that id already exists instead of silently overwriting it. */
    async create(data, id) {
      const payload = {
        ...cleanPayload(data),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      };
      // Songs carry a live view counter; always start it at 0 so the
      // Firestore rule that only allows "+1" has a number to build on.
      if (name === 'songs') payload.views = 0;
      let newId;
      if (id) {
        const ref = doc(db, name, id);
        if ((await getDoc(ref)).exists()) {
          throw new Error(`"${id}" already exists - pick a different slug.`);
        }
        await setDoc(ref, payload);
        newId = id;
      } else {
        newId = (await addDoc(col, payload)).id;
      }
      logAuditEvent('create', name, newId, labelFor(data));
      refreshPublicCaches();
      return newId;
    },

    /**
     * Updates only the fields that actually changed. `views` is never
     * written from the admin (it's a live counter bumped by visitors - the
     * old form re-saved a stale copy and wiped out recent views).
     *
     * `options.baseUpdatedAt` (ms) enables an edit-conflict check: if
     * someone else saved this record after the form was opened, the save is
     * refused rather than silently overwriting their change.
     *
     * Resolves to `{ changed: string[] }` (empty = nothing to save).
     */
    async update(id, data, options = {}) {
      const ref = doc(db, name, id);
      const prevSnap = await getDoc(ref);
      if (!prevSnap.exists()) {
        throw new Error('This record no longer exists - it was probably deleted by someone else.');
      }
      const prev = prevSnap.data();

      if (options.baseUpdatedAt != null) {
        const current = toMillis(prev.updatedAt);
        if (current != null && current !== options.baseUpdatedAt) {
          throw new Error(
            'Someone else saved this record after you opened it. Reload the page to get their changes, then re-apply yours.',
          );
        }
      }

      const payload = cleanPayload(data);
      delete payload.views;
      const changed = Object.keys(payload).filter((k) => !sameValue(prev[k], payload[k]));
      if (changed.length === 0) return { changed: [] };

      const patch = {};
      changed.forEach((k) => {
        patch[k] = payload[k];
      });
      await updateDoc(ref, { ...patch, updatedAt: serverTimestamp() });
      logAuditEvent('update', name, id, labelFor(payload) || labelFor(prev), changed);
      if (!options.skipRefresh) refreshPublicCaches(); // bulk callers (GeniusBulkFill) refresh once at the end
      return { changed };
    },

    async remove(id) {
      const ref = doc(db, name, id);
      const existing = await getDoc(ref);
      await deleteDoc(ref);
      logAuditEvent('delete', name, id, existing.exists() ? labelFor(existing.data()) : null);
      refreshPublicCaches();
      // A song's audio goes with it, but only once the doc is gone and no other song uses the file.
      return { warning: name === 'songs' ? await deleteReplacedAudio(existing.data()?.audioSrc) : '' };
    },

    /** Sets `status` ('published' | 'draft') on many docs at once - one batched
     * write, one audit entry and one index rebuild instead of N of each. */
    async bulkSetStatus(ids, status) {
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        ids.slice(i, i + 400).forEach((id) => batch.update(doc(db, name, id), { status, updatedAt: serverTimestamp() }));
        await batch.commit();
      }
      logAuditEvent('update', name, '(bulk)', `${ids.length} ${name}`, ['status']);
      refreshPublicCaches();
    },

    /** Deletes many docs at once (batched, one audit entry, one index rebuild). */
    async bulkRemove(ids) {
      // Read the audio URLs while the docs still exist.
      const audioUrls = new Set();
      if (name === 'songs') {
        for (let i = 0; i < ids.length; i += 100) {
          const snaps = await Promise.all(ids.slice(i, i + 100).map((id) => getDoc(doc(db, name, id))));
          snaps.forEach((snap) => {
            const url = snap.data()?.audioSrc;
            if (url) audioUrls.add(url);
          });
        }
      }
      for (let i = 0; i < ids.length; i += 400) {
        const batch = writeBatch(db);
        ids.slice(i, i + 400).forEach((id) => batch.delete(doc(db, name, id)));
        await batch.commit();
      }
      logAuditEvent('delete', name, '(bulk)', `${ids.length} ${name}`);
      refreshPublicCaches();
      let warning = '';
      for (const url of audioUrls) warning = (await deleteReplacedAudio(url)) || warning;
      return { warning };
    },

    /** Clones a song/artist as a new DRAFT with a free "-copy" slug (views
     * reset to 0). Resolves to the new id. */
    async duplicate(id) {
      const src = await api.get(id);
      if (!src) throw new Error('This record no longer exists.');
      let newId = `${id}-copy`;
      for (let n = 2; await api.exists(newId); n += 1) {
        if (n > 20) throw new Error('Too many copies already - rename one first.');
        newId = `${id}-copy-${n}`;
      }
      const titleField = name === 'songs' ? 'songTitle' : 'displayName';
      const data = { ...src, status: 'draft', [titleField]: `${src[titleField] || id} (copy)` };
      delete data.id;
      delete data.views;
      await api.create(data, newId);
      return newId;
    },
  };
  return api;
}

export const songsAdmin = makeAdminCollection('songs');

const baseArtistsAdmin = makeAdminCollection('artists');

/** Every song that belongs to an artist - matched by `artistSlug` (the
 * reliable link) and, for older songs saved before that field existed, by
 * exact `artistName`. De-duplicated, newest-updated first. */
export async function songsForArtist(slug, displayName) {
  const queries = [getDocs(query(collection(db, 'songs'), where('artistSlug', '==', slug)))];
  if (displayName) {
    queries.push(getDocs(query(collection(db, 'songs'), where('artistName', '==', displayName))));
  }
  const snaps = await Promise.all(queries);
  const byId = new Map();
  snaps.forEach((snap) => snap.docs.forEach((d) => byId.set(d.id, { id: d.id, ...d.data() })));
  return [...byId.values()].sort(byUpdatedDesc);
}

/** Renames `artistName` (and links `artistSlug`) on every song of an artist
 * after their display name changed, so the "Popular Songs" lookup and the
 * song pages don't go stale. Chunked to stay under Firestore's 500-write
 * batch limit. */
async function cascadeArtistRename(slug, oldName, newName) {
  const songs = await songsForArtist(slug, oldName);
  for (let i = 0; i < songs.length; i += 400) {
    const batch = writeBatch(db);
    songs.slice(i, i + 400).forEach((s) => {
      batch.update(doc(db, 'songs', s.id), { artistName: newName, artistSlug: slug });
    });
    await batch.commit();
  }
  return songs.length;
}

export const artistsAdmin = {
  ...baseArtistsAdmin,
  async update(id, data, options) {
    const prev = await baseArtistsAdmin.get(id);
    const result = await baseArtistsAdmin.update(id, data, options);
    const newName = String(data?.displayName ?? '').trim();
    if (prev?.displayName && newName && prev.displayName !== newName) {
      try {
        const count = await cascadeArtistRename(id, prev.displayName, newName);
        refreshPublicCaches();
        return { ...result, renamedSongs: count };
      } catch {
        return { ...result, renamedSongs: 0, cascadeFailed: true };
      }
    }
    return result;
  },
};

/** Removes a song's previous audio from Vercel Blob. Call ONLY after the song doc was deleted, or
 * saved with a different (or empty) audioSrc. A file another song still points to ("Duplicate" copies the URL) is
 * kept. Never throws: resolves to '' or a soft warning for the form. */
export async function deleteReplacedAudio(url) {
  const warning = await deleteUnusedSongFile(url, 'audioSrc');
  return warning ? 'The old audio file could not be removed from Blob (see console).' : '';
}

/** Deletes a Blob file unless some song still has it in `field` ('audioSrc' | 'coverSrc'). Also the
 * rollback for a file uploaded during a save that then failed. Never throws: '' or a warning. */
export async function deleteUnusedSongFile(url, field) {
  if (!url || !/^https:\/\/[^/]+\.public\.blob\.vercel-storage\.com\//i.test(url)) return '';
  try {
    const inUse = await getDocs(query(collection(db, 'songs'), where(field, '==', url)));
    if (!inUse.empty) return '';
    const token = await auth.currentUser?.getIdToken();
    const res = await fetch('/api/blob-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ url }),
    });
    if (!res.ok) throw new Error((await res.json().catch(() => ({}))).error || `HTTP ${res.status}`);
    return '';
  } catch (error) {
    console.warn('[admin] could not delete the Blob file:', url, error);
    return `The file could not be removed from Blob: ${url}`;
  }
}

// ---- Countries (name + flag image on Vercel Blob) --------------------------

const baseCountriesAdmin = makeAdminCollection('countries');

/** Deletes a flag image from Vercel Blob - but only ones uploaded through the
 * admin (under /countries/flags/), never the pre-existing images/Flag/*
 * files that built-in countries and hand-written artist pages still use. */
async function deleteUploadedFlag(url) {
  if (!url || !url.includes('/countries/flags/')) return;
  try {
    const token = await auth.currentUser?.getIdToken();
    await fetch('/api/blob-delete', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
      body: JSON.stringify({ url }),
    });
  } catch {
    // An orphaned image is harmless; never block the admin action on it.
  }
}

export const countriesAdmin = {
  ...baseCountriesAdmin,

  /** Renaming a country or swapping its flag also updates every artist that
   * uses it (artists store the country name + flag URL on their own doc). */
  async update(id, data, options) {
    const prev = await baseCountriesAdmin.get(id);
    const result = await baseCountriesAdmin.update(id, data, options);
    const name = String(data?.name ?? '').trim();
    const flag = String(data?.flag ?? '').trim();
    if (prev && (prev.name !== name || (prev.flag || '') !== flag)) {
      try {
        const snap = await getDocs(query(collection(db, 'artists'), where('country', '==', prev.name)));
        for (let i = 0; i < snap.docs.length; i += 400) {
          const batch = writeBatch(db);
          snap.docs.slice(i, i + 400).forEach((d) => batch.update(d.ref, { country: name, countryFlag: flag }));
          await batch.commit();
        }
        result.updatedArtists = snap.size;
      } catch {
        result.cascadeFailed = true;
      }
      if (prev.flag && prev.flag !== flag) deleteUploadedFlag(prev.flag);
    }
    return result;
  },

  async remove(id) {
    const prev = await baseCountriesAdmin.get(id);
    await baseCountriesAdmin.remove(id);
    if (prev?.flag) deleteUploadedFlag(prev.flag);
  },
};

// ---- Backup ---------------------------------------------------------------

/** Everything the admin manages, as one JSON-serialisable object (Firestore
 * timestamps become ISO strings) - the "Download backup" button on the
 * dashboard saves this to a file. */
export async function exportBackup() {
  const [songs, artists, countries] = await Promise.all([songsAdmin.list(), artistsAdmin.list(), countriesAdmin.list()]);
  const clean = (list) =>
    list.map((item) =>
      JSON.parse(JSON.stringify(item, (_k, v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v))),
    );
  return { exportedAt: new Date().toISOString(), songs: clean(songs), artists: clean(artists), countries: clean(countries) };
}

// ---- Bulk import ------------------------------------------------------------

/**
 * Writes a validated import plan (see lib/adminImport.js): `create` rows become
 * new docs (views start at 0), `update` rows are merged into the existing doc
 * (only the fields present in the file; views/createdAt untouched). 400 writes
 * per batch, a single audit entry and a single index rebuild for the lot.
 *
 * @param {'songs'|'artists'} kind
 * @param {{action: 'create'|'update', slug: string, data: object}[]} plan
 * @param {(done: number, total: number) => void} [onProgress]
 */
export async function commitImport(kind, plan, onProgress) {
  const todo = plan.filter((p) => p.action === 'create' || p.action === 'update');
  let done = 0;
  for (let i = 0; i < todo.length; i += 400) {
    const batch = writeBatch(db);
    todo.slice(i, i + 400).forEach((p) => {
      const ref = doc(db, kind, p.slug);
      if (p.action === 'create') {
        batch.set(ref, {
          ...cleanPayload(p.data),
          ...(kind === 'songs' ? { views: 0 } : {}),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      } else {
        batch.set(ref, { ...cleanPayload(p.data), updatedAt: serverTimestamp() }, { merge: true });
      }
    });
    await batch.commit();
    done += Math.min(400, todo.length - i);
    onProgress?.(done, todo.length);
  }
  const created = todo.filter((p) => p.action === 'create').length;
  const updated = todo.length - created;
  logAuditEvent('create', kind, '(import)', `${created} new, ${updated} updated`, ['import']);
  refreshPublicCaches();
  return { created, updated };
}
