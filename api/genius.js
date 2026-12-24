import { requireUser } from './_lib/requireUser.js';
import { createCache, createLimiter } from './_lib/memo.js';
import { norm } from './_lib/ytScore.js';

/**
 * Genius proxy for the admin "auto-fill" buttons (token stays on the server).
 *
 *   GET /api/genius?type=artist&q=<name>
 *     -> { found, name, avatar, bio, bioSource, bioUrl, links:[{platform,url}], geniusUrl, searchKeywords }
 *   GET /api/genius?type=song&q=<title>&artist=<artist>
 *     -> { found, title, artist, releaseDate, producers, description, descriptionSource,
 *          descriptionUrl, cover, geniusUrl, searchKeywords }
 *
 * - Text comes from `description.plain` ("About the artist" / "About the song").
 * - When Genius has no description (or only a stub such as "?"), fall back to the
 *   Wikipedia REST summary (vi first, then en). No key needed for Wikipedia.
 * - `searchKeywords`: lower-case, diacritic-free phrases (title, artist, aliases,
 *   producers...) so the app's search index can match "son tung" -> "Sơn Tùng M-TP".
 * - A miss is a normal 200 { found: false }. Nothing is stored server-side.
 */
const GENIUS = 'https://api.genius.com';
const UA = process.env.LRCLIB_USER_AGENT || 'JuowMusic/1.0 (https://juowmusic.vercel.app)';
const MIN_DESC_CHARS = 80; // shorter than this = treat as "empty" and try Wikipedia
const hitCache = createCache(12 * 3600e3, 400);
const missCache = createCache(30 * 60e3, 400);
// Bulk fetch from the admin tables (GeniusBulkFill) makes one lookup per row, so the hourly cap has to allow that.
const perUser = createLimiter(Number(process.env.GENIUS_HOURLY_LIMIT) || 400, 3600e3);
const UPSTREAM_TIMEOUT_MS = 5000; // keeps one slow upstream from eating the whole serverless time budget

const one = (v) => (Array.isArray(v) ? v[0] : v);
const send = (res, status, body) => res.status(status).json(body);
const str = (v, max = 200) => String(one(v) || '').slice(0, max).trim();

class UpstreamError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

/** fetch with a hard timeout; a timeout surfaces as a 504 UpstreamError instead of a hung request. */
async function fetchTimeout(url, init) {
  try {
    return await fetch(url, { ...init, signal: AbortSignal.timeout(UPSTREAM_TIMEOUT_MS) });
  } catch (error) {
    if (error?.name === 'TimeoutError' || error?.name === 'AbortError') {
      throw new UpstreamError(504, 'upstream_timeout', 'Genius / Wikipedia did not answer in time.');
    }
    throw error;
  }
}

async function genius(path, params = {}) {
  const url = new URL(`${GENIUS}${path}`);
  Object.entries(params).forEach(([k, v]) => v !== undefined && v !== '' && url.searchParams.set(k, v));
  const res = await fetchTimeout(url, { headers: { Authorization: `Bearer ${process.env.GENIUS_API_TOKEN}`, Accept: 'application/json', 'User-Agent': UA } });
  if (res.status === 404) return null;
  if (res.status === 401 || res.status === 403) throw new UpstreamError(502, 'genius_token_rejected', 'Genius rejected the API token (GENIUS_API_TOKEN).');
  if (res.status === 429) throw new UpstreamError(429, 'genius_rate_limited', 'Genius rate limit reached. Try again later.');
  if (!res.ok) throw new UpstreamError(502, 'genius_error', `Genius error ${res.status}`);
  const body = await res.json().catch(() => null);
  return body?.response ?? null;
}

/** Genius uses "?" (or a few words) when nobody wrote the About section yet. */
const cleanText = (t) => {
  const s = String(t ?? '').replace(/\r/g, '').replace(/\n{3,}/g, '\n\n').trim();
  return s === '?' ? '' : s;
};
const isPlaceholderImage = (u) => !u || /default_|placeholder|no_image/i.test(u);
const firstImage = (...urls) => urls.find((u) => !isPlaceholderImage(u)) || '';

// ---------- Wikipedia fallback (REST summary, keyless) ----------
async function wikiSummary(lang, title) {
  const slug = encodeURIComponent(String(title).trim().replace(/\s+/g, '_'));
  const res = await fetchTimeout(`https://${lang}.wikipedia.org/api/rest_v1/page/summary/${slug}?redirect=true`, {
    headers: { 'User-Agent': UA, Accept: 'application/json' },
  });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Wikipedia ${res.status}`);
  const d = await res.json();
  if (d.type === 'disambiguation' || !d.extract) return null;
  return {
    text: cleanText(d.extract),
    image: d.thumbnail?.source || d.originalimage?.source || '',
    url: d.content_urls?.desktop?.page || '',
    lang,
  };
}

async function wikipediaFallback(titles) {
  for (const lang of ['vi', 'en']) {
    for (const title of titles.filter(Boolean)) {
      try {
        const s = await wikiSummary(lang, title);
        if (s && s.text.length >= MIN_DESC_CHARS) return s;
      } catch (error) {
        console.warn('[api/genius] wikipedia', lang, title, error.message);
      }
    }
  }
  return null;
}

// ---------- search keywords ----------
/** Unique, lower-case, diacritic-free phrases + their words (>= 2 chars). */
export function buildSearchKeywords(...values) {
  const out = new Set();
  for (const v of values.flat()) {
    const phrase = norm(v);
    if (!phrase) continue;
    out.add(phrase);
    phrase.split(' ').forEach((w) => w.length >= 2 && out.add(w));
  }
  return [...out];
}

// ---------- matching ----------
function nameScore(candidate, wanted) {
  const c = norm(candidate);
  const w = norm(wanted);
  if (!c || !w) return 0;
  if (c === w) return 100;
  if (c.includes(w) || w.includes(c)) return 60;
  const cw = new Set(c.split(' '));
  const shared = w.split(' ').filter((x) => cw.has(x)).length;
  return Math.round((shared / Math.max(w.split(' ').length, 1)) * 40);
}

async function searchHits(query) {
  const r = await genius('/search', { q: query, per_page: 10 });
  return (r?.hits || []).filter((h) => h.type === 'song').map((h) => h.result);
}

// ---------- artist ----------
async function lookupArtist(name) {
  const hits = await searchHits(name);
  let best = null;
  let bestScore = 0;
  for (const song of hits) {
    for (const a of [song.primary_artist, ...(song.featured_artists || [])]) {
      if (!a) continue;
      const s = nameScore(a.name, name);
      if (s > bestScore) [best, bestScore] = [a, s];
    }
  }
  if (!best || bestScore < 60) return { found: false };

  const detail = (await genius(`/artists/${best.id}`, { text_format: 'plain' }))?.artist || best;
  let bio = cleanText(detail.description?.plain);
  let bioSource = bio ? 'genius' : '';
  let bioUrl = detail.url || '';
  let avatar = firstImage(detail.image_url, detail.header_image_url);

  if (bio.length < MIN_DESC_CHARS) {
    const wiki = await wikipediaFallback([detail.name, name, ...(detail.alternate_names || [])]);
    if (wiki) {
      bio = wiki.text;
      bioSource = `wikipedia-${wiki.lang}`;
      bioUrl = wiki.url;
      avatar = avatar || wiki.image;
    }
  }

  const links = [];
  if (detail.instagram_name) links.push({ platform: 'Instagram', url: `https://www.instagram.com/${detail.instagram_name}` });
  if (detail.twitter_name) links.push({ platform: 'Twitter', url: `https://twitter.com/${detail.twitter_name}` });
  if (detail.facebook_name) links.push({ platform: 'Facebook', url: `https://www.facebook.com/${detail.facebook_name}` });
  if (detail.url) links.push({ platform: 'Genius', url: detail.url });

  return {
    found: true,
    name: detail.name,
    avatar,
    bio,
    bioSource,
    bioUrl,
    links,
    geniusUrl: detail.url || '',
    searchKeywords: buildSearchKeywords(detail.name, name, detail.alternate_names || []),
  };
}

// ---------- song ----------
async function lookupSong(title, artist) {
  const hits = await searchHits(`${title} ${artist}`.trim());
  let best = null;
  let bestScore = 0;
  for (const s of hits) {
    const t = nameScore(s.title, title);
    const a = artist ? nameScore(s.primary_artist?.name, artist) : 50;
    const score = t * 1.5 + a;
    if (t >= 60 && (!artist || a >= 40) && score > bestScore) [best, bestScore] = [s, score];
  }
  if (!best) return { found: false };

  const song = (await genius(`/songs/${best.id}`, { text_format: 'plain' }))?.song || best;
  let description = cleanText(song.description?.plain);
  let descriptionSource = description ? 'genius' : '';
  let descriptionUrl = song.url || '';
  let cover = firstImage(song.song_art_image_url, song.header_image_url, song.album?.cover_art_url);

  if (description.length < MIN_DESC_CHARS) {
    const wiki = await wikipediaFallback([`${song.title} (bài hát)`, `${song.title} (${song.primary_artist?.name} song)`, `${song.title} (song)`]);
    if (wiki) {
      description = wiki.text;
      descriptionSource = `wikipedia-${wiki.lang}`;
      descriptionUrl = wiki.url;
      cover = cover || wiki.image;
    }
  }

  const producerNames = (song.producer_artists || []).map((p) => p.name).filter(Boolean);
  const featured = (song.featured_artists || []).map((p) => p.name).filter(Boolean);
  return {
    found: true,
    title: song.title,
    artist: song.primary_artist?.name || artist,
    album: song.album?.name || '',
    releaseDate: song.release_date || '', // ISO yyyy-mm-dd when Genius knows it
    producers: producerNames.join(', '),
    description,
    descriptionSource,
    descriptionUrl,
    cover,
    geniusUrl: song.url || '',
    searchKeywords: buildSearchKeywords(song.title, title, song.primary_artist?.name, artist, featured, producerNames, song.album?.name),
  };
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
  if (!process.env.GENIUS_API_TOKEN) {
    return send(response, 503, { error: 'genius_not_configured', message: 'Genius is not configured on this deployment (GENIUS_API_TOKEN).' });
  }

  const q = request.query || {};
  const type = str(q.type, 10);
  const query = str(q.q);
  const artist = str(q.artist);
  if (type !== 'artist' && type !== 'song') return send(response, 400, { error: 'bad_type', message: 'type must be "artist" or "song".' });
  if (query.length < 2) return send(response, 400, { error: 'bad_query', message: 'q is required.' });

  const key = `${type}|${norm(query)}|${norm(artist)}`;
  const cached = hitCache.get(key);
  if (cached) return send(response, 200, cached);
  if (missCache.get(key)) return send(response, 200, { found: false });
  if (!perUser.hit(user.sub)) return send(response, 429, { error: 'rate_limited', message: 'Too many Genius lookups this hour.' });

  try {
    const body = type === 'artist' ? await lookupArtist(query) : await lookupSong(query, artist);
    if (!body.found) {
      missCache.set(key, true);
      return send(response, 200, { found: false });
    }
    hitCache.set(key, body);
    return send(response, 200, body);
  } catch (error) {
    if (error instanceof UpstreamError) return send(response, error.status, { error: error.code, message: error.message });
    console.error('[api/genius]', error);
    return send(response, 500, { error: 'internal_error' });
  }
}
