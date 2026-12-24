import { collection, doc, getDoc, getDocs, limit, query, serverTimestamp, setDoc, where } from 'firebase/firestore';
import { db } from '@/firebase';
import { songs as staticSongs } from '@/data/songs';
import { ALL_ARTISTS } from '@/data/recommendedArtists';
import { GENRES } from '@/data/genres';
import { usePublicSongsStore } from '@/lib/publicSongsCache';
import { usePublicArtistsStore } from '@/lib/publicArtistsCache';
import { slugify } from '@/lib/slug';
import { hybridScores, summarizeTaste, usableEventCount } from '@/utils/recommendationEngine';

/**
 * UI-side glue for utils/recommendationEngine.js (judo03's pure core - not edited here):
 *  - builds the catalogue the engine ranks (built-in songs + published admin songs),
 *  - reads this account's `users/{uid}.taste` (Cold-Start choices) and its own `listening_history`,
 *  - turns the engine's scores into the "You may also like" list on /lyrics/:slug.
 *
 * Why no item-based CF here: it needs every user's history, which Firestore rules (rightly) keep
 * private to its owner. So the client runs Content-Based + popularity + seeds; the CF half of the
 * engine stays for the offline evaluation (scripts/).
 */

const HISTORY_LIMIT = 500; // `where userId ==` + limit: no composite index needed
const PROFILE_TTL_MS = 120_000;
const SAME_ARTIST_BOOST = 0.3; // engine scores are 0..1; keeps "same artist" on top of the page you are reading
const SEEDS_PER_GENRE = 6;

// ---- Catalogue ------------------------------------------------------------------------------

/** First credited artist, slugified: "The Weeknd, JENNIE" -> "the-weeknd". Used as the engine's artistId. */
export function artistKey(name) {
  return slugify(String(name ?? '').split(/,|&|\bfeat\.?\b|\bft\.?\b|\bwith\b/i)[0]);
}

const VIEW_UNITS = { K: 1e3, M: 1e6, B: 1e9 };
function parseViews(v) {
  if (typeof v === 'number') return v;
  const m = /^([\d.]+)\s*([KMB])?$/i.exec(String(v ?? '').trim());
  return m ? parseFloat(m[1]) * (VIEW_UNITS[(m[2] ?? '').toUpperCase()] ?? 1) : 0;
}

/** Artists the picker (and genre seeds) can offer: built-in + published admin artists, one per name. */
export function listPickerArtists(adminArtists = usePublicArtistsStore.getState().artists) {
  const byKey = new Map();
  for (const a of ALL_ARTISTS) byKey.set(artistKey(a.name), { key: artistKey(a.name), name: a.name, img: a.img, genre: a.genre ?? '' });
  for (const a of adminArtists) {
    const key = artistKey(a.name);
    if (key && !byKey.has(key)) byKey.set(key, { key, name: a.name, img: a.img, genre: a.genre ?? '' });
  }
  return [...byKey.values()].filter((a) => a.key && a.name);
}

/** Genres worth showing: the ones the catalogue really has, most common first; the shared taxonomy if it has few. */
export function listPickerGenres(artists, adminSongs = usePublicSongsStore.getState().songs) {
  const count = new Map();
  const bump = (g) => {
    const v = String(g ?? '').trim();
    if (v) count.set(v, (count.get(v) ?? 0) + 1);
  };
  artists.forEach((a) => bump(a.genre));
  adminSongs.forEach((s) => bump(s.genre));
  const present = [...count.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).map(([g]) => g);
  const out = present.slice(0, 16);
  for (const g of GENRES) {
    if (out.length >= 10) break;
    if (!out.includes(g)) out.push(g);
  }
  return out;
}

/** Engine-shaped songs: { id, artistId, artistName, genres[] } plus what the UI needs to render a card. */
export function buildCatalogue() {
  const artistGenre = new Map(listPickerArtists().map((a) => [a.key, a.genre]));
  const byId = new Map();
  const add = (id, title, artistName, genre, coverSrc, views) => {
    if (!id || byId.has(id)) return;
    const artistId = artistKey(artistName);
    const g = genre || artistGenre.get(artistId) || '';
    byId.set(id, { id, title, artistName, artistId, genres: g ? [g] : [], coverSrc, link: `/lyrics/${id}`, views });
  };
  for (const s of staticSongs) {
    const m = /^\/lyrics\/([^/?#]+)/.exec(s.link ?? ''); // entries with link '#' have no page to open
    if (m) add(m[1], s.title, s.artist, '', s.imgSrc, parseViews(s.views));
  }
  for (const s of usePublicSongsStore.getState().songs) add(s.slug, s.songTitle, s.artistName, s.genre, s.coverSrc, s.rawViews || 0);
  return [...byId.values()];
}

// ---- Profile: taste + history ----------------------------------------------------------------

const profileCache = new Map(); // uid -> { at, taste, events }

async function loadProfile(uid) {
  const hit = profileCache.get(uid);
  if (hit && Date.now() - hit.at < PROFILE_TTL_MS) return hit;
  const [userSnap, histSnap] = await Promise.all([
    getDoc(doc(db, 'users', uid)).catch(() => null),
    getDocs(query(collection(db, 'listening_history'), where('userId', '==', uid), limit(HISTORY_LIMIT))).catch(() => null),
  ]);
  const profile = {
    at: Date.now(),
    taste: userSnap?.exists() ? (userSnap.data().taste ?? null) : null,
    events: histSnap ? histSnap.docs.map((d) => d.data()) : [],
  };
  profileCache.set(uid, profile);
  return profile;
}

/** True only for an account that has neither chosen a taste (or skipped) nor ever listened. Throws if Firestore can't be read. */
export async function shouldPromptTaste(uid) {
  const userSnap = await getDoc(doc(db, 'users', uid));
  if (userSnap.exists() && userSnap.data().taste) return false;
  const hist = await getDocs(query(collection(db, 'listening_history'), where('userId', '==', uid), limit(1)));
  return hist.empty;
}

/** Stores the Cold-Start choice on users/{uid} (owner-writable by firestore.rules). `skipped` = never ask again. */
export async function saveTaste(uid, { artists = [], genres = [], skipped = false } = {}) {
  await setDoc(
    doc(db, 'users', uid),
    { taste: { artists: artists.slice(0, 30), genres: genres.slice(0, 30), skipped: Boolean(skipped), version: 1, updatedAt: serverTimestamp() } },
    { merge: true },
  );
  profileCache.delete(uid);
}

/** Genre choices -> the artists of that genre, so the engine's `seedArtists` can carry them (it has no genre seed). */
function expandSeeds(taste) {
  const seeds = new Set(taste.artists);
  if (taste.genres.length) {
    const wanted = taste.genres.map((g) => g.toLowerCase());
    for (const g of wanted) {
      listPickerArtists()
        .filter((a) => a.genre.toLowerCase() === g)
        .slice(0, SEEDS_PER_GENRE)
        .forEach((a) => seeds.add(a.key));
    }
  }
  return [...seeds];
}

// ---- "Gu phòng": the summary a signed-in member shares with a /party room -----------------------

/** Artist / genre weights only (see summarizeTaste) - the listening history itself never leaves. */
export async function getTasteSummary(uid) {
  if (!uid) return null;
  await Promise.all([usePublicSongsStore.getState().loadAll(), usePublicArtistsStore.getState().loadAll()]);
  const { taste, events } = await loadProfile(uid);
  const picked = taste && !taste.skipped ? taste : null;
  return summarizeTaste({ events, songs: buildCatalogue(), seedArtists: picked?.artists ?? [], seedGenres: picked?.genres ?? [] });
}

// ---- "You may also like" ---------------------------------------------------------------------

/**
 * Personalised list for /lyrics/:slug, or null when there is nothing personal to go on (the page then keeps
 * its same-artist / same-genre list). Needs a real account; never includes the song being read.
 * @returns {Promise<Array<{link, img, title, artist}> | null>}
 */
export async function getPersonalRecommendations({ uid, slug, artistName, max = 5 }) {
  if (!uid) return null;
  await Promise.all([usePublicSongsStore.getState().loadAll(), usePublicArtistsStore.getState().loadAll()]);
  const { taste, events } = await loadProfile(uid);

  const picked = taste && !taste.skipped ? { artists: taste.artists ?? [], genres: taste.genres ?? [] } : { artists: [], genres: [] };
  if (usableEventCount(events) === 0 && picked.artists.length + picked.genres.length === 0) return null;

  const songs = buildCatalogue();
  if (songs.length < 2) return null;
  const popularity = new Map(songs.map((s) => [s.id, s.views]));
  const { scores } = hybridScores({ events, songs, popularity, seedArtists: expandSeeds(picked) });
  if (![...scores.values()].some((v) => v > 0)) return null; // history exists but none of it maps to this catalogue

  const here = artistKey(artistName);
  return songs
    .filter((s) => s.id !== slug)
    .map((s) => ({ s, score: (scores.get(s.id) ?? 0) + (here && s.artistId === here ? SAME_ARTIST_BOOST : 0) }))
    .sort((a, b) => b.score - a.score || (a.s.id < b.s.id ? -1 : 1))
    .slice(0, max)
    .map(({ s }) => ({ link: s.link, img: s.coverSrc, title: s.title, artist: s.artistName }));
}
