# Third-party API integration (YouTube, LRCLIB, Spotify)

What it does: `/import` lets a person bring in a song that is not in the catalogue.
Three external services are **aggregated behind one internal API layer**, so the browser never holds a
secret and every upstream quirk is handled in one place.

```
 Browser (React)                       Vercel functions (api/)                 Upstream
 ───────────────                       ───────────────────────                 ────────
 src/lib/integrations/
   youtube.js   ── parse link, clean title ─┐
   lrclib.js    ── parse LRC, find line     ├─► /api/youtube ─ Firebase token ─► YouTube Data API v3
   spotify.js   ── PKCE, own playlists ─────┘   /api/lyrics  ─ check + cache  ─► LRCLIB (lrclib.net)
   importsStore ── localStorage (+ Firestore)
                                                                                  Spotify Web API  ◄── browser (PKCE, token in sessionStorage)
 YouTube IFrame Player API ◄── visible player (components/import/YouTubeStage.jsx)
```

| Service | Used for | Called from | Credential |
|---|---|---|---|
| YouTube Data API v3 | video metadata, embeddability, duration, finding an upload for a song | server (`api/youtube.js`) | `YOUTUBE_API_KEY` (server env) |
| YouTube IFrame Player API | playback | browser | none (needs a visible player) |
| LRCLIB | plain + synced (LRC) lyrics | server (`api/lyrics.js`) | none; send a User-Agent |
| Spotify Web API | the track list of the user's *own* playlists | browser, PKCE | `VITE_SPOTIFY_CLIENT_ID` (public) |

## Flow

1. **YouTube link** → `parseYouTubeInput` (watch / youtu.be / shorts / music.youtube.com, `?t=1m30s`) →
   `/api/youtube?action=video` → `cleanTrackTitle` ("Artist - Song (Official Video) [4K]" → artist + song) →
   `/api/lyrics` probe → preview → save / play.
2. **Spotify** → Connect (PKCE) → pick one of *your* playlists → metadata rows saved as "Needs a YouTube match".
3. **Matching** (on demand): `/api/youtube?action=search` → candidates ranked by duration closeness,
   title/artist, "Artist – Topic" channels, minus live/remix/loop penalties → auto-accept at score ≥ 70, otherwise the person picks.
4. **Play** → IFrame player + `fetchLyrics` → `findActiveLine` (binary search) highlights the line; click a line to seek; ± offset per song.

## Decisions that differ from the original chat plan (and why)

| Plan said | Reality (checked 10 Dec 2026) | What we do |
|---|---|---|
| Paste any public Spotify playlist link, read it with Client Credentials | Since Feb 2026 `GET /playlists/{id}/items` returns tracks **only for playlists the signed-in user owns/collaborates on** | Authorization Code + PKCE, user's own playlists |
| Read artist `genres` for recommendations | `genres`, `followers`, `popularity` are removed for Development Mode apps (field absent, not empty) | Not used. Genres come from our own data |
| Spotify free key, no limits | Dev Mode: owner needs **Premium**, **≤ 5 authorized users**, one-time email allow-listing; search `limit` max 10; refresh tokens expire | Feature is optional (`VITE_SPOTIFY_CLIENT_ID`), token kept in `sessionStorage` only |
| Hide the YouTube player (0 px) and draw custom audio controls | YouTube API policies: embedded player must be visible, ≥ 200×200; must not separate audio from video; no background play | Visible 16:9 player, never hidden |
| Find videos by scraping (`yt-search`) to save quota | Scraping YouTube breaks the API Terms and is fragile | Official `search.list`, cached, budgeted |
| Use the video thumbnail cropped to a square cover | Policy: the thumbnail must not be altered | Shown uncropped (16:9) |
| "Spotify + YouTube + lyrics in one closed loop" | Spotify Developer Policy III.5 forbids a product "integrated with streams or any other content from another service, including … song lyrics" (effective 7 Jan 2027 for existing developers) | **Your decision** - see "Manual steps / decisions" below |

## Quotas and abuse protection

* YouTube: 10,000 units/day. `videos.list` = 1 unit, `search.list` = 100 units → at most ~100 searches/day in total.
  Mitigations: 24 h in-memory cache, 15 searches/hour per account, `YT_SEARCH_DAILY_LIMIT` (default 90) per server instance,
  matching is manual/"next 5", never automatic for a whole playlist. The in-memory state is per function instance, so it is a
  guard rail, not an exact meter - the real limit is Google's.
* Both proxies require a Firebase ID token (anonymous accounts are fine) so they cannot be used as an open relay.
* LRCLIB: no key; we identify ourselves with `LRCLIB_USER_AGENT`, cache hits for 6 h (server) / 7 days (browser) and misses for 30 min / 1 h.

## Manual steps (cannot be done from code)

1. **Google Cloud** - create/choose a project → enable *YouTube Data API v3* → create an **API key** → restrict it to that API
   → add it in Vercel as `YOUTUBE_API_KEY` (Production + Preview). Redeploy.
2. **Spotify (only if you keep the feature)** - Premium account → https://developer.spotify.com → Create app (Web API) →
   Redirect URIs: `https://<your-domain>/import` and `http://127.0.0.1:5173/import` (Spotify rejects `localhost`; open the dev site
   as `http://127.0.0.1:5173`) → *User Management*: add the email of every account that will use it (max 5) →
   Vercel env `VITE_SPOTIFY_CLIENT_ID` → redeploy. Show the Spotify attribution/link-back (already in the UI) and read the Developer Policy.
3. **Firebase** - publish the new `users/{uid}/imports` rule from `firestore.rules` (Firestore → Rules → paste → Publish). Until then
   imports are saved on the device only (the app tells you). *Anonymous* sign-in must stay enabled (already needed for rooms).
4. **Vercel** - env vars above set for the environment you test in; locally run `vercel dev` (plain `vite` does not serve `/api`).
5. **Verify with real data** (this was built without network access to YouTube/LRCLIB/Spotify, so only logic and mocked responses are tested):
   * 3 embeddable videos, 1 with embedding disabled, 1 age-restricted, 1 region-blocked → badges and error messages.
   * 10 songs in your own language: how many get synced lyrics from LRCLIB; note the hit rate for the thesis.
   * A Spotify playlist of yours with 20+ tracks: match rate of auto-matching vs. manual choice.
6. **Thesis report** - document the policy findings above (they are a good "limitations / legal & ToS" section), the quota maths,
   and the architecture diagram.

## Not done here (next step)

* Using a YouTube item **inside a listening party** (the host's queue and the guests' sync engine are built around the `<audio>`
  element). It needs the same clock-based sync (`src/lib/syncMath.js`) driven by `player.getCurrentTime()/seekTo()` instead, plus the
  Error 100/101/150 → skip-to-next rule. The data shape for it already exists (`adapter.js`, `sourceType: 'youtube'`).
* A shared Firestore cache of matches (`videoId` per song) so each song is searched once for everybody (needs the service-account key).
