import { doc, serverTimestamp, updateDoc, writeBatch } from 'firebase/firestore';
import { db } from '@/firebaseFirestore';

/** No heartbeat for this long = abandoned. Generous on purpose: hidden tabs throttle timers. */
export const PARTY_STALE_MS = 3 * 60 * 1000;
const BATCH_LIMIT = 500;

const toMs = (ts) => ts?.toMillis?.() ?? 0;

/**
 * 'ended' | 'stale' | 'live'.
 * Signals: the room's `updatedAt` (host pushes every 4 s while a song is loaded) and, when the
 * caller has them, the HOST member's `seenAt` (every 20 s, also with no song). Guests who stay
 * in a room whose host is gone do not keep it live.
 */
export function getPartyStatus(party, { members = [], now = Date.now() } = {}) {
  if (party.ended) return 'ended';
  const last = Math.max(
    toMs(party.updatedAt) || toMs(party.createdAt),
    ...members.filter((m) => m.role === 'host').map((m) => toMs(m.seenAt)),
  );
  return now - last > PARTY_STALE_MS ? 'stale' : 'live';
}

/**
 * Admin only: marks many rooms `ended: true`. A batch fails as a whole (e.g. one room was
 * already deleted), so a failed chunk is retried room by room.
 * Resolves to { ended: string[], failed: string[] }; it does not throw for failed rooms.
 * A host that is in fact still online re-opens its room on its next heartbeat.
 */
export async function endParties(partyIds) {
  const ids = [...new Set(partyIds)].filter(Boolean);
  const ended = [];
  const failed = [];
  const patch = () => ({ ended: true, updatedAt: serverTimestamp() });

  for (let i = 0; i < ids.length; i += BATCH_LIMIT) {
    const chunk = ids.slice(i, i + BATCH_LIMIT);
    try {
      const batch = writeBatch(db);
      chunk.forEach((id) => batch.update(doc(db, 'parties', id), patch()));
      await batch.commit();
      ended.push(...chunk);
    } catch {
      const results = await Promise.allSettled(chunk.map((id) => updateDoc(doc(db, 'parties', id), patch())));
      results.forEach((r, n) => (r.status === 'fulfilled' ? ended : failed).push(chunk[n]));
    }
  }
  return { ended, failed };
}
