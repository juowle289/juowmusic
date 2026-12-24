import { useEffect, useMemo, useRef } from 'react';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { usePartyHostStore } from '@/lib/partyHostStore';
import { useLikesStore } from '@/stores/useLikesStore';
import useResolvedTracks from '@/hooks/useResolvedTracks';
import { usePublicSongsStore } from '@/lib/publicSongsCache';
import { getCatalog, shuffled } from '@/lib/trackCatalog';
import { isYouTubeSong } from '@/lib/partySong';
import { pickForRoom } from '@/lib/roomRecs';

const UPCOMING_MIN = 4; // always keep this many songs lined up after the current one
const RECENT_MEMORY = 5; // don't pick a random song that played in the last N
const ROOM_MEMORY = 30; // "Gu phòng" is deterministic, so it needs a longer memory not to repeat itself

/**
 * Host-only. Decides what plays NEXT by keeping the player's own queue
 * (`usePlayerStore.playlist`) arranged as
 *     [ current, ...host queue, ...autoplay songs ]
 * so the normal end-of-song / skip logic simply moves along it:
 *   1. songs the host queued ("Up next") always go first;
 *   2. then the autoplay mode: the host's COLLECTION looping in order (resuming
 *      after the current song when it belongs to it), RANDOM songs, or ROOM
 *      ("Gu phòng": songs matching the shared taste of `members`, random if none);
 *   3. any host action (play something else, queue a song, change the mode)
 *      re-arranges the queue straight away.
 * A song that has started is removed from the host queue.
 */
export default function usePartyConductor(active, members = []) {
  const queue = usePartyHostStore((s) => s.queue);
  const autoplay = usePartyHostStore((s) => s.autoplay);
  const currentSlug = usePlayerStore((s) => s.currentSong?.slug);
  const likedSlugs = useLikesStore((s) => s.likedSlugs);
  const resolved = useResolvedTracks(likedSlugs);
  const indexed = usePublicSongsStore((s) => s.songs);
  const fillerRef = useRef([]); // random songs already chosen (kept stable between rebuilds)
  const recentRef = useRef([]);
  const playedRef = useRef([]);
  const membersRef = useRef(members);
  membersRef.current = members;
  // Changes only when who-shares-what changes, not on every 20 s presence heartbeat.
  const tasteSig = useMemo(
    () => JSON.stringify(members.filter((m) => m.taste).map((m) => [m.id, m.taste]).sort((a, b) => a[0].localeCompare(b[0]))),
    [members],
  );

  // A song that began playing leaves the queue.
  useEffect(() => {
    if (!active || !currentSlug) return;
    const i = queue.findIndex((t) => t.slug === currentSlug);
    if (i >= 0) usePartyHostStore.getState().removeAt(i);
    recentRef.current = [currentSlug, ...recentRef.current.filter((s) => s !== currentSlug)].slice(0, RECENT_MEMORY);
    playedRef.current = [currentSlug, ...playedRef.current.filter((s) => s !== currentSlug)].slice(0, ROOM_MEMORY);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, currentSlug]);

  // Arrange the player's queue.
  useEffect(() => {
    if (!active) return;
    const current = usePlayerStore.getState().currentSong;
    if (!current) return;

    const seen = new Set([current.slug]);
    const upcoming = [];
    const take = (t) => {
      if ((t?.audioSrc || isYouTubeSong(t)) && !seen.has(t.slug)) {
        seen.add(t.slug);
        upcoming.push(t);
      }
    };

    queue.forEach(take);

    // In collection mode with something to loop, the collection IS the autoplay:
    // no random songs are mixed in. (Each rebuild after a song change resumes the
    // cycle, so it loops for as long as the host does nothing else.)
    let collectionLoops = false;
    if (autoplay === 'collection') {
      const collection = likedSlugs.map((s) => resolved[s]).filter((t) => t?.audioSrc);
      const at = collection.findIndex((t) => t.slug === current.slug);
      // Resume after the current song if it's in the collection, else start at the top.
      const ordered = at >= 0 ? [...collection.slice(at + 1), ...collection.slice(0, at)] : collection;
      const before = upcoming.length;
      ordered.forEach(take);
      collectionLoops = upcoming.length > before;
    }

    // Random filler: 'random' mode, a collection with nothing to play, or a short list.
    const catalog = getCatalog();
    let need = collectionLoops ? 0 : Math.max(0, UPCOMING_MIN - upcoming.length);
    if (autoplay === 'room' && need > 0) {
      const pick = (played) => pickForRoom({ members: membersRef.current, tracks: catalog, excludeSlugs: [...seen, ...played], count: need });
      let picks = pick(playedRef.current);
      if (!picks.length) picks = pick(recentRef.current); // nearly the whole catalogue was heard
      picks.forEach(take);
      need = Math.max(0, UPCOMING_MIN - upcoming.length); // whatever is still missing is random
    }
    fillerRef.current = fillerRef.current.filter((t) => !seen.has(t.slug) && catalog.some((c) => c.slug === t.slug));
    const fresh = shuffled(catalog.filter((t) => !seen.has(t.slug) && !fillerRef.current.some((f) => f.slug === t.slug)));
    // Prefer songs that didn't just play.
    fresh.sort((x, y) => Number(recentRef.current.includes(y.slug)) - Number(recentRef.current.includes(x.slug)));
    while (fillerRef.current.length < need && fresh.length) fillerRef.current.push(fresh.pop());
    fillerRef.current.slice(0, need).forEach(take);

    usePlayerStore.getState().setPlaylist([current, ...upcoming], current.slug);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, currentSlug, queue, autoplay, resolved, likedSlugs, indexed, tasteSig]);
}
