import { requireUser } from './_lib/requireUser.js';
import { createCache, createLimiter } from './_lib/memo.js';
import { isoDurationToSeconds, rankCandidates } from './_lib/ytScore.js';

/**
 * YouTube Data API v3 proxy (key stays on the server).
 *
 *   GET /api/youtube?action=video&id=VIDEO_ID
 *       -> metadata + whether it can actually be embedded     (videos.list, 1 quota unit)
 *   GET /api/youtube?action=playlist&id=PLAYLIST_ID
 *       -> up to 200 videos of a PUBLIC playlist, each with the same fields as `video`
 *          (playlistItems.list 1 unit per 50 videos + videos.list 1 unit per 50)
 *   GET /api/youtube?action=search&q=...&duration=SECONDS&title=..&artist=..
 *       -> up to 5 embeddable candidates, best match first    (search.list, 100 units
 *          + videos.list, 1 unit)
 *
 * The default quota is 10,000 units/day, i.e. only ~100 searches. So: results are
 * cached, each account gets a small hourly allowance, and the whole instance has a
 * daily search budget (YT_SEARCH_DAILY_LIMIT, default 90).
 */
const API = 'https://www.googleapis.com/youtube/v3';
const videoCache = createCache(24 * 3600e3, 1000);
const searchCache = createCache(24 * 3600e3, 500);
const playlistCache = createCache(3600e3, 60);
const MAX_PLAYLIST_ITEMS = 200;
const perUser = createLimiter(15, 3600e3);
const dailyBudget = createLimiter(Number(process.env.YT_SEARCH_DAILY_LIMIT || 90), 24 * 3600e3);

const one = (v) => (Array.isArray(v) ? v[0] : v);
const send = (res, status, body) => res.status(status).json(body);

class UpstreamError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

async function yt(path, params) {
  const url = new URL(`${API}/${path}`);
  Object.entries({ ...params, key: process.env.YOUTUBE_API_KEY }).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, { headers: { Accept: 'application/json' } });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) {
    const reason = body?.error?.errors?.[0]?.reason || body?.error?.status || 'error';
    if (path === 'playlistItems' || path === 'playlists') {
      // Private / deleted / "mix" playlists: not an error in our setup, just not importable.
      if (res.status === 404 || /notFound|notAccessible|forbidden|playlistNotFound/i.test(reason)) {
        throw new UpstreamError(404, 'not_found', 'That playlist is private, deleted, or an automatic mix. Only public playlists can be imported.');
      }
    }
    if (res.status === 403 && /quota/i.test(reason)) throw new UpstreamError(429, 'quota_exceeded', 'YouTube daily quota used up. Try again tomorrow.');
    if (res.status === 400 || res.status === 403) throw new UpstreamError(502, 'youtube_key_rejected', `YouTube rejected the request (${reason}). Check the API key and its restrictions.`);
    throw new UpstreamError(502, 'youtube_error', `YouTube error ${res.status}`);
  }
  return body;
}

const bestThumb = (t = {}) => (t.maxres || t.standard || t.high || t.medium || t.default || {}).url || '';

function normalizeVideo(item) {
  const d = item.contentDetails || {};
  return {
    videoId: item.id,
    title: item.snippet?.title ?? '',
    channelTitle: item.snippet?.channelTitle ?? '',
    thumbnail: bestThumb(item.snippet?.thumbnails),
    publishedAt: item.snippet?.publishedAt ?? '',
    durationSec: isoDurationToSeconds(d.duration),
    embeddable: item.status?.embeddable !== false,
    ageRestricted: d.contentRating?.ytRating === 'ytAgeRestricted',
    regionRestriction: d.regionRestriction || null,
    live: item.snippet?.liveBroadcastContent === 'live' || item.snippet?.liveBroadcastContent === 'upcoming',
  };
}

/** Adds the per-request "can THIS viewer play it" verdict (region comes from Vercel's geo header). */
function withPlayable(v, country) {
  let regionBlocked = false;
  const r = v.regionRestriction;
  if (r && country) {
    if (Array.isArray(r.blocked) && r.blocked.includes(country)) regionBlocked = true;
    if (Array.isArray(r.allowed) && !r.allowed.includes(country)) regionBlocked = true;
  }
  const { regionRestriction, ...rest } = v; // eslint-disable-line no-unused-vars
  return { ...rest, regionBlocked, playable: v.embeddable && !v.ageRestricted && !regionBlocked && !v.live };
}

async function getVideos(ids) {
  const missing = ids.filter((id) => !videoCache.get(id));
  // videos.list takes at most 50 ids per call.
  for (let i = 0; i < missing.length; i += 50) {
    const body = await yt('videos', { part: 'snippet,contentDetails,status', id: missing.slice(i, i + 50).join(','), maxResults: 50 });
    (body.items || []).forEach((it) => videoCache.set(it.id, normalizeVideo(it)));
  }
  return ids.map((id) => videoCache.get(id)).filter(Boolean);
}

export default async function handler(request, response) {
  response.setHeader('Content-Type', 'application/json');
  response.setHeader('Cache-Control', 'private, max-age=3600');
  if (request.method !== 'GET') return send(response, 405, { error: 'method_not_allowed' });

  let user;
  try {
    user = await requireUser(request);
  } catch {
    return send(response, 401, { error: 'unauthorized' });
  }
  if (!process.env.YOUTUBE_API_KEY) {
    return send(response, 503, { error: 'youtube_not_configured', message: 'YouTube is not configured on this deployment (YOUTUBE_API_KEY).' });
  }

  const country = String(request.headers['x-vercel-ip-country'] || '').toUpperCase();
  const q = request.query || {};
  const action = one(q.action);

  try {
    if (action === 'video') {
      const id = String(one(q.id) || '');
      if (!/^[\w-]{11}$/.test(id)) return send(response, 400, { error: 'bad_id', message: 'Not a YouTube video id.' });
      const [video] = await getVideos([id]);
      if (!video) return send(response, 404, { error: 'not_found', message: 'That video does not exist, or it is private.' });
      return send(response, 200, withPlayable(video, country));
    }

    if (action === 'playlist') {
      const id = String(one(q.id) || '');
      if (!/^[\w-]{10,64}$/.test(id) || /^(WL|LL)$/.test(id)) return send(response, 400, { error: 'bad_id', message: 'Not a playlist id.' });
      let entry = playlistCache.get(id);
      if (!entry) {
        const meta = await yt('playlists', { part: 'snippet', id, maxResults: 1 });
        const title = meta.items?.[0]?.snippet?.title ?? '';
        if (!meta.items?.length) return send(response, 404, { error: 'not_found', message: 'That playlist does not exist or is private.' });
        const ids = [];
        let pageToken;
        let total = 0;
        do {
          const page = await yt('playlistItems', { part: 'snippet,contentDetails', playlistId: id, maxResults: 50, ...(pageToken ? { pageToken } : {}) });
          total = page.pageInfo?.totalResults ?? total;
          for (const it of page.items || []) {
            const vid = it.contentDetails?.videoId;
            const t = String(it.snippet?.title || '');
            if (!vid || /^(private|deleted) video$/i.test(t)) continue; // removed / hidden entries
            if (!ids.includes(vid)) ids.push(vid);
          }
          pageToken = page.nextPageToken;
        } while (pageToken && ids.length < MAX_PLAYLIST_ITEMS);
        const videos = await getVideos(ids.slice(0, MAX_PLAYLIST_ITEMS));
        entry = { title, total, videos };
        playlistCache.set(id, entry);
      }
      const isAlbum = id.startsWith('OLAK5uy_');
      return send(response, 200, {
        kind: isAlbum ? 'album' : 'playlist',
        title: isAlbum ? entry.title.replace(/^album\s*[-–:]\s*/i, '') : entry.title,
        total: entry.total,
        truncated: entry.total > entry.videos.length,
        items: entry.videos.map((v) => withPlayable(v, country)),
      });
    }

    if (action === 'search') {
      const query = String(one(q.q) || '').slice(0, 200).trim();
      if (query.length < 2) return send(response, 400, { error: 'bad_query' });
      const durationSec = Math.max(0, Number(one(q.duration)) || 0);
      const cacheKey = `${query.toLowerCase()}|${Math.round(durationSec / 3)}`;
      let ranked = searchCache.get(cacheKey);
      if (!ranked) {
        if (!perUser.hit(user.sub)) return send(response, 429, { error: 'rate_limited', message: 'Slow down: too many YouTube searches this hour.' });
        if (!dailyBudget.hit('global')) return send(response, 429, { error: 'quota_exceeded', message: 'Daily YouTube search budget reached. Paste a link instead, or try tomorrow.' });
        const found = await yt('search', {
          part: 'snippet',
          type: 'video',
          q: query,
          maxResults: 8,
          videoEmbeddable: 'true',
          videoSyndicated: 'true',
          videoCategoryId: '10', // Music
          safeSearch: 'none',
        });
        const ids = (found.items || []).map((it) => it.id?.videoId).filter(Boolean);
        const videos = ids.length ? await getVideos(ids) : [];
        ranked = rankCandidates(videos, { title: String(one(q.title) || ''), artist: String(one(q.artist) || ''), durationSec });
        searchCache.set(cacheKey, ranked);
      }
      const results = ranked
        .map((v) => ({ ...withPlayable(v, country), score: v.score }))
        .filter((v) => v.playable)
        .slice(0, 5);
      return send(response, 200, { results });
    }

    return send(response, 400, { error: 'bad_action' });
  } catch (error) {
    if (error instanceof UpstreamError) return send(response, error.status, { error: error.code, message: error.message });
    console.error('[api/youtube]', error);
    return send(response, 500, { error: 'internal_error' });
  }
}
