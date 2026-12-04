import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { ExternalLink, Loader2, Power, Radio, Trash2 } from 'lucide-react';
import { db } from '@/firebase';
import useDocumentTitle from '@/hooks/useDocumentTitle';
import { cn } from '@/lib/utils';

const STALE_MS = 30 * 60 * 1000; // a room nobody has touched for 30 minutes

const toMs = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0);

function statusOf(p) {
  if (p.ended) return 'ended';
  const last = toMs(p.updatedAt) || toMs(p.createdAt);
  return Date.now() - last > STALE_MS ? 'stale' : 'live';
}

const BADGE = {
  live: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  stale: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  ended: 'bg-muted text-muted-foreground',
};

/** Listening-party rooms: close a room that is still open, or delete rooms
 * (and their chat) that are over - they otherwise pile up forever. */
export default function AdminParties() {
  useDocumentTitle('Admin · Listening parties');
  const [parties, setParties] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  function load() {
    setError('');
    getDocs(query(collection(db, 'parties'), orderBy('createdAt', 'desc'), limit(100)))
      .then((snap) => setParties(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch((err) => {
        setError(err.message || 'Could not load parties.');
        setParties([]);
      });
  }
  useEffect(load, []);

  async function removeRoom(id) {
    // A room's chat lives in a subcollection that isn't removed with the room.
    const msgs = await getDocs(collection(db, 'parties', id, 'messages'));
    for (let i = 0; i < msgs.docs.length; i += 400) {
      const batch = writeBatch(db);
      msgs.docs.slice(i, i + 400).forEach((m) => batch.delete(m.ref));
      await batch.commit();
    }
    await deleteDoc(doc(db, 'parties', id));
  }

  async function endRoom(p) {
    setBusyId(p.id);
    setError('');
    try {
      await setDoc(doc(db, 'parties', p.id), { ended: true, updatedAt: serverTimestamp() }, { merge: true });
      setParties((prev) => prev.map((x) => (x.id === p.id ? { ...x, ended: true } : x)));
    } catch (err) {
      setError(err.message || 'Could not end this party.');
    } finally {
      setBusyId(null);
    }
  }

  async function deleteOne(p) {
    if (!window.confirm('Delete this room and its chat? Anyone inside will be dropped.')) return;
    setBusyId(p.id);
    setError('');
    try {
      await removeRoom(p.id);
      setParties((prev) => prev.filter((x) => x.id !== p.id));
    } catch (err) {
      setError(err.message || 'Could not delete this party.');
    } finally {
      setBusyId(null);
    }
  }

  async function clearOld() {
    const old = (parties ?? []).filter((p) => statusOf(p) !== 'live');
    if (old.length === 0) return;
    if (!window.confirm(`Delete ${old.length} ended / inactive room${old.length === 1 ? '' : 's'} and their chats?`)) return;
    setBusyId('bulk');
    setError('');
    try {
      for (const p of old) await removeRoom(p.id);
      setParties((prev) => prev.filter((x) => statusOf(x) === 'live'));
    } catch (err) {
      setError(err.message || 'Could not clear old rooms.');
      load();
    } finally {
      setBusyId(null);
    }
  }

  const oldCount = (parties ?? []).filter((p) => statusOf(p) !== 'live').length;

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <Radio className="size-5 text-[#8a6d00] dark:text-juow-accent" />
          <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Listening parties</h1>
        </div>
        {oldCount > 0 && (
          <button
            type="button"
            onClick={clearOld}
            disabled={busyId === 'bulk'}
            className="inline-flex items-center gap-1.5 rounded-[2px] border border-destructive/50 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40"
          >
            {busyId === 'bulk' ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Clear {oldCount} ended / inactive
          </button>
        )}
      </div>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {parties === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : parties.length === 0 ? (
        <p className="text-sm text-muted-foreground">No listening parties yet.</p>
      ) : (
        <ul className="divide-y divide-border rounded-lg border border-border bg-muted/20">
          {parties.map((p) => {
            const status = statusOf(p);
            return (
              <li key={p.id} className="flex items-center gap-3 px-4 py-3">
                {p.song?.coverSrc ? (
                  <img src={p.song.coverSrc} alt="" className="size-10 shrink-0 rounded object-cover" />
                ) : (
                  <div className="grid size-10 shrink-0 place-items-center rounded bg-muted">
                    <Radio className="size-4 text-muted-foreground" />
                  </div>
                )}
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2">
                    <span className="truncate text-sm font-medium text-foreground">{p.song?.songTitle || 'No song yet'}</span>
                    <span className={cn('shrink-0 rounded-[2px] px-2 py-0.5 text-[11px] font-medium capitalize', BADGE[status])}>{status}</span>
                  </p>
                  <p className="truncate text-xs text-muted-foreground">
                    Host: {p.hostName || 'Host'}
                    {p.hostUid ? '' : ' (guest)'} · created {toMs(p.createdAt) ? new Date(toMs(p.createdAt)).toLocaleString() : '-'} · <span className="font-mono">{p.id}</span>
                  </p>
                </div>
                <Link to={`/party/${p.id}`} target="_blank" rel="noreferrer" className="rounded-[2px] p-2 text-muted-foreground hover:text-[#8a6d00] dark:hover:text-juow-accent" aria-label="Open room" title="Open room">
                  <ExternalLink className="size-4" />
                </Link>
                {status !== 'ended' && (
                  <button
                    type="button"
                    onClick={() => endRoom(p)}
                    disabled={busyId === p.id}
                    className="rounded-[2px] p-2 text-muted-foreground hover:text-[#8a6d00] disabled:opacity-40 dark:hover:text-juow-accent"
                    aria-label="End room"
                    title="End room"
                  >
                    <Power className="size-4" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => deleteOne(p)}
                  disabled={busyId === p.id}
                  className="rounded-[2px] p-2 text-muted-foreground hover:text-destructive disabled:opacity-40"
                  aria-label="Delete room"
                  title="Delete room and chat"
                >
                  <Trash2 className="size-4" />
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
