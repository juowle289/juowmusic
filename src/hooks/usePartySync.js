import { useEffect, useRef, useState } from 'react';
import {
  addDoc,
  collection,
  doc,
  limit,
  onSnapshot,
  orderBy,
  query,
  serverTimestamp,
  setDoc,
} from 'firebase/firestore';
import { db } from '@/firebaseFirestore';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { getServerNow, startClockSync, useClockStore } from '@/lib/clockSync';
import { usePartyMetrics } from '@/lib/partyMetrics';
import { expectedPosition, planCorrection, smoothDrift, SYNC_PARAMS, YT_SYNC_PARAMS, IOS_SYNC_PARAMS } from '@/lib/syncMath';
import { isIOSDevice } from '@/utils/playbackEngine';
import { isYouTubeSong, partySongFields } from '@/lib/partySong';
import { ensureFirebaseUser } from '@/lib/ensureAuth';
import { usePartyHostStore } from '@/lib/partyHostStore';

const HEARTBEAT_MS = 4000;

/** Drops `undefined` values (recursively) - Firestore rejects them. */
const defined = (v) => {
  if (Array.isArray(v)) return v.map(defined);
  if (v && typeof v === 'object' && Object.getPrototypeOf(v) === Object.prototype) {
    return Object.fromEntries(Object.entries(v).filter(([, x]) => x !== undefined).map(([k, x]) => [k, defined(x)]));
  }
  return v;
};
// After a hard seek, wait this long (params.settleMs) before judging drift again: the element
// needs a moment to land on the new position - longer on iPhone, which re-buffers.
/** Steering parameters for this device and song (see syncMath). A YouTube video is corrected by
 * seeks alone and loosely; an iPhone never gets its playbackRate touched and seeks rarely. */
function syncParamsFor(song) {
  if (isYouTubeSong(song)) return YT_SYNC_PARAMS;
  return isIOSDevice() ? IOS_SYNC_PARAMS : SYNC_PARAMS;
}
// How often a guest compares its playback with the host's extrapolated position.
const CONTROL_MS = 250;
// A host-initiated jump (scrub) bigger than this is broadcast immediately.
const HOST_SEEK_JUMP_SECONDS = 1.2;
// Firestore rules refuse a second room update within 500 ms of the last one (spam
// guard), so the host coalesces bursts of changes into at most one write per 600 ms.
const MIN_PUSH_GAP_MS = 600;

/**
 * Keeps a Listening Party room's Firestore doc and chat messages in sync
 * with the local player.
 *
 * - Host: pushes local play/pause/track-change/position to Firestore
 *   (immediately on meaningful changes, plus a periodic heartbeat so
 *   latecomers and drift correction both work).
 * - Guest: the reverse - watches the Firestore doc and drives the local
 *   `usePlayerStore` (via `requestSeek`, which also switches tracks) to
 *   match, correcting for the network/processing delay between when the
 *   host's update was written and when it's read by computing elapsed time
 *   against the write's server timestamp.
 */
export function usePartySync(partyId, role, displayName) {
  const [party, setParty] = useState(null);
  const [messages, setMessages] = useState([]);

  useEffect(() => {
    if (!partyId) return undefined;
    const partyRef = doc(db, 'parties', partyId);
    const unsubParty = onSnapshot(
      partyRef,
      (snap) => setParty(snap.exists() ? snap.data() : null),
      () => setParty(null),
    );

    const messagesQuery = query(collection(db, 'parties', partyId, 'messages'), orderBy('createdAt', 'asc'), limit(200));
    const unsubMessages = onSnapshot(messagesQuery, (snap) => {
      setMessages(snap.docs.map((d) => ({ id: d.id, ...d.data() })));
    });

    return () => {
      unsubParty();
      unsubMessages();
    };
  }, [partyId]);

  // A host who reloads the page gets their queue / autoplay mode back from the room.
  useEffect(() => {
    if (role === 'host' && party) usePartyHostStore.getState().hydrate(partyId, party);
  }, [role, partyId, party]);

  // --- Clock: every participant estimates its offset to the shared clock ----
  useEffect(() => {
    if (!partyId) return undefined;
    return startClockSync();
  }, [partyId]);

  // --- Guest: follow the host ---------------------------------------------
  // Where the host is "now" is extrapolated on the shared reference clock from
  // the state it broadcast: position + (now - sampledAt). Rooms written by an
  // older build have no `sampledAt`; those fall back to the Firestore write
  // time, which is only as accurate as this device's own clock.
  const partyRef = useRef(null);
  partyRef.current = party;
  const lastSeekAtRef = useRef(0);
  const appliedRateRef = useRef(1);
  // State of the correction planner (see syncMath.planCorrection) and the smoothed drift.
  const planRef = useRef({ overCount: 0, seekTimes: [], lastSeekAt: -Infinity, first: true });
  const driftEmaRef = useRef(null);

  const hostExpected = (p) => {
    const sync = usePlayerStore.getState().syncApi;
    const guestLatency = sync?.getOutputLatency?.() ?? 0;
    const trim = usePartyMetrics.getState().manualTrimMs;
    // A guest with a laggier output (Bluetooth) must run ahead by the difference
    // so both rooms HEAR the same moment.
    const latencyShift = (guestLatency - (p.outputLatency ?? 0) + trim) / 1000;
    if (typeof p.sampledAt === 'number') {
      return expectedPosition({ position: p.position ?? 0, sampledAt: p.sampledAt, isPlaying: p.isPlaying }, getServerNow()) + latencyShift;
    }
    // A room written by an older build has no `sampledAt`. Its `updatedAt` is a Firestore SERVER
    // timestamp, so it is compared with the shared (offset-corrected) clock - never with the raw
    // Date.now(), which would put this device's own clock error straight into the position. A write
    // that is still pending has no server time yet (null): then the position as written is the best
    // there is, instead of guessing from a local estimate.
    const writtenAt = typeof p.updatedAt?.toMillis === 'function' ? p.updatedAt.toMillis() : null;
    const elapsed = p.isPlaying && writtenAt ? Math.max(0, getServerNow() - writtenAt) / 1000 : 0;
    return Math.max(0, (p.position ?? 0) + elapsed) + latencyShift;
  };

  // Song / play-pause changes arrive as snapshots.
  useEffect(() => {
    if (role !== 'guest' || !party?.song) return;
    const store = usePlayerStore.getState();
    if (store.currentSong?.slug !== party.song.slug) {
      store.requestSeek(Math.max(0, hostExpected(party)), party.song);
      store.setPlaying(party.isPlaying);
      lastSeekAtRef.current = performance.now();
      // New song: this guest is somewhere else entirely, so the first correction may seek at once.
      planRef.current = { overCount: 0, seekTimes: [], lastSeekAt: -Infinity, first: true };
      driftEmaRef.current = null;
      return;
    }
    if (party.isPlaying !== store.isPlaying) store.setPlaying(party.isPlaying);
    if (!party.isPlaying) {
      store.syncApi?.setPlaybackRate(1);
      appliedRateRef.current = 1;
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [party?.song?.slug, party?.isPlaying, role]);

  // Continuous control loop: measure drift, then nudge playbackRate or seek.
  useEffect(() => {
    if (role !== 'guest') return undefined;
    const metrics = usePartyMetrics.getState();
    metrics.reset();
    const id = setInterval(() => {
      const p = partyRef.current;
      const store = usePlayerStore.getState();
      const sync = store.syncApi;
      if (!p?.song || !p.isPlaying || !sync || store.currentSong?.slug !== p.song.slug) return;
      const params = syncParamsFor(store.currentSong);
      if (performance.now() - lastSeekAtRef.current < params.settleMs) return;
      // Guests don't control playback: if something paused it locally, resume.
      if (!store.isPlaying) {
        store.setPlaying(true);
        return;
      }

      const expected = hostExpected(p);
      const drift = sync.getCurrentTime() - expected; // seconds, + = guest ahead (raw, for the log)
      // Decide on a smoothed value so one noisy reading (iOS updates currentTime in
      // coarse steps) can neither trigger a seek nor a rate flip. A fresh join uses
      // the raw value: it is a real jump, not noise.
      const planState = planRef.current;
      driftEmaRef.current = planState.first ? drift : smoothDrift(driftEmaRef.current, drift);
      // Which steering applies (YouTube / iPhone / everything else) is decided in syncParamsFor.
      const plan = planCorrection(driftEmaRef.current, performance.now(), planState, params);
      planRef.current = plan.state;
      const decision = plan;

      let rateChanged = false;
      if (decision.action === 'seek') {
        store.requestSeek(Math.max(0, expected));
        lastSeekAtRef.current = performance.now();
        driftEmaRef.current = null; // the old measurement no longer describes the new position
        sync.setPlaybackRate(1);
        appliedRateRef.current = 1;
      } else if (Math.abs(decision.rate - appliedRateRef.current) > 0.002) {
        sync.setPlaybackRate(decision.rate);
        appliedRateRef.current = decision.rate;
        rateChanged = true;
      }
      // `local` and `expected` (s) are kept next to the drift so the diagnostics panel can show WHERE
      // an error comes from: expected vs the host's own clock = the clock maths; local vs expected
      // = how this device actually plays.
      usePartyMetrics.getState().record({ t: Date.now(), drift: drift * 1000, rate: appliedRateRef.current, action: decision.action, rateChanged, local: expected + drift, expected });
    }, CONTROL_MS);
    return () => {
      clearInterval(id);
      usePlayerStore.getState().syncApi?.setPlaybackRate(1);
      appliedRateRef.current = 1;
      planRef.current = { overCount: 0, seekTimes: [], lastSeekAt: -Infinity, first: true };
      driftEmaRef.current = null;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [role]);

  // --- Host: broadcast local state ----------------------------------------
  useEffect(() => {
    if (role !== 'host' || !partyId) return undefined;
    const partyRef = doc(db, 'parties', partyId);

    const push = () => {
      const s = usePlayerStore.getState();
      if (!s.currentSong) return;
      // Wait until this host's queue/autoplay were loaded from the room, or a page
      // reload would overwrite the saved queue with an empty one.
      if (usePartyHostStore.getState().partyId !== partyId) return;
      setDoc(
        partyRef,
        {
          song: partySongFields(s.currentSong),
          isPlaying: s.isPlaying,
          // Position read from the audio element itself, stamped with the shared
          // reference clock at the moment it was read (not when it is received).
          position: s.syncApi?.getCurrentTime?.() ?? s.currentTime,
          sampledAt: getServerNow(),
          outputLatency: s.syncApi?.getOutputLatency?.() ?? 0,
          queue: defined(usePartyHostStore.getState().queue),
          autoplay: usePartyHostStore.getState().autoplay,
          clockQuality: useClockStore.getState().quality,
          // (Re)opening the room clears a previous "host left" mark.
          ended: false,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      )
        .then(() => window.dispatchEvent(new CustomEvent('juow:party-push', { detail: null })))
        .catch((error) => {
          // Not swallowed any more: if the room stops updating, the host sees why.
          console.warn('[party] could not update the room:', error);
          window.dispatchEvent(new CustomEvent('juow:party-push', { detail: error?.message || String(error) }));
        });
    };

    // Leading + trailing throttle: the first change goes out at once, a burst
    // (song change + play + position jump...) is merged into one trailing write.
    let lastPushAt = 0;
    let trailing = null;
    const throttledPush = () => {
      const wait = lastPushAt + MIN_PUSH_GAP_MS - performance.now();
      if (wait <= 0) {
        lastPushAt = performance.now();
        push();
      } else if (!trailing) {
        trailing = setTimeout(() => {
          trailing = null;
          lastPushAt = performance.now();
          push();
        }, wait);
      }
    };

    throttledPush();
    const unsubscribeStore = usePlayerStore.subscribe((state, prevState) => {
      const jumped = Math.abs(state.currentTime - prevState.currentTime) > HOST_SEEK_JUMP_SECONDS;
      if (state.currentSong?.slug !== prevState.currentSong?.slug || state.isPlaying !== prevState.isPlaying || jumped) {
        throttledPush();
      }
    });
    // Queue / autoplay edits are broadcast too.
    const unsubscribeHost = usePartyHostStore.subscribe((state, prev) => {
      if (state.queue !== prev.queue || state.autoplay !== prev.autoplay) throttledPush();
    });
    const heartbeat = setInterval(throttledPush, HEARTBEAT_MS);
    return () => {
      unsubscribeStore();
      unsubscribeHost();
      clearInterval(heartbeat);
      clearTimeout(trailing);
      // The host leaving the room (Leave button, navigating away, ...) ends
      // the party: flag it so the lyrics-page bubble disappears right away
      // instead of lingering until its heartbeat times out. Guests are
      // unaffected (their sync follows song/isPlaying/position only). If the
      // tab is just closed this can't run - the heartbeat timeout in
      // useActiveParties covers that case.
      setDoc(partyRef, { ended: true, updatedAt: serverTimestamp() }, { merge: true }).catch((error) => {
        console.warn('[juowmusic] Could not mark party as ended:', error);
      });
    };
  }, [role, partyId]);

  const lastSendRef = useRef(0);
  const sendMessage = async (text) => {
    const trimmed = text.trim();
    if (!partyId || !trimmed) return;
    // A light rate-limit so an accidental key-repeat or paste-spam doesn't
    // flood the room - real abuse handling belongs in Firestore rules, this
    // is just a basic UX guard.
    const now = Date.now();
    if (now - lastSendRef.current < 400) return;
    lastSendRef.current = now;
    // Guests chat as a silent anonymous account so rules can require auth and
    // tie each message to a uid (see lib/ensureAuth.js).
    const author = await ensureFirebaseUser();
    if (!author) return;
    await addDoc(collection(db, 'parties', partyId, 'messages'), {
      uid: author.uid,
      name: displayName || 'Guest',
      text: trimmed.slice(0, 500),
      createdAt: serverTimestamp(),
    });
  };

  return { party, messages, sendMessage };
}
