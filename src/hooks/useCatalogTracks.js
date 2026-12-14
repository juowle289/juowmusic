import { useMemo } from 'react';
import { playableTracks } from '@/data/playableTracks';
import { usePublicSongsStore } from '@/lib/publicSongsCache';

/** Every song in the catalogue that can be played: the built-in ones plus those an admin added. */
export default function useCatalogTracks() {
  const adminSongs = usePublicSongsStore((s) => s.songs);
  return useMemo(
    () => [...playableTracks, ...adminSongs.filter((a) => a.audioSrc && !playableTracks.some((t) => t.slug === a.slug))],
    [adminSongs],
  );
}
