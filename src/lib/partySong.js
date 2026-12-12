/** A room's song is stored as plain JSON on the party document, so it carries only
 * what is needed to play it - for a YouTube song, the video id instead of an MP3. */
/** `audioSrc` must be empty: a record that has an MP3 is an MP3 song, whatever stale flags it carries. */
export const isYouTubeSong = (s) => s?.sourceType === 'youtube' && Boolean(s.videoId) && !s.audioSrc;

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
  // Same keys as the YouTube shape on purpose: the room document is written with { merge: true },
  // and Firestore merges nested maps key by key. Without these explicit blanks, switching from a
  // YouTube song to an MP3 left `sourceType: 'youtube'` + the old videoId on the document, so
  // every screen kept the YouTube player up while the MP3 started too - two sounds at once.
  return { slug: t.slug, songTitle: t.songTitle, artistName: t.artistName, coverSrc: t.coverSrc, audioSrc: t.audioSrc ?? '', sourceType: 'audio', videoId: '', start: 0, durationSec: 0 };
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
