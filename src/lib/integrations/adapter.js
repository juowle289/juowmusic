/**
 * One shape for every kind of song, so the UI never branches on "where did this
 * come from". `sourceType` says how it plays:
 *   'blob'    - an MP3 we host (Vercel Blob), played by the app's own audio engine
 *   'youtube' - a video played in YouTube's embedded player (must stay visible)
 */
export function fromPlayableTrack(t) {
  return {
    id: t.slug,
    title: t.songTitle,
    artist: t.artistName,
    coverUrl: t.coverSrc,
    durationSec: 0,
    sourceType: 'blob',
    sourceUrl: t.audioSrc,
    start: 0,
  };
}

/** An imported record (see importsStore) -> Song. */
export function fromImport(item) {
  return {
    id: item.id,
    title: item.title,
    artist: item.artist,
    album: item.album,
    coverUrl: item.coverUrl,
    durationSec: item.durationSec || 0,
    sourceType: 'youtube',
    sourceUrl: item.videoId,
    start: item.start || 0,
  };
}

/** Item from a YouTube lookup + (possibly edited) cleaned title/artist. */
export function importFromYouTube(video, { title, artist, album = '', start = 0 }) {
  return {
    id: `yt_${video.videoId}`,
    source: 'youtube',
    title,
    artist,
    album,
    coverUrl: video.thumbnail,
    durationSec: video.durationSec,
    videoId: video.videoId,
    start,
    channelTitle: video.channelTitle,
    matchStatus: video.playable ? 'ready' : 'blocked',
    addedAt: Date.now(),
  };
}

/** Item from a Spotify playlist row - metadata only, YouTube is matched later (lazily). */
export function importFromSpotify(track) {
  return {
    id: `sp_${track.spotifyId}`,
    source: 'spotify',
    title: track.title,
    artist: track.artists.join(', '),
    artists: track.artists,
    album: track.album,
    coverUrl: track.coverUrl,
    durationSec: track.durationSec,
    spotifyId: track.spotifyId,
    spotifyUrl: track.spotifyUrl,
    videoId: '',
    start: 0,
    matchStatus: 'pending',
    addedAt: Date.now(),
  };
}
