import { artistKey, buildCatalogue } from '@/lib/personalRecs';
import { recommendForRoom } from '@/utils/recommendationEngine';

/**
 * Host side of "Gu phòng": picks the next songs from the playable catalogue using the taste
 * summaries of the members who are in the room right now (Least Misery, see the engine).
 *
 * @param {{ members: object[], tracks: object[], excludeSlugs: string[], count: number }} p
 *   `members` = presence docs (those without `taste`, e.g. guests, are not counted);
 *   `tracks` = playable songs ({ slug, artistName, ... }).
 * @returns {object[]} up to `count` of `tracks`; empty when nobody shared a taste (caller falls back).
 */
export function pickForRoom({ members, tracks, excludeSlugs, count }) {
  const shared = members.filter((m) => m.taste).map((m) => ({ userId: m.id, taste: m.taste }));
  if (!shared.length) return [];
  const meta = new Map(buildCatalogue().map((s) => [s.id, s]));
  const songs = tracks.map((t) => {
    const m = meta.get(t.slug);
    return { id: t.slug, artistId: m?.artistId || artistKey(t.artistName), genres: m?.genres ?? [] };
  });
  const popularity = new Map(tracks.map((t) => [t.slug, meta.get(t.slug)?.views || 0]));
  const bySlug = new Map(tracks.map((t) => [t.slug, t]));
  return recommendForRoom({ members: shared, songs, popularity, excludeSongIds: excludeSlugs }, count).map((r) => bySlug.get(r.songId));
}
