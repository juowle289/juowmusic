import { collection, doc, getDoc, getDocs, increment, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { create } from 'zustand';
import { db } from '@/firebase';
import { escapeHtml, textToParagraphs } from '@/lib/escapeHtml';
import { lyricsToHtml } from '@/lib/lyricText';
import { slugify, STATIC_SONG_SLUGS } from '@/lib/slug';

const viewsFormatter = new Intl.NumberFormat(undefined, { notation: 'compact', maximumFractionDigits: 1 });
/** 1234567 -> "1.2M", matching the "270M Views" style the static songs use. */
function formatViews(n) {
  return typeof n === 'number' ? viewsFormatter.format(n) : '';
}

/** Songs saved before the Draft/Published switch existed have no `status` -
 * they count as published. */
export function isPublished(data) {
  return (data?.status ?? 'published') !== 'draft';
}

/**
 * Bridges the admin's Firestore `songs` collection into the public site,
 * which otherwise only knows about the hand-written files under src/data/
 * (songs.js for search, src/data/lyrics/*.json for /lyrics/:slug). Those
 * static files still hold the original, richly-styled songs; this layer
 * just adds whatever an admin has created on top, so new songs are
 * searchable and playable without rewriting the original content pipeline.
 */

// ---- Search index (src/data/songs.js merges this in) ----------------------

let inflight = null;

const tsMillis = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0);

/** Builds the public index from the song/artist collections (published items
 * only, no lyrics). Needs permission to list those collections - i.e. an
 * admin (current rules), or anyone while the old open-read rules are still
 * deployed. */
export async function buildPublicIndex() {
  const [songSnap, artistSnap] = await Promise.all([getDocs(collection(db, 'songs')), getDocs(collection(db, 'artists'))]);
  return buildPublicIndexFrom(songSnap, artistSnap);
}

/** The same index, from already-fetched collection snapshots (so the admin can
 * build the public and admin indexes from a single read). */
export function buildPublicIndexFrom(songSnap, artistSnap) {
  const songs = songSnap.docs
    .filter((d) => isPublished(d.data()))
    .map((d) => {
      const x = d.data();
      return {
        id: d.id,
        t: x.songTitle || '',
        a: x.artistName || '',
        as: x.artistSlug || '',
        g: x.genre || '',
        c: x.coverSrc || '',
        v: typeof x.views === 'number' ? x.views : 0,
        r: x.releaseDate || '',
        u: tsMillis(x.updatedAt),
        p: x.audioSrc ? 1 : 0,
        au: x.audioSrc || '',
      };
    });
  const artists = artistSnap.docs
    .filter((d) => isPublished(d.data()))
    .map((d) => {
      const x = d.data();
      return { id: d.id, n: x.displayName || '', g: x.genre || '', av: x.avatarImg || '', fl: x.countryFlag || '', co: x.country || '' };
    });
  return { songs, artists };
}

/** Reads the one-document public index (`meta/publicIndex`) - cheap, and the
 * only list visitors may read. Self-healing: if the index doesn't exist yet
 * (first deploy, or an admin save happened before the new rules were
 * published) it is built from the collections when this browser is allowed
 * to read them, and written back when it's an admin - so admin-created songs
 * never stay invisible just because nobody pressed "Rebuild". */
export async function fetchPublicIndex() {
  try {
    const snap = await getDoc(doc(db, 'meta', 'publicIndex'));
    if (snap.exists()) {
      const data = snap.data();
      return { songs: data.songs ?? [], artists: data.artists ?? [] };
    }
  } catch {
    // Index unreadable (old rules without a meta rule) - fall through to a scan.
  }
  try {
    const index = await buildPublicIndex();
    setDoc(doc(db, 'meta', 'publicIndex'), { ...index, updatedAt: serverTimestamp() }).catch(() => {
      // Only admins may write it - everyone else just uses the in-memory copy.
    });
    return index;
  } catch {
    return { songs: [], artists: [] };
  }
}

export const usePublicSongsStore = create((set, get) => ({
  songs: [],
  loaded: false,
  fetchedAt: 0,

  async loadAll() {
    if (get().loaded) return;
    // Several callers can ask at once (AppLayout, LyricPage...) - share one request.
    if (inflight) return inflight;
    inflight = (async () => {
      try {
        const index = await fetchPublicIndex();
        const songs = index.songs.map((x) => ({
          // Search-result shape (src/data/songs.js's searchAll merges this in):
          imgSrc: x.c,
          title: x.t,
          artist: x.a,
          views: formatViews(x.v),
          link: `/lyrics/${x.id}`,
          // Same fields, named the way src/data/playableTracks.js's
          // tracksBySlug is - so ProfilePage's listening-history stats and
          // the liked-songs list can look a song up here too.
          slug: x.id,
          songTitle: x.t,
          artistName: x.a,
          coverSrc: x.c,
          // Used for "You may also like", Popular Songs and New arrivals.
          artistSlug: x.as ?? '',
          genre: x.g ?? '',
          rawViews: x.v ?? 0,
          releaseDate: x.r ?? '',
          updatedAt: x.u ?? 0,
          audioSrc: x.au ?? '',
        }));
        set({ songs, loaded: true, fetchedAt: Date.now() });
      } catch {
        // No Firestore / offline / rules not published yet - search just
        // falls back to the static list, nothing crashes.
        set({ loaded: true });
      } finally {
        inflight = null;
      }
    })();
    return inflight;
  },

  /** Forces a reload (used after an admin saves/deletes a song). */
  async refresh() {
    set({ loaded: false });
    return get().loadAll();
  },

  /** Reload only if the copy is older than `maxAgeMs` - one cheap document read.
   * Search calls this when a query finds nothing, so a song added after this tab
   * loaded (or while the index was being rebuilt) shows up without a page reload. */
  async refreshIfStale(maxAgeMs = 45_000) {
    if (Date.now() - get().fetchedAt < maxAgeMs) return;
    return get().refresh();
  },
}));

const DEFAULT_VINYL = 'https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com/images/Collections/vinylMusicDisk.jpg';

/** Playable tracks (with audio) for every published admin-created song in the
 * public index - what the player queue merges in next to the static catalogue. */
export function getAdminPlayableTracks() {
  return usePublicSongsStore
    .getState()
    .songs.filter((s) => s.audioSrc)
    .map((s) => ({
      slug: s.slug,
      songTitle: s.songTitle,
      artistName: s.artistName,
      coverSrc: s.coverSrc,
      audioSrc: s.audioSrc,
      vinylDiskSrc: DEFAULT_VINYL,
    }));
}

/** { slug: {slug, songTitle, artistName, coverSrc} } for every Firestore
 * song currently cached - lets anything that already has a `tracksBySlug`
 * fallback (like ProfilePage's listening-history stats) fall back to this
 * too, for songs outside the static catalogue. */
export function getFirestoreTracksBySlug() {
  const map = {};
  for (const s of usePublicSongsStore.getState().songs) map[s.slug] = s;
  return map;
}

const trackCache = new Map();

/** Playable track (title, artist, cover, audio) for any song slug that isn't
 * in the static catalogue, read straight from its own document - a single
 * `get`, allowed for every published song, so it works even when the search
 * index is missing or out of date. Cached; null if the song is gone/draft. */
export async function resolveFirestoreTrack(slug) {
  if (trackCache.has(slug)) return trackCache.get(slug);
  const data = await fetchFirestoreSong(slug);
  const track = data
    ? {
        slug,
        songTitle: data.songTitle ?? '',
        artistName: data.artistName ?? '',
        coverSrc: data.coverSrc ?? '',
        audioSrc: data.audioSrc ?? '',
        // A YouTube-imported song has no MP3: the listening party plays the video instead (lib/partySong.js).
        sourceType: data.sourceType ?? '',
        videoId: data.videoId ?? '',
        durationSec: Number(data.durationSec) || 0,
        vinylDiskSrc: 'https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com/images/Collections/vinylMusicDisk.jpg',
      }
    : null;
  trackCache.set(slug, track);
  return track;
}

/** Up to `max` other published songs by the same artist first, then the
 * same genre, most-viewed first - the "You may also like" column. Waits for
 * the song cache to be loaded. */
export async function getRecommendedSongs(slug, data, max = 5) {
  await usePublicSongsStore.getState().loadAll();
  const pool = usePublicSongsStore.getState().songs.filter((s) => s.slug !== slug);
  const sameArtist = (s) =>
    (data.artistSlug && s.artistSlug === data.artistSlug) ||
    (data.artistName && s.artistName === data.artistName);
  const sameGenre = (s) => data.genre && s.genre === data.genre;
  const byViews = (a, b) => b.rawViews - a.rawViews;

  const picked = [
    ...pool.filter(sameArtist).sort(byViews),
    ...pool.filter((s) => !sameArtist(s) && sameGenre(s)).sort(byViews),
  ].slice(0, max);

  return picked.map((s) => ({ link: s.link, img: s.coverSrc, title: s.songTitle, artist: s.artistName }));
}

// ---- Single-song lookup for LyricPage --------------------------------------

/** Returns the raw song doc, or null if missing - or still a draft. Drafts
 * are now enforced by firestore.rules (only admins can read them), so the
 * admin's "Preview" link (?preview=1) works for admins and nobody else. */
export async function fetchFirestoreSong(slug, { allowDraft = false } = {}) {
  try {
    const snap = await getDoc(doc(db, 'songs', slug));
    if (!snap.exists()) return null;
    const data = snap.data();
    if (!allowDraft && !isPublished(data)) return null;
    return data;
  } catch {
    return null;
  }
}

/**
 * Bumps a song's real view count by 1 - fire-and-forget. Counted at most
 * once per browser session per song (a refresh or back/forward no longer
 * inflates it). Firestore rules only let a non-admin bump `views`, and only
 * by exactly +1 - see firestore.rules.
 */
export function incrementSongViews(slug) {
  const key = `juow:viewed:${slug}`;
  try {
    if (sessionStorage.getItem(key)) return;
    sessionStorage.setItem(key, '1');
  } catch {
    // sessionStorage unavailable (private mode...) - just count it.
  }
  updateDoc(doc(db, 'songs', slug), { views: increment(1) }).catch(() => {
    // Not worth surfacing to the visitor - the page itself already loaded fine.
  });
}

/** Builds the same shape LyricPage.jsx reads off its static SONGS[slug]
 * entries, from an admin-created Firestore song doc. Every value typed in
 * the admin is HTML-escaped here because LyricPage injects these strings
 * with dangerouslySetInnerHTML. */
export function adaptFirestoreSong(slug, data, recommended = []) {
  const artist = escapeHtml(data.artistName ?? '');
  const artistHtml = data.artistSlug
    ? `<a href="/artist/${encodeURIComponent(data.artistSlug)}">${artist}</a>`
    : `<span>${artist}</span>`;
  const genreHtml = data.genre ? ` • ${escapeHtml(data.genre)}` : '';

  return {
    slug,
    docTitle: `${data.artistName ?? ''} - ${data.songTitle ?? ''} Lyrics`.trim(),
    songTitle: data.songTitle ?? '',
    artistName: data.artistName ?? '',
    coverSrc: data.coverSrc ?? '',
    audioSrc: data.audioSrc ?? '',
    sourceType: data.sourceType ?? '',
    videoId: data.videoId ?? '',
    durationSec: Number(data.durationSec) || 0,
    customStyle: '',
    songMetaHtml: `${artistHtml}${genreHtml}`,
    producerHtml: data.producers ? `Producer<br/>\n${escapeHtml(data.producers)}` : '',
    metaHtml: [
      data.releaseDate ? `<p><i class="fa-regular fa-calendar"></i> ${escapeHtml(data.releaseDate)}</p>` : '',
      // `views` is a real, auto-incrementing number (see incrementSongViews).
      formatViews(data.views) ? `<p><i class="fa-regular fa-eye"></i> ${formatViews(data.views)} Views</p>` : '',
    ].join('\n'),
    tinyAboutHtml: escapeHtml(data.description ?? ''),
    aboutHtml: textToParagraphs(data.description),
    lyricHtml: lyricsToHtml(data.lyrics),
    qa: (data.qa ?? [])
      .filter((q) => q.question)
      .map((q) => ({
        question: q.question,
        answerHtml: textToParagraphs(q.answer),
      })),
    recommended,
    isDraft: !isPublished(data),
    lineTimestamps: Array.isArray(data.lineTimestamps) ? data.lineTimestamps : null,
  };
}

// ---- Search fallback: look a song up directly --------------------------------

const probed = new Map(); // slug -> { at, entry|null }

/** Same search-result shape the public index produces, from a song document. */
function entryFromDoc(slug, x) {
  return {
    imgSrc: x.coverSrc ?? '',
    title: x.songTitle ?? '',
    artist: x.artistName ?? '',
    views: formatViews(x.views),
    link: `/lyrics/${slug}`,
    slug,
    songTitle: x.songTitle ?? '',
    artistName: x.artistName ?? '',
    coverSrc: x.coverSrc ?? '',
    artistSlug: x.artistSlug ?? '',
    genre: x.genre ?? '',
    rawViews: typeof x.views === 'number' ? x.views : 0,
    releaseDate: x.releaseDate ?? '',
    updatedAt: tsMillis(x.updatedAt),
    audioSrc: x.audioSrc ?? '',
  };
}

/**
 * Search normally reads the one-document public index. If that index is out of date (a song
 * was added after it was last rebuilt, or the rebuild failed) a brand-new song is invisible
 * to search even though /lyrics/<slug> opens it - that page reads the song's own document.
 * So when a query finds nothing, try what the song's slug would be (a song's id IS the slug
 * of its title) and read that document directly. One cheap `get`, allowed for every
 * published song; a hit is added to the in-memory list so it is found from then on.
 */
export async function probeSongBySlug(text) {
  const slug = slugify(text);
  if (slug.length < 3 || STATIC_SONG_SLUGS.has(slug)) return null;
  if (usePublicSongsStore.getState().songs.some((s) => s.slug === slug)) return null;
  const seen = probed.get(slug);
  if (seen && (seen.entry || Date.now() - seen.at < 60_000)) return seen.entry;
  const data = await fetchFirestoreSong(slug);
  const entry = data ? entryFromDoc(slug, data) : null;
  probed.set(slug, { at: Date.now(), entry });
  if (entry) usePublicSongsStore.setState((st) => (st.songs.some((x) => x.slug === slug) ? st : { songs: [...st.songs, entry] }));
  return entry;
}
