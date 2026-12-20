import { useEffect, useState } from 'react';
import { extractLyricLines } from '@/lib/lyricLines';
import { fetchLyrics } from '@/lib/integrations/lrclib';
import { fetchFirestoreSong } from '@/lib/publicSongsCache';
import { lyricsToHtml } from '@/lib/lyricText';

// One lazy chunk per hand-written song: only the song being shown is ever downloaded.
const STATIC_LYRICS = import.meta.glob('../data/lyrics/*.json');

/** LRCLIB wants one artist: "A, B (feat)" / "A & B" -> "A". */
const firstArtist = (name) =>
  String(name ?? '')
    .split(/,|&|\sfeat\.?\s|\sft\.?\s|\sx\s/i)[0]
    .replace(/\(.*?\)/g, '')
    .trim();

const ownCache = new Map(); // slug -> Promise<result | null>

/** The site's own lyrics for a catalogue or admin-created song. Timed by its tapped
 * `lineTimestamps` (see /tools/lyric-sync) when it has them, plain text otherwise. */
function loadOwn(slug) {
  if (ownCache.has(slug)) return ownCache.get(slug);
  const promise = (async () => {
    let lyricHtml = '';
    let stamps = null;
    const loader = STATIC_LYRICS[`../data/lyrics/${slug}.json`];
    if (loader) {
      const mod = await loader();
      const data = mod.default ?? mod;
      lyricHtml = data.lyricHtml ?? '';
      stamps = data.lineTimestamps ?? null;
    } else {
      const data = await fetchFirestoreSong(slug);
      if (data) {
        lyricHtml = lyricsToHtml(data.lyrics);
        stamps = Array.isArray(data.lineTimestamps) ? data.lineTimestamps : null;
      }
    }
    const lines = extractLyricLines(lyricHtml);
    if (!lines.length) return null;

    const timed = lines
      .map((l, i) => ({ t: typeof stamps?.[i] === 'number' ? stamps[i] : null, text: l.text }))
      .filter((l) => l.t !== null)
      .sort((a, b) => a.t - b.t);
    if (timed.length >= 2) return { status: 'ok', synced: true, lines: timed, source: 'Juowle' };
    return { status: 'ok', synced: false, lines: lines.map((l) => ({ t: null, text: l.text })), source: 'Juowle' };
  })().catch(() => null);
  ownCache.set(slug, promise);
  return promise;
}

async function resolveLyrics(song, duration) {
  const own = await loadOwn(song.slug);
  if (own?.synced) return own;

  // Nothing timed of our own: LRCLIB may have a synced version.
  const title = song.songTitle;
  const artist = firstArtist(song.artistName);
  if (title && artist) {
    try {
      const r = await fetchLyrics({ title, artist, durationSec: song.durationSec || duration || undefined });
      if (r.found && r.instrumental) return { status: 'ok', instrumental: true, lines: [], source: 'LRCLIB' };
      if (r.found && r.lines?.length > 1) return { status: 'ok', synced: true, lines: r.lines, source: 'LRCLIB' };
      if (own) return own;
      if (r.found && r.plain) {
        const lines = r.plain
          .split(/\r?\n/)
          .map((text) => text.trim())
          .filter(Boolean)
          .map((text) => ({ t: null, text }));
        if (lines.length) return { status: 'ok', synced: false, lines, source: 'LRCLIB' };
      }
    } catch {
      if (own) return own;
      return { status: 'error' };
    }
  }
  return own ?? { status: 'none' };
}

/**
 * Lyrics for the song in the player, from whichever source has them timed:
 *   { status: 'loading' | 'ok' | 'none' | 'error', synced, lines: [{ t, text }], instrumental, source }
 * `t` is null for plain (unsynced) lyrics. An MP3's length is only known once it has loaded, so
 * the lookup may run once more when it becomes known (cached; the previous result stays on
 * screen meanwhile).
 */
export default function useSongLyrics(song, duration) {
  const slug = song?.slug ?? null;
  const bucket = duration > 0 ? Math.round(duration / 3) : 0;
  const [state, setState] = useState({ slug: null, result: { status: 'loading' } });

  useEffect(() => {
    if (!slug) return undefined;
    let cancelled = false;
    resolveLyrics(song, duration).then((result) => {
      if (!cancelled) setState({ slug, result });
    });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [slug, bucket]);

  if (!slug) return { status: 'none' };
  return state.slug === slug ? state.result : { status: 'loading' };
}
