import { useEffect, useMemo, useState } from 'react';
import { tracksBySlug } from '@/data/playableTracks';
import { resolveFirestoreTrack, usePublicSongsStore } from '@/lib/publicSongsCache';

/**
 * slug -> playable track (or null when the song no longer exists) for any
 * list of slugs: static songs come from the catalogue, admin-created ones
 * are read from their own Firestore doc. Used by the Liked-songs library and
 * the Profile listening stats so an admin song never silently disappears
 * just because the search index is missing or hasn't loaded yet.
 */
export default function useResolvedTracks(slugs) {
  const [fetched, setFetched] = useState({});
  const indexSongs = usePublicSongsStore((s) => s.songs);
  const key = slugs.join('|');

  useEffect(() => {
    const missing = slugs.filter((slug) => !tracksBySlug[slug] && !(slug in fetched));
    if (missing.length === 0) return undefined;
    let cancelled = false;
    Promise.all(missing.map((slug) => resolveFirestoreTrack(slug).then((track) => [slug, track]))).then((entries) => {
      if (!cancelled) setFetched((prev) => ({ ...prev, ...Object.fromEntries(entries) }));
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return useMemo(() => {
    const map = {};
    for (const slug of slugs) {
      // The index entry is only an instant stand-in (it has no audio URL);
      // the fetched document wins as soon as it arrives.
      map[slug] = tracksBySlug[slug] ?? fetched[slug] ?? indexSongs.find((s) => s.slug === slug) ?? null;
    }
    return map;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, fetched, indexSongs]);
}
