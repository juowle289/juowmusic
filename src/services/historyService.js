import { addDoc, collection, serverTimestamp } from 'firebase/firestore';
import { db } from '@/firebaseFirestore';
import { getPlaybackSource } from '@/utils/playbackEngine';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { isHostOfParty } from '@/lib/party';

/* ============================================================================
 * listening_history  (schema v1, append-only) - what the recommender learns from.
 *
 *   listening_history/{eventId}
 *     schemaVersion        1
 *     userId               account that listened (Firestore auth uid)
 *     trackId              the song's id: its Firestore document id (for a catalogue song that is
 *                          its slug) or 'yt_<videoId>' for a YouTube import. Never written as `slug`.
 *     mediaSource          'audio' | 'youtube'
 *     contextSource        'personal' | 'room' | 'recommendation' | 'search'
 *     roomId               party id when contextSource === 'room', else null
 *     eventType            'play' | 'complete' | 'skip'
 *     listenedDurationMs   real listening time (seeks and pauses do not count)
 *     trackDurationMs      length of the song
 *     completionRatio      listenedDurationMs / trackDurationMs, 0..1
 *     timestamp            serverTimestamp()
 *     meta                 small free-form map (title, artist, ...)
 *
 * Which events are worth keeping (HISTORY_RULES):
 *   play      listened >= 3 s           it was really started, not just pressed
 *   complete  completionRatio >= 0.85   listened through (the last seconds are often silence)
 *   skip      3 s <= listened <= 15 s   an early "not for me" - under 3 s it never started, over
 *                                       15 s the person gave it a fair listen (no clear signal)
 *   ... and a skip the HOST makes in a room is dropped, not stored with a flag: it steers the room
 *   for everyone, it says nothing about the host's own taste.
 * Everything else is discarded BEFORE it reaches Firestore.
 *
 * This is the recommender's feed. The profile statistics (streak, top songs, minutes) keep using
 * users/{uid}/listeningEvents (utils/listeningHistory.js) - a different collection on purpose.
 * ========================================================================= */

export const HISTORY_COLLECTION = 'listening_history';
export const HISTORY_SCHEMA_VERSION = 1;
export const EVENT_TYPES = Object.freeze(['play', 'complete', 'skip']);
export const CONTEXT_SOURCES = Object.freeze(['personal', 'room', 'recommendation', 'search']);

export const HISTORY_RULES = Object.freeze({
  PLAY_MIN_MS: 3000,
  COMPLETE_MIN_RATIO: 0.85,
  SKIP_MIN_MS: 3000,
  SKIP_MAX_MS: 15000,
});

const META_MAX_KEYS = 12;
const META_MAX_STRING = 200;

const toMs = (v) => (Number.isFinite(v) && v > 0 ? v : 0);
const round4 = (v) => Math.round(v * 10000) / 10000;

/**
 * Applies the rules above. Pure: no I/O, so it can be unit-tested and reused by anything that
 * wants to know whether an event "counts".
 *
 * @param {object} e
 * @param {'play'|'complete'|'skip'} e.eventType
 * @param {'personal'|'room'|'recommendation'|'search'} e.contextSource
 * @param {number} e.listenedDurationMs
 * @param {number} e.trackDurationMs
 * @param {boolean} [e.isHostAction] the person who triggered it is the room's host
 * @returns {{ ok: boolean, reason?: string, completionRatio: number }}
 */
export function evaluateHistoryEvent({ eventType, contextSource, listenedDurationMs, trackDurationMs, isHostAction = false }) {
  const listened = toMs(listenedDurationMs);
  const duration = toMs(trackDurationMs);
  const completionRatio = duration > 0 ? Math.min(1, listened / duration) : 0;
  const reject = (reason) => ({ ok: false, reason, completionRatio });
  const accept = { ok: true, completionRatio };

  if (!EVENT_TYPES.includes(eventType)) return reject('unknown-event-type');
  if (!CONTEXT_SOURCES.includes(contextSource)) return reject('unknown-context-source');

  if (eventType === 'play') {
    return listened >= HISTORY_RULES.PLAY_MIN_MS ? accept : reject('play-too-short');
  }

  if (eventType === 'complete') {
    if (duration <= 0) return reject('unknown-track-duration');
    return completionRatio >= HISTORY_RULES.COMPLETE_MIN_RATIO ? accept : reject('not-completed');
  }

  // skip
  if (contextSource === 'room' && isHostAction) return reject('host-skip-in-room');
  if (listened < HISTORY_RULES.SKIP_MIN_MS) return reject('skip-before-play');
  if (listened > HISTORY_RULES.SKIP_MAX_MS) return reject('skip-after-fair-listen');
  return accept;
}

/** `meta` is a small map of primitives: Firestore refuses `undefined`, and a document must not grow unbounded. */
function cleanMeta(meta) {
  const out = {};
  if (!meta || typeof meta !== 'object') return out;
  for (const [key, value] of Object.entries(meta).slice(0, META_MAX_KEYS)) {
    if (typeof value === 'string') out[key] = value.slice(0, META_MAX_STRING);
    else if (typeof value === 'number' && Number.isFinite(value)) out[key] = value;
    else if (typeof value === 'boolean') out[key] = value;
  }
  return out;
}

/**
 * The document for an event that passed evaluateHistoryEvent(), without its server timestamp.
 * Pure.
 */
export function buildHistoryEvent(input, completionRatio) {
  const { userId, trackId, mediaSource, contextSource, roomId, eventType, listenedDurationMs, trackDurationMs, meta } = input;
  return {
    schemaVersion: HISTORY_SCHEMA_VERSION,
    userId,
    trackId: String(trackId),
    mediaSource,
    contextSource,
    roomId: contextSource === 'room' && roomId ? String(roomId) : null,
    eventType,
    listenedDurationMs: Math.round(toMs(listenedDurationMs)),
    trackDurationMs: Math.round(toMs(trackDurationMs)),
    completionRatio: round4(completionRatio),
    meta: cleanMeta(meta),
  };
}

/**
 * Filters one event and, if it counts, appends it to listening_history. Never throws - history
 * must never get in the way of playback.
 *
 * @returns {Promise<{ recorded: boolean, id?: string, reason?: string }>}
 */
export async function recordHistoryEvent(input) {
  if (!input?.userId) return { recorded: false, reason: 'no-user' };
  if (!input.trackId) return { recorded: false, reason: 'no-track' };
  if (input.mediaSource !== 'audio' && input.mediaSource !== 'youtube') return { recorded: false, reason: 'unknown-media-source' };

  const verdict = evaluateHistoryEvent(input);
  if (!verdict.ok) return { recorded: false, reason: verdict.reason };

  try {
    const ref = await addDoc(collection(db, HISTORY_COLLECTION), {
      ...buildHistoryEvent(input, verdict.completionRatio),
      timestamp: serverTimestamp(),
    });
    return { recorded: true, id: ref.id };
  } catch (error) {
    console.error('[juowmusic] Failed to record listening history:', error);
    return { recorded: false, reason: 'write-failed' };
  }
}

// Position jumps bigger than this between two ticks are a seek (or a throttled background tab),
// not listening: they must not be counted as listened time.
const MAX_TICK_GAP_S = 2;

/**
 * Follows ONE song from the moment it starts and turns the player's position into the events
 * above - exactly once each: `play` when 3 s have really been listened, `complete` at 85 %,
 * `skip` when told so. Framework-free: feed it from the player's timeupdate.
 *
 *   const session = new ListeningSession({ userId, song, contextSource: 'room', roomId, isHost });
 *   session.tick(positionSec, durationSec);   // on every timeupdate while playing
 *   session.skip();                           // the listener moved on (a host passes isHost: true)
 *
 * A song nothing can play (getPlaybackSource kind 'none') is ignored.
 */
export class ListeningSession {
  constructor({ userId, song, contextSource = 'personal', roomId = null, isHost = false, meta = {}, record = recordHistoryEvent }) {
    const source = getPlaybackSource(song);
    this.inert = !userId || !song?.slug || source.kind === 'none';
    this.base = {
      userId,
      trackId: song?.slug,
      mediaSource: source.kind,
      contextSource,
      roomId,
      meta: { songTitle: song?.songTitle, artistName: song?.artistName, ...meta },
    };
    this.isHost = isHost;
    this.record = record;
    this.trackDurationMs = toMs((song?.durationSec ?? 0) * 1000);
    this.listenedMs = 0;
    this.lastPosition = null;
    this.played = false;
    this.completed = false;
    this.ended = false;
  }

  /** Call on every timeupdate while the song is playing. `playing` false = paused: nothing counts. */
  tick(positionSec, durationSec, playing = true) {
    if (this.inert || this.ended) return;
    if (Number.isFinite(durationSec) && durationSec > 0) this.trackDurationMs = durationSec * 1000;

    const last = this.lastPosition;
    this.lastPosition = positionSec;
    if (!playing || last === null || !Number.isFinite(positionSec)) return;
    const gap = positionSec - last;
    if (gap > 0 && gap <= MAX_TICK_GAP_S) this.listenedMs += gap * 1000;

    if (!this.played && this.listenedMs >= HISTORY_RULES.PLAY_MIN_MS) {
      this.played = true;
      this.emit('play');
    }
    if (!this.completed && this.trackDurationMs > 0 && this.listenedMs / this.trackDurationMs >= HISTORY_RULES.COMPLETE_MIN_RATIO) {
      this.completed = true;
      this.emit('complete');
    }
  }

  /** The listener moved on before the song ended. Logged only if it is an "early skip" (see rules). */
  skip({ isHost = this.isHost } = {}) {
    if (this.inert || this.ended) return;
    this.emit('skip', isHost);
    this.ended = true;
  }

  /** The song is over (or the player left it) without a skip: no further events. */
  end() {
    this.ended = true;
  }

  emit(eventType, isHostAction = false) {
    this.record({
      ...this.base,
      eventType,
      listenedDurationMs: this.listenedMs,
      trackDurationMs: this.trackDurationMs,
      isHostAction,
    });
  }
}

/* ---------------------------------------------------------------------------
 * Wiring: ONE tracker for the whole app, fed by the player store
 * ------------------------------------------------------------------------ */

const PARTY_PATH = /^\/party\/([^/?#]+)/;
// A song that changes when it was already this close to its end ran out by itself.
const NATURAL_END_S = 2;

function contextFor(pathname) {
  const room = PARTY_PATH.exec(pathname || '');
  if (room) return { contextSource: 'room', roomId: room[1], isHost: isHostOfParty(room[1]) };
  // `recommendation` / `search` need to know WHERE a song was picked from; the player store does
  // not carry that yet, so everything outside a room is `personal` for now.
  return { contextSource: 'personal', roomId: null, isHost: false };
}

/**
 * Turns the player store (current song, position, playing) into listening_history events - for the
 * personal player and for /party alike, since both play through the same store. Only signed-in
 * accounts are logged (`userId` null = nothing is sent; anonymous party guests count as signed out).
 *
 *   const tracker = createHistoryTracker();
 *   tracker.setContext({ userId, pathname });   // whenever the account or the route changes
 *   tracker.stop();
 *
 * What counts as a skip: the song changed while it was neither finished nor within 2 s of its end,
 * so a natural end (or the crossfade hand-over) is not a skip. In a room only the host steers:
 * a host's skip goes through ListeningSession.skip() and is dropped by the rules; a guest's song
 * changes are the host's doing, so they just end the session.
 */
export function createHistoryTracker({ store = usePlayerStore, record = recordHistoryEvent } = {}) {
  let ctx = { userId: null, pathname: '/' };
  let where = contextFor('/');
  let session = null;
  let sessionSlug = null;
  let staleDuration = 0; // the store still holds the PREVIOUS song's length until the new one loads
  let lastPosition = 0;
  let lastDuration = 0;

  const open = (state) => {
    const song = state.currentSong;
    sessionSlug = song?.slug ?? null;
    staleDuration = state.duration;
    lastPosition = state.currentTime;
    lastDuration = 0;
    session = song ? new ListeningSession({ userId: ctx.userId, song, ...where, record }) : null;
  };

  /** reason 'song': the song changed. 'context': same song, new account / room / repeat - not a skip. */
  const close = (reason) => {
    if (!session) return;
    const ranOut = session.completed || (lastDuration > 0 && lastPosition >= lastDuration - NATURAL_END_S);
    if (reason === 'song' && !ranOut && (where.contextSource !== 'room' || where.isHost)) session.skip();
    else session.end();
    session = null;
  };

  const onState = (state, prev) => {
    if ((state.currentSong?.slug ?? null) !== sessionSlug) {
      close('song');
      open(state);
      return;
    }
    if (!session) return;
    if (state.currentTime === prev.currentTime && state.isPlaying === prev.isPlaying && state.duration === prev.duration) return;

    // A finished song that starts over (repeat one) is a new listen.
    if (session.completed && state.currentTime + 5 < lastPosition) {
      close('context');
      open(state);
      return;
    }
    const duration = state.duration !== staleDuration ? state.duration : (state.currentSong?.durationSec ?? 0);
    lastPosition = state.currentTime;
    lastDuration = duration;
    session.tick(state.currentTime, duration, state.isPlaying);
  };

  const unsubscribe = store.subscribe(onState);
  open(store.getState());

  return {
    setContext(next) {
      const nextWhere = contextFor(next.pathname);
      const sameWhere = nextWhere.contextSource === where.contextSource && nextWhere.roomId === where.roomId;
      const sameUser = (next.userId ?? null) === ctx.userId;
      ctx = { userId: next.userId ?? null, pathname: next.pathname };
      where = nextWhere;
      if (sameWhere && sameUser) return;
      // A different account or room is a different listen: start a fresh session for the song that is on.
      close('context');
      open(store.getState());
    },
    stop() {
      unsubscribe();
      close('context');
    },
  };
}
