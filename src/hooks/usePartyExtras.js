import { useCallback, useEffect, useRef, useState } from 'react';
import { addDoc, collection, deleteDoc, doc, limit, onSnapshot, orderBy, query, serverTimestamp, setDoc } from 'firebase/firestore';
import { db } from '@/firebaseFirestore';
import { ensureFirebaseUser } from '@/lib/ensureAuth';
import { REACTIONS } from '@/lib/partyEmojis';

const PRESENCE_MS = 20_000; // heartbeat
const ACTIVE_WINDOW_MS = 60_000; // a member counts as "here" if seen within this
const REACTION_GAP_MS = 450; // client-side flood guard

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
  const lastSentRef = useRef(0);
  const myUidRef = useRef(null);

  const pushEvent = useCallback((emoji) => {
    const key = `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    setEvents((prev) => [...prev.slice(-24), { key, emoji, x: 8 + Math.random() * 84, rise: 380 + Math.random() * 240 }]);
    setTimeout(() => setEvents((prev) => prev.filter((e) => e.key !== key)), 3600);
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
        snap.docChanges().forEach((c) => {
          if (c.type !== 'added') return;
          const d = c.doc.data();
          if (d.uid === myUidRef.current) return; // already shown locally when sent
          if (REACTIONS.includes(d.emoji)) pushEvent(d.emoji);
        });
      },
      () => {},
    );
    return unsub;
  }, [partyId, pushEvent]);

  const sendReaction = useCallback(
    async (emoji) => {
      if (!REACTIONS.includes(emoji)) return;
      const now = performance.now();
      if (now - lastSentRef.current < REACTION_GAP_MS) return;
      lastSentRef.current = now;
      pushEvent(emoji); // instant local feedback
      const user = await ensureFirebaseUser();
      if (!user) return;
      myUidRef.current = user.uid;
      addDoc(collection(db, 'parties', partyId, 'reactions'), { uid: user.uid, emoji, createdAt: serverTimestamp() }).catch(() => {});
    },
    [partyId, pushEvent],
  );

  return { members, events, sendReaction };
}
