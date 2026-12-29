import { useCallback, useEffect, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc, updateDoc } from 'firebase/firestore';
import { createStore } from 'zustand/vanilla';
import { db } from '@/firebaseFirestore';
import { getServerNow } from '@/lib/clockSync';
import { ensureFirebaseUser } from '@/lib/ensureAuth';
import { REACTIONS } from '@/lib/partyEmojis';

const PRESENCE_MS = 20_000; // heartbeat
const ACTIVE_WINDOW_MS = 60_000; // a member counts as "here" if seen within this

// ---- Reaction flood control -------------------------------------------------
// Sending: a token bucket (a burst of 4, then one every ~0.9 s) plus a hard cap per
// minute, so holding a key or mashing the picker cannot flood Firestore or the room.
const SEND_BURST = 4;
const SEND_REFILL_MS = 900;
const SEND_PER_MINUTE = 24;
// Showing: whatever arrives, the screen only ever animates a handful at once, at most
// a few per second, at most one per person per ~0.6 s - the rest are dropped, since a
// 40th floating heart adds nothing but dropped frames while the music is playing.
const MAX_ON_SCREEN = 16;
const SHOW_PER_SECOND = 6;
const SENDER_GAP_MS = 600;
const MAX_PER_SNAPSHOT = 5;

/**
 * Who is in the room and the floating emoji reactions.
 *  - members: parties/{id}/members/{uid}, refreshed every 20 s, removed on leave;
 *    "here" = seen in the last 60 s.
 *  - reactions: parties/{id}/reactions - tiny write-once docs; every client shows
 *    the ones that arrive AFTER it joined as floating emoji. They live in
 *    `reactionStore`, not in React state, so a reaction only re-renders the
 *    overlay (ReactionLayer) and never the whole room.
 * Both need an account (a silent anonymous one is fine - lib/ensureAuth.js).
 */
export default function usePartyExtras(partyId, displayName, role) {
  const [members, setMembers] = useState([]);
  const [membersReady, setMembersReady] = useState(false); // true once the SERVER list arrived
  const [reactionStore] = useState(() =>
    createStore((set) => ({
      events: [], // { key, emoji, x, rise }
      remove: (key) => set((s) => ({ events: s.events.filter((e) => e.key !== key) })),
    })),
  );
  const [notices, setNotices] = useState([]); // { id, system, text, at } - joins / leaves seen by THIS device
  const prevMembersRef = useRef(null); // Map uid -> name
  const noticeIdRef = useRef(0);
  const myUidRef = useRef(null);
  const bucketRef = useRef({ tokens: SEND_BURST, last: performance.now(), sent: [] });
  const shownAtRef = useRef([]);
  const lastFromRef = useRef(new Map());

  const pushEvent = useCallback((emoji) => {
    if (document.hidden) return; // nobody is looking: don't queue animations
    const now = performance.now();
    shownAtRef.current = shownAtRef.current.filter((t) => now - t < 1000);
    const { events, remove } = reactionStore.getState();
    if (shownAtRef.current.length >= SHOW_PER_SECOND || events.length >= MAX_ON_SCREEN) return;
    shownAtRef.current.push(now);
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    reactionStore.setState({ events: [...events, { key, emoji, x: 8 + Math.random() * 84, rise: 380 + Math.random() * 240 }] });
    // The overlay removes it when its animation ends; this covers the case where nothing animates.
    setTimeout(() => remove(key), 3600);
  }, [reactionStore]);

  // Presence
  useEffect(() => {
    if (!partyId || !displayName) return undefined;
    let cancelled = false;
    let timer;
    let uid = null;
    let first = true;
    setMembersReady(false);
    let leave = null; // set once we know who we are
    let rejoin = null;
    // Closing the tab / leaving the site never runs the effect cleanup. `pagehide` also fires on
    // iOS Safari (beforeunload often does not). Best-effort: the write may not get out in time.
    const onPageHide = () => leave?.();
    // Restored from the back/forward cache: we are still in the room.
    const onPageShow = (e) => e.persisted && rejoin?.();
    window.addEventListener('pagehide', onPageHide);
    window.addEventListener('pageshow', onPageShow);

    (async () => {
      const user = await ensureFirebaseUser();
      if (!user || cancelled) return;
      uid = user.uid;
      myUidRef.current = uid;
      const ref = doc(db, 'parties', partyId, 'members', uid);
      const beat = () => {
        const base = { name: displayName.slice(0, 60), role, seenAt: serverTimestamp() };
        const write = setDoc(ref, first ? { ...base, joinedAt: serverTimestamp() } : base, { merge: true }).catch(() => {});
        first = false;
        return write;
      };
      const joined = beat();
      timer = setInterval(beat, PRESENCE_MS);
      leave = () => {
        clearInterval(timer);
        deleteDoc(ref).catch(() => {});
      };
      rejoin = () => {
        clearInterval(timer);
        first = true;
        beat();
        timer = setInterval(beat, PRESENCE_MS);
      };

      // "Gu phòng": signed-in members add a taste summary (artist/genre weights only) to their own doc.
      // A separate write on purpose: if it is refused (old rules), presence keeps working.
      if (user.isAnonymous) return;
      try {
        await joined;
        const { getTasteSummary } = await import('@/lib/personalRecs');
        const taste = await getTasteSummary(uid);
        // updateDoc replaces the whole map and never re-creates a doc we removed on leave.
        if (taste && !cancelled) await updateDoc(ref, { taste, seenAt: serverTimestamp() });
      } catch (error) {
        console.warn('[party] could not share the taste summary:', error);
      }
    })();

    const unsub = onSnapshot(
      collection(db, 'parties', partyId, 'members'),
      { includeMetadataChanges: true }, // needed to learn when the list comes from the server
      (snap) => {
        const now = getServerNow();
        setMembers(
          snap.docs
            // 'estimate': while our own heartbeat is pending, seenAt would otherwise be null and we
            // would drop out of the list for a moment every 20 s.
            .map((d) => ({ id: d.id, ...d.data({ serverTimestamps: 'estimate' }), isSelf: d.id === myUidRef.current }))
            .filter((m) => m.seenAt && now - m.seenAt.toMillis() < ACTIVE_WINDOW_MS)
            .sort((a, b) => (a.role === 'host' ? -1 : b.role === 'host' ? 1 : (a.joinedAt?.toMillis?.() ?? 0) - (b.joinedAt?.toMillis?.() ?? 0))),
        );
        if (!snap.metadata.fromCache) setMembersReady(true);
      },
      () => {},
    );

    // Members whose heartbeat stopped drop out of the list without a new snapshot.
    const sweep = setInterval(
      () =>
        setMembers((m) => {
          const here = m.filter((x) => !x.seenAt || getServerNow() - x.seenAt.toMillis() < ACTIVE_WINDOW_MS);
          return here.length === m.length ? m : here;
        }),
      15_000,
    );

    return () => {
      cancelled = true;
      window.removeEventListener('pagehide', onPageHide);
      window.removeEventListener('pageshow', onPageShow);
      clearInterval(timer);
      clearInterval(sweep);
      unsub();
      if (uid) deleteDoc(doc(db, 'parties', partyId, 'members', uid)).catch(() => {});
    };
  }, [partyId, displayName, role]);

  // Incoming reactions
  useEffect(() => {
    if (!partyId) return undefined;
    let initial = true;
    const unsub = onSnapshot(
      query(collection(db, 'parties', partyId, 'reactions'), orderBy('createdAt', 'desc'), limit(20)),
      (snap) => {
        if (initial) {
          initial = false; // history from before we joined - don't replay it
          return;
        }
        let shown = 0;
        const now = performance.now();
        snap.docChanges().forEach((c) => {
          if (c.type !== 'added' || shown >= MAX_PER_SNAPSHOT) return;
          const d = c.doc.data();
          if (d.uid === myUidRef.current) return; // already shown locally when sent
          if (!REACTIONS.includes(d.emoji)) return;
          // One person's burst only counts once per SENDER_GAP_MS.
          const last = lastFromRef.current.get(d.uid) ?? -Infinity;
          if (now - last < SENDER_GAP_MS) return;
          lastFromRef.current.set(d.uid, now);
          if (lastFromRef.current.size > 200) lastFromRef.current.delete(lastFromRef.current.keys().next().value);
          shown += 1;
          pushEvent(d.emoji);
        });
      },
      () => {},
    );
    return unsub;
  }, [partyId, pushEvent]);

  /** Returns true if the reaction was sent, false if the flood guard swallowed it. */
  const sendReaction = useCallback(
    (emoji) => {
      if (!REACTIONS.includes(emoji)) return false;
      const bucket = bucketRef.current;
      const now = performance.now();
      bucket.tokens = Math.min(SEND_BURST, bucket.tokens + (now - bucket.last) / SEND_REFILL_MS);
      bucket.last = now;
      bucket.sent = bucket.sent.filter((t) => now - t < 60_000);
      if (bucket.tokens < 1 || bucket.sent.length >= SEND_PER_MINUTE) return false;
      bucket.tokens -= 1;
      bucket.sent.push(now);

      pushEvent(emoji); // instant local feedback (counts against the same display budget)
      ensureFirebaseUser().then((user) => {
        if (!user) return;
        myUidRef.current = user.uid;
        addDoc(collection(db, 'parties', partyId, 'reactions'), { uid: user.uid, emoji, createdAt: serverTimestamp() }).catch(() => {});
      });
      return true;
    },
    [partyId, pushEvent],
  );

  useEffect(() => setNotices([]), [partyId]);

  // Who came and went. The first list from the server is only the starting point, not news.
  useEffect(() => {
    if (!membersReady) {
      prevMembersRef.current = null;
      return;
    }
    const current = new Map(members.filter((m) => !m.isSelf).map((m) => [m.id, m.name]));
    const previous = prevMembersRef.current;
    prevMembersRef.current = current;
    if (!previous) return;

    const texts = [];
    current.forEach((name, uid) => !previous.has(uid) && texts.push(`${name} joined the room`));
    previous.forEach((name, uid) => !current.has(uid) && texts.push(`${name} left the room`));
    if (texts.length === 0) return;

    const at = getServerNow(); // same clock as the chat messages, so both sort together
    const added = texts.map((text) => ({ id: ++noticeIdRef.current, system: true, text, at }));
    setNotices((list) => [...list, ...added].slice(-50));
  }, [members, membersReady]);

  return { members, notices, reactionStore, sendReaction };
}
