/**
 * Spotify Web API - the user's OWN playlists, read with the Authorization Code +
 * PKCE flow (no client secret anywhere in the browser).
 *
 * Why not "paste any public playlist link" with Client Credentials: since the
 * February 2026 platform change, GET /playlists/{id}/items only returns the track
 * list for playlists the signed-in user owns or collaborates on; for anyone
 * else's playlist you get metadata only. So the supported route is: the user
 * connects Spotify and picks one of their own playlists.
 *
 * Also true in 2026 (see docs/THIRD_PARTY_APIS.md): Development Mode needs a
 * Premium owner and at most 5 allow-listed users, artist `genres`/`followers`/
 * `popularity` are gone, search `limit` caps at 10, and the tokens are kept in
 * sessionStorage only (nothing is persisted - the refresh token is ignored).
 */
const CLIENT_ID = import.meta.env.VITE_SPOTIFY_CLIENT_ID;
export const spotifyConfigured = Boolean(CLIENT_ID);

const AUTHORIZE = 'https://accounts.spotify.com/authorize';
const TOKEN = 'https://accounts.spotify.com/api/token';
const API = 'https://api.spotify.com/v1';
const SCOPES = 'playlist-read-private playlist-read-collaborative';
const K_VERIFIER = 'juow:sp:verifier';
const K_STATE = 'juow:sp:state';
const K_TOKEN = 'juow:sp:token';

export class SpotifyError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

/** Must be registered, character for character, in the Spotify dashboard. In
 * local dev open the site as http://127.0.0.1:5173 - Spotify rejects "localhost". */
export const spotifyRedirectUri = () => `${window.location.origin}/import`;

// ---- PKCE -------------------------------------------------------------------

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-._~';
export function randomString(length) {
  const bytes = crypto.getRandomValues(new Uint8Array(length));
  return Array.from(bytes, (b) => ALPHABET[b % ALPHABET.length]).join('');
}
export async function codeChallenge(verifier) {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier));
  return btoa(String.fromCharCode(...new Uint8Array(digest))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export async function startSpotifyLogin() {
  if (!spotifyConfigured) throw new SpotifyError('not_configured', 'Spotify is not configured on this deployment.');
  const verifier = randomString(96);
  const state = randomString(24);
  sessionStorage.setItem(K_VERIFIER, verifier);
  sessionStorage.setItem(K_STATE, state);
  const url = new URL(AUTHORIZE);
  Object.entries({
    response_type: 'code',
    client_id: CLIENT_ID,
    scope: SCOPES,
    redirect_uri: spotifyRedirectUri(),
    state,
    code_challenge_method: 'S256',
    code_challenge: await codeChallenge(verifier),
  }).forEach(([k, v]) => url.searchParams.set(k, v));
  window.location.assign(url.toString());
}

/** Call on /import when the URL carries ?code= or ?error=. Resolves true once connected. */
export async function completeSpotifyLogin(search) {
  const params = new URLSearchParams(search);
  if (params.get('error')) throw new SpotifyError('denied', params.get('error') === 'access_denied' ? 'Spotify access was declined.' : `Spotify said: ${params.get('error')}`);
  const code = params.get('code');
  if (!code) return false;
  const verifier = sessionStorage.getItem(K_VERIFIER);
  const state = sessionStorage.getItem(K_STATE);
  sessionStorage.removeItem(K_VERIFIER);
  sessionStorage.removeItem(K_STATE);
  if (!verifier || params.get('state') !== state) throw new SpotifyError('bad_state', 'The Spotify sign-in could not be verified. Please try again.');

  const res = await fetch(TOKEN, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'authorization_code',
      code,
      redirect_uri: spotifyRedirectUri(),
      client_id: CLIENT_ID,
      code_verifier: verifier,
    }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok || !body.access_token) throw new SpotifyError('token_failed', body.error_description || 'Spotify did not issue an access token.');
  // Only the short-lived access token is kept, and only for this tab.
  sessionStorage.setItem(K_TOKEN, JSON.stringify({ access: body.access_token, exp: Date.now() + (body.expires_in - 30) * 1000 }));
  return true;
}

function token() {
  try {
    const t = JSON.parse(sessionStorage.getItem(K_TOKEN));
    return t && t.exp > Date.now() ? t.access : null;
  } catch {
    return null;
  }
}
export const isSpotifyConnected = () => Boolean(token());
export const disconnectSpotify = () => {
  sessionStorage.removeItem(K_TOKEN);
};

// ---- Web API ----------------------------------------------------------------

async function spGet(pathOrUrl, params = {}, retry = true) {
  const access = token();
  if (!access) throw new SpotifyError('not_connected', 'Connect Spotify first.');
  const url = pathOrUrl.startsWith('http') ? new URL(pathOrUrl) : new URL(`${API}${pathOrUrl}`);
  Object.entries(params).forEach(([k, v]) => url.searchParams.set(k, v));
  const res = await fetch(url, { headers: { Authorization: `Bearer ${access}` } });
  if (res.status === 429 && retry) {
    const wait = Math.min(5, Number(res.headers.get('Retry-After')) || 1);
    await new Promise((r) => setTimeout(r, wait * 1000));
    return spGet(pathOrUrl, params, false);
  }
  if (res.status === 401) {
    disconnectSpotify();
    throw new SpotifyError('expired', 'The Spotify session expired. Connect again.');
  }
  if (res.status === 403) throw new SpotifyError('forbidden', "Spotify refused the request. In Development Mode only accounts added under the app's User Management can use it (and the app owner needs Premium).");
  if (!res.ok) throw new SpotifyError('http', `Spotify error ${res.status}`);
  return res.json();
}

/** [{ id, name, total, image, url, owner }] - the signed-in user's playlists (up to 150). */
export async function getMyPlaylists() {
  const out = [];
  let page = await spGet('/me/playlists', { limit: 50 });
  for (let i = 0; i < 3; i += 1) {
    (page.items || []).forEach((p) => {
      if (!p) return;
      out.push({
        id: p.id,
        name: p.name,
        // The Feb-2026 rename: `tracks` became `items` on playlist objects.
        total: p.items?.total ?? p.tracks?.total ?? 0,
        image: p.images?.[0]?.url ?? '',
        url: p.external_urls?.spotify ?? `https://open.spotify.com/playlist/${p.id}`,
        owner: p.owner?.display_name ?? '',
      });
    });
    if (!page.next) break;
    page = await spGet(page.next);
  }
  return out;
}

/** One playlist row -> our track shape, or null for local files / episodes / removed tracks.
 * Reads `row.item` (Feb 2026) and falls back to `row.track`, which is now a boolean flag. */
export function parseSpotifyRow(row) {
  const it = row?.item && typeof row.item === 'object' ? row.item : row?.track && typeof row.track === 'object' ? row.track : null;
  if (!it || it.type !== 'track' || it.is_local || !it.id) return null;
  const images = it.album?.images ?? [];
  return {
    spotifyId: it.id,
    title: it.name,
    artists: (it.artists ?? []).map((a) => a.name).filter(Boolean),
    album: it.album?.name ?? '',
    durationSec: Math.round((it.duration_ms ?? 0) / 1000),
    coverUrl: (images[1] ?? images[0])?.url ?? '',
    spotifyUrl: it.external_urls?.spotify ?? `https://open.spotify.com/track/${it.id}`,
  };
}

/** Up to 200 tracks of one of the user's own playlists. */
export async function getPlaylistTracks(playlistId) {
  const tracks = [];
  let page = await spGet(`/playlists/${encodeURIComponent(playlistId)}/items`, { limit: 50 });
  for (let i = 0; i < 4; i += 1) {
    (page.items || []).forEach((row) => {
      const t = parseSpotifyRow(row);
      if (t) tracks.push(t);
    });
    if (!page.next) break;
    page = await spGet(page.next);
  }
  return tracks;
}
