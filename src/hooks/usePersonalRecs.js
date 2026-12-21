import { useEffect, useState } from 'react';
import { useAuth } from '@/context/AuthContext';
import { getPersonalRecommendations } from '@/lib/personalRecs';

/**
 * Personalised "You may also like" for the song page. Returns null for guests, for accounts with no
 * listening history / taste yet, and while loading or on any error - so the caller simply keeps its
 * existing same-artist / popular list in all of those cases.
 */
export default function usePersonalRecs(song) {
  const { user } = useAuth();
  const [recs, setRecs] = useState(null);
  const uid = user?.uid;
  const slug = song?.slug;
  const artistName = song?.artistName;

  useEffect(() => {
    setRecs(null);
    if (!uid || !slug) return undefined;
    let cancelled = false;
    getPersonalRecommendations({ uid, slug, artistName })
      .then((list) => {
        if (!cancelled) setRecs(list);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [uid, slug, artistName]);

  return recs;
}
