import { callApi } from '@/lib/integrations/apiClient';

// ---------------------------------------------------------------------------
// Link parsing
// ---------------------------------------------------------------------------

const ID = /^[\w-]{11}$/;

/** '90' | '90s' | '1m30s' | '1h2m3s' | '1:30' | '1:02:03' -> seconds (0 if unreadable). */
export function parseTimestamp(value) {
  if (value == null) return 0;
  const v = String(value).trim().toLowerCase();
  if (!v) return 0;
  if (/^\d+$/.test(v)) return Number(v);
  const hms = /^(?:(\d+)h)?(?:(\d+)m)?(?:(\d+)s)?$/.exec(v);
  if (hms && (hms[1] || hms[2] || hms[3])) return Number(hms[1] || 0) * 3600 + Number(hms[2] || 0) * 60 + Number(hms[3] || 0);
  const colon = /^(?:(\d+):)?(\d{1,2}):(\d{2})$/.exec(v);
  if (colon) return Number(colon[1] || 0) * 3600 + Number(colon[2]) * 60 + Number(colon[3]);
  return 0;
}

/** Accepts watch / youtu.be / shorts / embed / music.youtube.com links or a bare id.
 * Returns { videoId, start } or null (also null for playlist-only links). */
export function parseYouTubeInput(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  if (ID.test(raw)) return { videoId: raw, start: 0 };
  let url;
  try {
    url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  let id = null;
  if (host === 'youtu.be') id = url.pathname.slice(1).split('/')[0];
  else if (host === 'youtube.com' || host === 'youtube-nocookie.com') {
    if (url.pathname === '/watch') id = url.searchParams.get('v');
    else id = url.pathname.match(/^\/(?:embed|shorts|live|v)\/([\w-]{11})/)?.[1] ?? null;
  } else return null;
  if (!id || !ID.test(id)) return null;
  const t = url.searchParams.get('t') ?? url.searchParams.get('start') ?? url.hash.match(/[#&]t=([^&]+)/)?.[1];
  return { videoId: id, start: parseTimestamp(t) };
}

const isYouTubeHost = (host) => ['youtube.com', 'youtu.be', 'youtube-nocookie.com'].includes(host);
const toUrl = (raw) => {
  try {
    return new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
  } catch {
    return null;
  }
};

/**
 * The playlist id of a youtube.com / youtu.be / music.youtube.com link, or null.
 * Covers YouTube Music too: a playlist (`?list=PL...`), an ALBUM's playlist (`?list=OLAK5uy_...`,
 * what YouTube Music's Share button gives for an album) and `/browse/VL<playlist id>` pages.
 * Personal lists (Watch later, Liked) and auto-generated mixes (RD...) are not importable.
 */
export function parseYouTubePlaylist(input) {
  const raw = String(input ?? '').trim();
  if (!raw) return null;
  const url = toUrl(raw);
  if (!url) return /^(PL|OLAK5uy_|UU|FL)[\w-]{8,}$/.test(raw) ? raw : null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (!isYouTubeHost(host)) return null;
  let list = url.searchParams.get('list');
  const browse = url.pathname.match(/^\/browse\/VL([\w-]{10,64})$/); // music.youtube.com/browse/VLPLxxxx
  if (!list && browse) list = browse[1];
  if (!list || !/^[\w-]{10,64}$/.test(list) || /^(WL|LL|RD)/.test(list)) return null;
  return list;
}

/** An album page address (music.youtube.com/browse/MPREb_...) names a page, not a playlist, and
 * only YouTube's private web API can turn it into tracks. Returns help text, or null. */
export function explainUnsupportedYouTubeLink(input) {
  const url = toUrl(String(input ?? '').trim());
  if (!url) return null;
  const host = url.hostname.toLowerCase().replace(/^(www|m|music)\./, '');
  if (isYouTubeHost(host) && /^\/browse\/MPRE/.test(url.pathname)) {
    return 'That is an album page address, which cannot be read directly. In YouTube Music open the album, press Share, and paste that link instead - it contains "list=OLAK5uy…".';
  }
  return null;
}

// ---------------------------------------------------------------------------
// Title cleaning: "Artist - Song (Official Music Video) [4K]" -> { artist, title }
// ---------------------------------------------------------------------------

const NOISE =
  /(official|offcial|music\s*video|lyric(s)?|audio|visuali[sz]er|\bm\/?v\b|\bhd\b|\b4k\b|\bhq\b|remaster(ed)?|full\s*(song|album)|prod\.?|performance\s*video|video\s*clip|clip\s*chính\s*thức|chính\s*thức|nhạc|ra\s*mắt)/i;
const BRACKETS = /[([【「『][^)\]】」』]*[)\]】」』]/g;
const SEPARATOR = /\s+[-–—|｜:]\s+/;

const decode = (s) => s.replace(/&amp;/g, '&').replace(/&quot;/g, '"').replace(/&#39;|&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>');

export function cleanTrackTitle(rawTitle, channelTitle = '') {
  let t = decode(String(rawTitle ?? '')).replace(/\s+/g, ' ').trim();
  // Drop bracketed groups that only carry noise ("(Official Video)", "[4K]", "【MV】").
  t = t.replace(BRACKETS, (m) => (NOISE.test(m) ? '' : m)).replace(/\s+/g, ' ').trim();

  const topic = /\s-\s*topic$/i.test(channelTitle);
  const channelArtist = String(channelTitle).replace(/\s-\s*topic$/i, '').replace(/vevo$/i, '').trim();

  // Split on " - " / " | " / " : ", dropping parts that are only noise.
  const parts = t.split(SEPARATOR).map((p) => p.trim()).filter((p) => p && !NOISE.test(p));
  let artist = '';
  let title = t;
  if (parts.length >= 2) {
    // Convention: "Artist - Title". "Title | Artist" exists too, so if the right-hand
    // part IS the channel's artist, swap.
    const [a, b] = parts;
    if (channelArtist && b.toLowerCase() === channelArtist.toLowerCase()) [artist, title] = [b, a];
    else [artist, title] = [a, b];
  } else if (parts.length === 1) {
    title = parts[0];
  }
  if (!artist && channelArtist && (topic || channelArtist.length < 60)) artist = channelArtist;

  title = title.replace(/\s+/g, ' ').replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  artist = artist.replace(/^["'“”‘’]+|["'“”‘’]+$/g, '').trim();
  const confidence = parts.length >= 2 || topic ? 'high' : 'low';
  return { title, artist, confidence };
}

/** Strips "(feat. X)", "[Remix]", trailing "ft. X" - the form lyric / search services match best. */
export function simplifyForSearch(title) {
  return String(title ?? '')
    .replace(BRACKETS, ' ')
    .replace(/\s+(feat\.?|ft\.?|featuring)\s+.*$/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

// ---------------------------------------------------------------------------
// Server calls (YouTube Data API v3, through /api/youtube)
// ---------------------------------------------------------------------------

export const fetchYouTubeVideo = (videoId) => callApi('youtube', { action: 'video', id: videoId });

/** { title, total, truncated, items: [video...] } for a public playlist (max 200 videos). */
export const fetchYouTubePlaylist = (listId) => callApi('youtube', { action: 'playlist', id: listId }, { timeoutMs: 60000 });

/** Candidates for a song (best first). `track`: { title, artists|artist, durationSec } */
export async function searchYouTubeForTrack(track) {
  const artist = track.artist ?? (track.artists ?? []).join(' ');
  const title = simplifyForSearch(track.title);
  const { results } = await callApi('youtube', {
    action: 'search',
    q: `${artist} ${title}`.trim(),
    title,
    artist: (track.artists?.[0] ?? track.artist ?? '').trim(),
    duration: track.durationSec || undefined,
  });
  return results;
}

// ---------------------------------------------------------------------------
// IFrame Player API loader + error table
// ---------------------------------------------------------------------------

let apiPromise = null;
export function loadYouTubeIframeApi() {
  if (typeof window === 'undefined') return Promise.reject(new Error('No window'));
  if (window.YT?.Player) return Promise.resolve(window.YT);
  if (apiPromise) return apiPromise;
  apiPromise = new Promise((resolve, reject) => {
    const previous = window.onYouTubeIframeAPIReady;
    window.onYouTubeIframeAPIReady = () => {
      previous?.();
      resolve(window.YT);
    };
    const script = document.createElement('script');
    script.src = 'https://www.youtube.com/iframe_api';
    script.async = true;
    script.onerror = () => {
      apiPromise = null;
      reject(new Error('The YouTube player could not be loaded (blocked by an extension or the network?).'));
    };
    document.head.appendChild(script);
  });
  return apiPromise;
}

/** IFrame Player API onError codes -> [message, can another upload help?] */
export const YT_PLAYER_ERRORS = {
  2: ['This link is not a valid video.', false],
  5: ['The video cannot be played in an HTML5 player.', true],
  100: ['The video was removed or is private.', true],
  101: ['The owner does not allow this video to be played on other sites.', true],
  150: ['The owner does not allow this video to be played on other sites.', true],
};
