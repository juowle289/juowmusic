import { useCallback, useEffect, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/firebaseFirestore';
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
const MAX_ON_SCREEN = 14;
const SHOW_PER_SECOND = 6;
const SENDER_GAP_MS = 600;
const MAX_PER_SNAPSHOT = 5;

/**
 * Who is in the room and the floating emoji reactions.
 *  - members: parties/{id}/members/{uid}, refreshed every 20 s, removed on leave;
 *    "here" = seen in the last 60 s.
 *  - reactions: parties/{id}/reactions - tiny write-once docs; every client shows
 *    the ones that arrive AFTER it joined as floating emoji (`events`).
 * Both need an account (a silent anonymous one is fine - lib/ensureAuth.js).
 */
export default function usePartyExtras(partyId, displayName, role) {
  const [members, setMembers] = useState([]);
  const [events, setEvents] = useState([]); // { key, emoji, x }
  const myUidRef = useRef(null);
  const bucketRef = useRef({ tokens: SEND_BURST, last: performance.now(), sent: [] });
  const shownAtRef = useRef([]);
  const activeRef = useRef(0);
  const lastFromRef = useRef(new Map());

  const pushEvent = useCallback((emoji) => {
    if (document.hidden) return; // nobody is looking: don't queue animations
    const now = performance.now();
    shownAtRef.current = shownAtRef.current.filter((t) => now - t < 1000);
    if (shownAtRef.current.length >= SHOW_PER_SECOND || activeRef.current >= MAX_ON_SCREEN) return;
    shownAtRef.current.push(now);
    activeRef.current += 1;
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setEvents((prev) => [...prev, { key, emoji, x: 8 + Math.random() * 84, rise: 380 + Math.random() * 240 }]);
    setTimeout(() => {
      activeRef.current = Math.max(0, activeRef.current - 1);
      setEvents((prev) => prev.filter((e) => e.key !== key));
    }, 3600);
  }, []);

  // Presence
  useEffect(() => {
    if (!partyId || !displayName) return undefined;
    let cancelled = false;
    let timer;
    let uid = null;
    let first = true;

    (async () => {
      const user = await ensureFirebaseUser();
      if (!user || cancelled) return;
      uid = user.uid;
      myUidRef.current = uid;
      const ref = doc(db, 'parties', partyId, 'members', uid);
      const beat = () => {
        const base = { name: displayName.slice(0, 60), role, seenAt: serverTimestamp() };
        setDoc(ref, first ? { ...base, joinedAt: serverTimestamp() } : base, { merge: true }).catch(() => {});
        first = false;
      };
      beat();
      timer = setInterval(beat, PRESENCE_MS);
    })();

    const unsub = onSnapshot(
      collection(db, 'parties', partyId, 'members'),
      (snap) => {
        const now = Date.now();
        setMembers(
          snap.docs
            .map((d) => ({ id: d.id, ...d.data() }))
            .filter((m) => m.seenAt && now - m.seenAt.toMillis() < ACTIVE_WINDOW_MS)
            .sort((a, b) => (a.role === 'host' ? -1 : b.role === 'host' ? 1 : (a.joinedAt?.toMillis?.() ?? 0) - (b.joinedAt?.toMillis?.() ?? 0))),
        );
      },
      () => {},
    );

    // Members whose heartbeat stopped drop out of the list without a new snapshot.
    const sweep = setInterval(() => setMembers((m) => m.filter((x) => !x.seenAt || Date.now() - x.seenAt.toMillis() < ACTIVE_WINDOW_MS)), 15_000);

    return () => {
      cancelled = true;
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

  return { members, events, sendReaction };
}
