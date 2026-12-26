/**
 * JuowMusic recommendation engine (pure JS, no network, no LLM).
 *
 *  1. Implicit feedback  : listening events -> per-track preference score.
 *  2. Time decay         : exponential half-life, so recent taste outweighs old taste.
 *  3. Cold-start         : few events -> lean on decayed popularity + seed preferences.
 *  4. Hybrid (personal)  : Content-Based (cosine on feature tokens) + Item-Based CF
 *                          (cosine on item co-listening vectors), blended by data confidence.
 *  5. Group (/party)     : Least Misery = a track is only as good as its unhappiest member.
 *
 * Everything is a pure function of its inputs so the same maths can be mirrored in the
 * Python evaluation (Precision@K / Recall@K / NDCG@K) and unit-tested without Firebase.
 *
 * Event shape (BOARD v1, `listening_history/{eventId}`), only these fields are read:
 *   { trackId (Firestore doc ID of the song; legacy fallback: songId|slug|id),
 *     eventType: 'play'|'complete'|'skip', listenedDurationMs, trackDurationMs,
 *     completionRatio, contextSource, roomId, timestamp (ms | Date | Firestore Timestamp),
 *     meta: { byHost?: boolean } }
 * Song shape (all optional): { id|slug, artistId|artistName, genres[], tags[], language, mood,
 *     releasedAt }. See `featureTokens`.
 *
 * Ids are strings. `now` is always injectable so results are reproducible in experiments.
 */

// ----------------------------------------------------------------------------
// Config (every knob in one place -> easy to ablate in the evaluation chapter)
// ----------------------------------------------------------------------------
export const DEFAULTS = Object.freeze({
  // implicit feedback (thresholds follow BOARD: play >= 3s, complete >= 0.85, skip 3s-15s)
  playMinMs: 3000,
  completeRatio: 0.85,
  skipMinMs: 3000,
  skipMaxMs: 15000,
  weights: { play: 1, complete: 3, skip: -1.5 },
  repeatBonus: 0.5, // extra weight per log2(repeat count), rewards re-listening
  // time decay
  halfLifeDays: 21,
  // cold start
  coldStartEvents: 8, // < this many usable events -> blend towards popularity/seed
  // hybrid
  neighbours: 30, // top-N similar items kept per item (item-based CF)
  minCoListeners: 1,
  cfShrinkage: 5, // dampens similarity of items with few co-listeners
  // feature token weights for content-based
  featureWeights: { artist: 3, genre: 2, tag: 1, language: 1, mood: 1 },
  // least misery
  misery: { meanTieBreak: 0.05, minMemberScore: null },
});

const DAY_MS = 86400000;

// ----------------------------------------------------------------------------
// Small helpers
// ----------------------------------------------------------------------------
export const songIdOf = (x) => String(x?.trackId ?? x?.songId ?? x?.slug ?? x?.id ?? '');

export function toMillis(ts) {
  if (ts == null) return 0;
  if (typeof ts === 'number') return ts;
  if (ts instanceof Date) return ts.getTime();
  if (typeof ts.toMillis === 'function') return ts.toMillis(); // Firestore Timestamp
  if (typeof ts.seconds === 'number') return ts.seconds * 1000 + Math.floor((ts.nanoseconds || 0) / 1e6);
  const parsed = Date.parse(ts);
  return Number.isNaN(parsed) ? 0 : parsed;
}

function minMax(map) {
  const values = [...map.values()];
  if (!values.length) return map;
  const lo = Math.min(...values);
  const hi = Math.max(...values);
  const out = new Map();
  for (const [k, v] of map) out.set(k, hi === lo ? (hi > 0 ? 1 : 0) : (v - lo) / (hi - lo));
  return out;
}

function cosine(a, b) {
  // a, b: Map<string, number>
  let dot = 0;
  let na = 0;
  let nb = 0;
  for (const v of a.values()) na += v * v;
  for (const v of b.values()) nb += v * v;
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  for (const [k, v] of small) {
    const w = large.get(k);
    if (w) dot += v * w;
  }
  return na && nb ? dot / Math.sqrt(na * nb) : 0;
}

// ----------------------------------------------------------------------------
// 1 + 2. Implicit feedback with time decay
// ----------------------------------------------------------------------------
export function timeDecay(timestampMs, now, halfLifeDays = DEFAULTS.halfLifeDays) {
  const ageDays = Math.max(0, (now - timestampMs) / DAY_MS);
  return 0.5 ** (ageDays / halfLifeDays);
}

/**
 * Raw (undecayed) signal of one event, or 0 when the event must be ignored.
 * - play     : counted only if listened >= 3 s
 * - complete : completionRatio >= 0.85 (counts instead of the play that preceded it)
 * - skip     : negative only for 3-15 s; ignored when a Host skipped in /party
 */
export function eventSignal(ev, cfg = DEFAULTS) {
  const listened = Number(ev.listenedDurationMs) || 0;
  const ratio = Number(ev.completionRatio) || 0;
  const type = ev.eventType ?? ev.type;
  if (type === 'complete' || (type === 'play' && ratio >= cfg.completeRatio)) return cfg.weights.complete;
  if (type === 'play') return listened >= cfg.playMinMs ? cfg.weights.play : 0;
  if (type === 'skip') {
    if (ev.meta?.byHost && (ev.contextSource === 'room' || ev.roomId)) return 0;
    return listened >= cfg.skipMinMs && listened <= cfg.skipMaxMs ? cfg.weights.skip : 0;
  }
  return 0; // 'listen' chunks and unknown types are not preference signals
}

const SAME_LISTEN_MS = 3 * 3600000; // a `complete` this long after a `play` belongs to the same listen

/**
 * The tracker writes TWO events for one listen: `play` at 3 s, then `complete` (85 %) or `skip`.
 * The outcome replaces the `play` it follows (same user + song): finished = 3 (not 1 + 3 + repeat
 * bonus), early skip = -1.5 (not -0.5). A skip that carries no signal (outside 3-15 s) leaves the
 * `play` in place. There is no session id, hence the pairing by order and time window.
 * Run it once on RAW events (a second pass could absorb an older, unrelated `play`).
 */
export function mergeListens(events, cfg = DEFAULTS) {
  const typeOf = (ev) => ev.eventType ?? ev.type;
  const sorted = [...(events || [])].sort(
    (a, b) => toMillis(a.timestamp) - toMillis(b.timestamp) || (typeOf(a) === 'play' ? 0 : 1) - (typeOf(b) === 'play' ? 0 : 1),
  );
  const openPlays = new Map(); // "user|song" -> latest unfinished `play`
  const replaced = new Set();
  for (const ev of sorted) {
    const key = `${ev.userId ?? ''}|${songIdOf(ev)}`;
    if (typeOf(ev) === 'play') {
      openPlays.set(key, ev);
      continue;
    }
    const play = openPlays.get(key);
    const isOutcome = typeOf(ev) === 'complete' || (typeOf(ev) === 'skip' && eventSignal(ev, cfg) < 0);
    if (isOutcome && play && toMillis(ev.timestamp) - toMillis(play.timestamp) <= SAME_LISTEN_MS) replaced.add(play);
    openPlays.delete(key);
  }
  return sorted.filter((ev) => !replaced.has(ev));
}

/**
 * Events -> Map<songId, score>. Score = sum(signal * decay) + repeat bonus, negatives allowed.
 * One listen counts once (see mergeListens).
 */
export function implicitScores(events, { now = Date.now(), cfg = DEFAULTS } = {}) {
  const scores = new Map();
  const positives = new Map();
  for (const ev of mergeListens(events, cfg)) {
    const id = songIdOf(ev);
    if (!id) continue;
    const signal = eventSignal(ev, cfg);
    if (!signal) continue;
    const weighted = signal * timeDecay(toMillis(ev.timestamp), now, cfg.halfLifeDays);
    scores.set(id, (scores.get(id) || 0) + weighted);
    if (signal > 0) positives.set(id, (positives.get(id) || 0) + 1);
  }
  for (const [id, n] of positives) {
    if (n > 1) scores.set(id, scores.get(id) + cfg.repeatBonus * Math.log2(n));
  }
  return scores;
}

/** Number of events that actually carry a preference signal (drives cold-start). */
export function usableEventCount(events, cfg = DEFAULTS) {
  let n = 0;
  for (const ev of mergeListens(events, cfg)) if (songIdOf(ev) && eventSignal(ev, cfg) !== 0) n += 1;
  return n;
}

// ----------------------------------------------------------------------------
// 4a. Content-Based
// ----------------------------------------------------------------------------
/** Song -> Map<token, weight>. Missing fields simply produce fewer tokens. */
export function featureTokens(song, cfg = DEFAULTS) {
  const w = cfg.featureWeights;
  const tokens = new Map();
  const add = (prefix, value, weight) => {
    const v = String(value ?? '').trim().toLowerCase();
    if (v) tokens.set(`${prefix}:${v}`, weight);
  };
  add('artist', song.artistId ?? song.artistName, w.artist);
  (song.genres || []).forEach((g) => add('genre', g, w.genre));
  (song.tags || []).forEach((t) => add('tag', t, w.tag));
  add('language', song.language, w.language);
  add('mood', song.mood, w.mood);
  return tokens;
}

/** User taste vector = sum over listened songs of (preference score x song features). */
export function buildUserVector(scores, songsById, cfg = DEFAULTS) {
  const vec = new Map();
  for (const [id, s] of scores) {
    const song = songsById.get(id);
    if (!song) continue;
    for (const [tok, w] of featureTokens(song, cfg)) vec.set(tok, (vec.get(tok) || 0) + s * w);
  }
  return vec;
}

export function contentBasedScores(userVector, candidates, cfg = DEFAULTS) {
  const out = new Map();
  for (const song of candidates) out.set(songIdOf(song), Math.max(0, cosine(userVector, featureTokens(song, cfg))));
  return out;
}

// ----------------------------------------------------------------------------
// 4b. Item-Based Collaborative Filtering
// ----------------------------------------------------------------------------
/**
 * @param {Map<string, Map<string, number>>} userItemScores  userId -> (songId -> score) for ALL users
 * @returns {Map<string, Array<[string, number]>>} songId -> top-N [neighbourId, similarity]
 * Only positive scores take part (a skip is "not liked", not "similar to what was liked").
 * Build it offline / once per session and reuse; O(sum of per-user profile size^2).
 */
export function buildItemSimilarity(userItemScores, cfg = DEFAULTS) {
  const itemVectors = new Map(); // songId -> Map<userId, score>
  for (const [userId, items] of userItemScores) {
    for (const [songId, s] of items) {
      if (s <= 0) continue;
      if (!itemVectors.has(songId)) itemVectors.set(songId, new Map());
      itemVectors.get(songId).set(userId, s);
    }
  }
  // Co-listeners via inverted user -> items, avoids comparing every item pair.
  const pairs = new Map(); // "a|b" -> { dot, n }
  for (const [, items] of userItemScores) {
    const liked = [...items].filter(([, s]) => s > 0);
    for (let i = 0; i < liked.length; i += 1) {
      for (let j = i + 1; j < liked.length; j += 1) {
        const [a, sa] = liked[i];
        const [b, sb] = liked[j];
        const key = a < b ? `${a}|${b}` : `${b}|${a}`;
        const p = pairs.get(key) || { dot: 0, n: 0 };
        p.dot += sa * sb;
        p.n += 1;
        pairs.set(key, p);
      }
    }
  }
  const norms = new Map();
  for (const [id, vec] of itemVectors) {
    let n = 0;
    for (const v of vec.values()) n += v * v;
    norms.set(id, Math.sqrt(n));
  }
  const neighbours = new Map();
  for (const [key, { dot, n }] of pairs) {
    if (n < cfg.minCoListeners) continue;
    const [a, b] = key.split('|');
    const sim = (dot / (norms.get(a) * norms.get(b))) * (n / (n + cfg.cfShrinkage));
    if (!(sim > 0)) continue;
    for (const [x, y] of [[a, b], [b, a]]) {
      if (!neighbours.has(x)) neighbours.set(x, []);
      neighbours.get(x).push([y, sim]);
    }
  }
  for (const [id, list] of neighbours) neighbours.set(id, list.sort((p, q) => q[1] - p[1]).slice(0, cfg.neighbours));
  return neighbours;
}

/** score(c) = sum_j sim(c, j) * pref(j)  over the user's positively-rated items j. */
export function itemCfScores(userScores, itemSimilarity) {
  const out = new Map();
  for (const [j, pref] of userScores) {
    if (pref <= 0) continue;
    for (const [c, sim] of itemSimilarity.get(j) || []) out.set(c, (out.get(c) || 0) + sim * pref);
  }
  return out;
}

// ----------------------------------------------------------------------------
// 3. Cold start + popularity
// ----------------------------------------------------------------------------
/** Decayed global popularity: every user's positive signal, decayed, summed per song. */
export function popularityScores(allEvents, { now = Date.now(), cfg = DEFAULTS } = {}) {
  const out = new Map();
  for (const ev of mergeListens(allEvents, cfg)) {
    const id = songIdOf(ev);
    const signal = eventSignal(ev, cfg);
    if (!id || signal <= 0) continue;
    out.set(id, (out.get(id) || 0) + signal * timeDecay(toMillis(ev.timestamp), now, cfg.halfLifeDays));
  }
  return out;
}

/** 0 = brand new user, 1 = enough history to trust personal signals. */
export const confidence = (usableEvents, cfg = DEFAULTS) => Math.min(1, usableEvents / cfg.coldStartEvents);

// ----------------------------------------------------------------------------
// 4. Hybrid personal recommendation
// ----------------------------------------------------------------------------
/**
 * Score every candidate for ONE user (normalised to 0..1, higher = better).
 *
 * @param {object} p
 * @param {Array}  p.events          this user's listening events
 * @param {Array}  p.songs           candidate catalogue (songs with features)
 * @param {Map}    [p.itemSimilarity] from buildItemSimilarity (omit -> content-based only)
 * @param {Map}    [p.popularity]    from popularityScores (used for cold-start)
 * @param {Array}  [p.seedArtists]   onboarding / followed artist ids|names for a brand-new user
 * @returns {{ scores: Map<string, number>, parts: Map<string, object>, confidence: number }}
 */
export function hybridScores({ events, songs, itemSimilarity, popularity, seedArtists = [], now = Date.now(), cfg = DEFAULTS }) {
  const songsById = new Map(songs.map((s) => [songIdOf(s), s]));
  const userScores = implicitScores(events, { now, cfg });
  const conf = confidence(usableEventCount(events, cfg), cfg);

  // seed preferences behave like a weak, undecayed listening history
  const vec = buildUserVector(userScores, songsById, cfg);
  for (const a of seedArtists) {
    const tok = `artist:${String(a).toLowerCase()}`;
    vec.set(tok, (vec.get(tok) || 0) + 1 * cfg.featureWeights.artist * (1 - conf));
  }

  const cb = minMax(contentBasedScores(vec, songs, cfg));
  const cf = itemSimilarity ? minMax(itemCfScores(userScores, itemSimilarity)) : new Map();
  const pop = popularity ? minMax(popularity) : new Map();

  // alpha: weight of CF inside the personal part. Grows with data, 0 if no similarity matrix.
  const alpha = itemSimilarity ? 0.6 * conf : 0;
  const scores = new Map();
  const parts = new Map();
  for (const song of songs) {
    const id = songIdOf(song);
    const personal = (1 - alpha) * (cb.get(id) || 0) + alpha * (cf.get(id) || 0);
    const final = conf * personal + (1 - conf) * (0.5 * (pop.get(id) || 0) + 0.5 * (cb.get(id) || 0));
    scores.set(id, final);
    parts.set(id, { cb: cb.get(id) || 0, cf: cf.get(id) || 0, pop: pop.get(id) || 0 });
  }
  return { scores, parts, confidence: conf };
}

function rank(scores, k, exclude = new Set()) {
  return [...scores]
    .filter(([id]) => !exclude.has(id))
    .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1)) // deterministic ties
    .slice(0, k)
    .map(([songId, score]) => ({ songId, score }));
}

/**
 * Top-K for one user. Tracks the user already heard a lot are excluded by default.
 * @returns {Array<{songId, score}>}
 */
export function recommendForUser(input, k = 20, { excludeListened = true } = {}) {
  const { scores } = hybridScores(input);
  const exclude = new Set();
  if (excludeListened) {
    for (const [id, s] of implicitScores(input.events, { now: input.now, cfg: input.cfg })) if (s > 0) exclude.add(id);
  }
  return rank(scores, k, exclude);
}

// ----------------------------------------------------------------------------
// 5. Group recommendation for /party: Least Misery
// ----------------------------------------------------------------------------
const TASTE_MAX_ARTISTS = 12; // keep in step with isTasteSummary() in firestore.rules
const TASTE_MAX_GENRES = 8;
const clampWeight = (v) => Math.max(-1, Math.min(1, Number(v) || 0));

/**
 * Compact, shareable taste profile: only artist / genre weights in [-1, 1], never song ids,
 * timestamps or events. Returns null when there is nothing to say.
 * @returns {null | {v:1, n:number, artists:Object<string,number>, genres:Object<string,number>}}
 */
export function summarizeTaste({ events, songs, seedArtists = [], seedGenres = [], now = Date.now(), cfg = DEFAULTS }) {
  const songsById = new Map(songs.map((s) => [songIdOf(s), s]));
  const n = usableEventCount(events, cfg);
  const seedWeight = 1 - confidence(n, cfg);
  const keyOf = (v) => String(v ?? '').trim().toLowerCase();
  const artists = new Map();
  const genres = new Map();
  const bump = (map, key, v) => {
    if (keyOf(key)) map.set(keyOf(key), (map.get(keyOf(key)) || 0) + v);
  };
  for (const [id, score] of implicitScores(events, { now, cfg })) {
    const song = songsById.get(id);
    if (!song) continue;
    bump(artists, song.artistId ?? song.artistName, score);
    (song.genres || []).forEach((g) => bump(genres, g, score));
  }
  const compact = (map, seeds, max) => {
    const scale = Math.max(0, ...[...map.values()].map(Math.abs)) || 1;
    const out = new Map([...map].map(([k, v]) => [k, v / scale]));
    if (seedWeight > 0) {
      for (const seed of seeds.map(keyOf).filter(Boolean)) out.set(seed, Math.max(out.get(seed) || 0, seedWeight));
    }
    return Object.fromEntries(
      [...out]
        .map(([k, v]) => [k, Math.round(v * 100) / 100])
        .filter(([, v]) => v !== 0)
        .sort((a, b) => Math.abs(b[1]) - Math.abs(a[1]) || (a[0] < b[0] ? -1 : 1))
        .slice(0, max),
    );
  };
  const a = compact(artists, seedArtists, TASTE_MAX_ARTISTS);
  const g = compact(genres, seedGenres, TASTE_MAX_GENRES);
  if (!Object.keys(a).length && !Object.keys(g).length) return null;
  return { v: 1, n: Math.min(n, cfg.coldStartEvents), artists: a, genres: g };
}

/** One member's score per song from their shared summary. 0.5 = neutral, below = disliked.
 * The summary is written by another client, so it is capped and clamped here. */
function tasteScores(taste, songs, popularity, cfg) {
  const vec = new Map();
  const load = (obj, prefix, weight, max) => {
    for (const [k, v] of Object.entries(obj || {}).slice(0, max)) vec.set(`${prefix}:${k}`, clampWeight(v) * weight);
  };
  load(taste.artists, 'artist', cfg.featureWeights.artist, TASTE_MAX_ARTISTS);
  load(taste.genres, 'genre', cfg.featureWeights.genre, TASTE_MAX_GENRES);
  const conf = confidence(Math.max(0, Number(taste.n) || 0), cfg);
  const top = Math.max(0, ...(popularity?.values() ?? [])) || 1;
  return new Map(
    songs.map((song) => {
      const id = songIdOf(song);
      const match = (cosine(vec, featureTokens(song, cfg)) + 1) / 2;
      const pop = (popularity?.get(id) || 0) / top;
      return [id, conf * match + (1 - conf) * (0.5 * pop + 0.5 * match)];
    }),
  );
}

/**
 * score_group(c) = min over members m of score_m(c)   (+ small mean tie-break)
 * A song one member would hate cannot win just because the others love it.
 *
 * @param {object} p
 * @param {Array<{userId:string, taste?:object, events?:Array}>} p.members a shared taste summary
 *   (live rooms) or raw events (offline evaluation). Members with neither are not counted.
 * @param {Array}  p.songs / p.itemSimilarity / p.popularity  same as hybridScores
 * @param {Iterable<string>} [p.excludeSongIds] e.g. current queue / already played in the room
 * @param {number} [p.maxPerArtist] spreads artists; relaxed when the list would be too short
 */
export function recommendForRoom({ members, songs, itemSimilarity, popularity, excludeSongIds = [], maxPerArtist = 2, now = Date.now(), cfg = DEFAULTS }, k = 20) {
  const perMember = [];
  for (const m of members || []) {
    if (m.taste) perMember.push(tasteScores(m.taste, songs, popularity, cfg));
    else if (m.events) perMember.push(hybridScores({ events: m.events, songs, itemSimilarity, popularity, now, cfg }).scores);
  }
  if (!perMember.length) return [];
  const { meanTieBreak, minMemberScore } = cfg.misery;
  const group = new Map();
  const detail = new Map();
  for (const song of songs) {
    const id = songIdOf(song);
    const vals = perMember.map((scores) => scores.get(id) || 0);
    const min = Math.min(...vals);
    if (minMemberScore != null && min < minMemberScore) continue; // optional hard veto
    const mean = vals.reduce((a, b) => a + b, 0) / vals.length;
    group.set(id, min + meanTieBreak * mean);
    detail.set(id, { min, mean, perMember: vals });
  }
  const artistOf = new Map(songs.map((s) => [songIdOf(s), s.artistId ?? s.artistName]));
  const used = new Map();
  const spread = [];
  const overflow = [];
  for (const r of rank(group, group.size, new Set(excludeSongIds))) {
    const artist = artistOf.get(r.songId);
    const count = used.get(artist) || 0;
    (count < maxPerArtist ? spread : overflow).push(r);
    used.set(artist, count + 1);
  }
  return [...spread, ...overflow].slice(0, k).map((r) => ({ ...r, ...detail.get(r.songId) }));
}

// ----------------------------------------------------------------------------
// Baselines for the Python / offline evaluation (same input format as above)
// ----------------------------------------------------------------------------
export const baselines = {
  /** Most popular (decayed) songs, same list for everyone. */
  popularity: (popularity, k, exclude = new Set()) => rank(popularity, k, exclude),
  /** Deterministic pseudo-random order from a seed (mulberry32), for a reproducible lower bound. */
  random: (songs, k, seed = 42, exclude = new Set()) => {
    let a = seed >>> 0;
    const rnd = () => {
      a = (a + 0x6d2b79f5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    const scores = new Map(songs.map((s) => [songIdOf(s), rnd()]));
    return rank(scores, k, exclude);
  },
};
