import { useEffect } from 'react';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { playableTracks, tracksBySlug } from '@/data/playableTracks';
import { getAdminPlayableTracks } from '@/lib/publicSongsCache';

const DEFAULT_VINYL = 'https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com/images/Collections/vinylMusicDisk.jpg';

/** Loads the current lyric page song into the global player store. */
export default function useLyricPlayer(song) {
  const playSong = usePlayerStore((state) => state.playSong);
  const setPlaylist = usePlayerStore((state) => state.setPlaylist);

  useEffect(() => {
    // A song with no MP3 yet is loaded too: the player shows it with a "no audio" notice
    // instead of a seek bar (see GlobalAudioPlayer).
    if (!song?.slug) return;

    const track = tracksBySlug[song.slug] ?? {
      slug: song.slug,
      songTitle: song.songTitle,
      artistName: song.artistName,
      coverSrc: song.coverSrc,
      audioSrc: song.audioSrc || '',
      // YouTube-imported song (no MP3): only these three fields are passed on, for the listening party.
      sourceType: song.sourceType || '',
      videoId: song.videoId || '',
      durationSec: song.durationSec || 0,
      vinylDiskSrc: DEFAULT_VINYL,
    };

    // The queue is the whole catalogue - the built-in songs plus every
    // admin-created one that has audio - with the opened song current. (It
    // used to be just this one song for an admin-created track, so the
    // control player's list showed nothing else.)
    const queue = [...playableTracks];
    for (const t of getAdminPlayableTracks()) if (!queue.some((q) => q.slug === t.slug)) queue.push(t);
    if (!queue.some((q) => q.slug === track.slug)) queue.push(track);
    setPlaylist(queue, song.slug);
    playSong(track, false);
  }, [song, playSong, setPlaylist]);
}
