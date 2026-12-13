import { useEffect, useState } from 'react';
import { fetchLyrics } from '@/lib/integrations/lrclib';

/** LRCLIB wants one artist: "A, B (feat)" / "A & B" -> "A". */
const firstArtist = (name) => String(name ?? '').split(/,|&|\sfeat\.?\s|\sft\.?\s|\sx\s/i)[0].replace(/\(.*?\)/g, '').trim();

/**
 * Lyrics for the song now playing in a room, for any kind of song (an MP3 from the catalogue or a
 * YouTube video): LRCLIB looked up by title + artist + length. Returns
 *   { status: 'loading' | 'ok' | 'none' | 'error', data }   (data.lines = [{ t, text }], data.plain)
 * The length of an MP3 is only known once it has loaded, so the lookup runs again when it becomes
 * known (the result is cached, and the previous lyrics stay on screen meanwhile).
 */
export default function useLyrics(song, duration) {
  const slug = song?.slug ?? null;
  const bucket = duration > 0 ? Math.round(duration / 3) : 0;
  const [state, setState] = useState({ slug: null, bucket: -1, status: 'loading', data: null });

  useEffect(() => {
    if (!slug) return undefined;
    let cancelled = false;
    const title = song.songTitle;
    const artist = firstArtist(song.artistName);
    if (!title || !artist) {
      setState({ slug, bucket, status: 'none', data: null });
      return undefined;
    }
    fetchLyrics({ title, artist, durationSec: song.durationSec || duration || undefined })
      .then((data) => !cancelled && setState({ slug, bucket, status: data.found ? 'ok' : 'none', data: data.found ? data : null }))
      .catch(() => !cancelled && setState({ slug, bucket, status: 'error', data: null }));
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, bucket]);

  if (!slug) return { status: 'none', data: null };
  return state.slug === slug ? state : { status: 'loading', data: null };
}
