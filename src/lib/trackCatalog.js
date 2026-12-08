import { playableTracks } from '@/data/playableTracks';
import { getAdminPlayableTracks } from '@/lib/publicSongsCache';

/** Every song that can actually be played: the built-in tracks plus admin-created
 * songs that have audio. One entry per slug. */
export function getCatalog() {
  const seen = new Set();
  const out = [];
  for (const t of [...playableTracks, ...getAdminPlayableTracks()]) {
    if (t.audioSrc && !seen.has(t.slug)) {
      seen.add(t.slug);
      out.push(t);
    }
  }
  return out;
}

/** Title/artist substring search over the catalogue. */
export function searchCatalog(query, limit = 8) {
  const q = query.trim().toLowerCase();
  const all = getCatalog();
  if (!q) return all.slice(0, limit);
  return all.filter((t) => `${t.songTitle} ${t.artistName}`.toLowerCase().includes(q)).slice(0, limit);
}

export function shuffled(list) {
  const a = list.slice();
  for (let i = a.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

/** The small, serialisable shape stored in a party's `queue`. */
export const toQueueItem = (t) => ({
  slug: t.slug,
  songTitle: t.songTitle,
  artistName: t.artistName,
  coverSrc: t.coverSrc,
  audioSrc: t.audioSrc,
});
