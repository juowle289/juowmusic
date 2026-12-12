/** A room's song is stored as plain JSON on the party document, so it carries only
 * what is needed to play it - for a YouTube song, the video id instead of an MP3. */
export const isYouTubeSong = (s) => s?.sourceType === 'youtube';

export function partySongFields(t) {
  if (isYouTubeSong(t)) {
    return {
      slug: t.slug,
      songTitle: t.songTitle,
      artistName: t.artistName,
      coverSrc: t.coverSrc ?? '',
      audioSrc: '',
      sourceType: 'youtube',
      videoId: t.videoId,
      start: t.start || 0,
      durationSec: t.durationSec || 0,
    };
  }
  return { slug: t.slug, songTitle: t.songTitle, artistName: t.artistName, coverSrc: t.coverSrc, audioSrc: t.audioSrc ?? '' };
}

/** An imported record (lib/integrations/importsStore) or a fresh YouTube lookup -> a room song. */
export function youtubeTrackFrom({ videoId, title, artist, coverUrl, durationSec, start = 0 }) {
  return {
    slug: `yt_${videoId}`,
    songTitle: title,
    artistName: artist || 'YouTube',
    coverSrc: coverUrl,
    audioSrc: '',
    sourceType: 'youtube',
    videoId,
    start,
    durationSec: durationSec || 0,
  };
}
