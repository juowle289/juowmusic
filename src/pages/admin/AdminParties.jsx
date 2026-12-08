import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, serverTimestamp, setDoc, writeBatch } from 'firebase/firestore';
import { ExternalLink, Loader2, Power, Radio, Trash2 } from 'lucide-react';
import { db } from '@/firebase';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import useDocumentTitle from '@/hooks/useDocumentTitle';
import { cn } from '@/lib/utils';

const STALE_MS = 30 * 60 * 1000; // a room nobody has touched for 30 minutes

const toMs = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0);

/** Rooms created by `npm run seed:parties` (scripts/seed-mock-parties.js) - a
 * developer helper that writes fake rooms ("Sunset Drive", "Neon Rain", "Paper
 * Moon" with made-up hosts) to test the live-room bubbles. Not real users. */
const isDemo = (p) => String(p.song?.slug ?? '').startsWith('mock-') || p.song?.artistName === 'Mock Artist';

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
  const [sort, setSort] = useState({ key: 'created', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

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
    // A room's chat, reactions and member list are subcollections: they are not
    // removed with the room document, so clear them first.
    for (const sub of ['messages', 'reactions', 'members']) {
      const snap = await getDocs(collection(db, 'parties', id, sub));
      for (let i = 0; i < snap.docs.length; i += 400) {
        const batch = writeBatch(db);
        snap.docs.slice(i, i + 400).forEach((m) => batch.delete(m.ref));
        await batch.commit();
      }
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
  const demoRooms = (parties ?? []).filter(isDemo);

  async function clearDemo() {
    if (!window.confirm(`Delete ${demoRooms.length} demo room${demoRooms.length === 1 ? '' : 's'} created by the seed script?`)) return;
    setBusyId('bulk');
    setError('');
    try {
      for (const p of demoRooms) await removeRoom(p.id);
      setParties((prev) => prev.filter((x) => !isDemo(x)));
    } catch (err) {
      setError(err.message || 'Could not delete the demo rooms.');
      load();
    } finally {
      setBusyId(null);
    }
  }

  const sorted = useMemo(() => {
    const rows = [...(parties ?? [])];
    const val = {
      room: (p) => p.song?.songTitle || '',
      host: (p) => p.hostName || '',
      status: (p) => statusOf(p),
      created: (p) => toMs(p.createdAt),
    }[sort.key];
    rows.sort((a, b) => {
      const x = val(a);
      const y = val(b);
      const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
      return sort.dir === 'asc' ? c : -c;
    });
    return rows;
  }, [parties, sort]);
  useEffect(() => setPage(1), [sort, pageSize, parties]);
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const pageRows = sorted.slice((page - 1) * pageSize, page * pageSize);

  const iconBtn = 'rounded-[3px] p-1.5 text-muted-foreground transition-colors hover:text-[#8a6d00] disabled:opacity-40 dark:hover:text-juow-accent';
  const columns = [
    {
      id: 'room',
      label: 'Room',
      sortable: true,
      cell: (p) => (
        <div className="flex items-center gap-3">
          {p.song?.coverSrc ? (
            <img src={p.song.coverSrc} alt="" loading="lazy" className="size-9 shrink-0 rounded object-cover" />
          ) : (
            <div className="grid size-9 shrink-0 place-items-center rounded bg-muted">
              <Radio className="size-4 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0">
            <p className="truncate font-medium text-foreground">{p.song?.songTitle || 'No song yet'}</p>
            <p className="truncate font-mono text-[11px] text-muted-foreground">{p.id}</p>
          </div>
        </div>
      ),
    },
    {
      id: 'host',
      label: 'Host',
      sortable: true,
      cell: (p) => (
        <span className="text-foreground">
          {p.hostName || 'Host'} {!p.hostUid && <span className="text-xs text-muted-foreground">(guest)</span>}
        </span>
      ),
    },
    {
      id: 'status',
      label: 'Status',
      sortable: true,
      cell: (p) => {
        const st = statusOf(p);
        return (
          <span className="inline-flex items-center gap-1.5">
            <span className={cn('rounded-[2px] px-2 py-0.5 text-[11px] font-medium capitalize', BADGE[st])}>{st}</span>
            {isDemo(p) && <span className="rounded-[2px] bg-violet-500/15 px-2 py-0.5 text-[11px] font-medium text-violet-500">Demo</span>}
          </span>
        );
      },
    },
    {
      id: 'created',
      label: 'Created',
      sortable: true,
      className: 'hidden md:table-cell',
      cell: (p) => <span className="whitespace-nowrap text-xs text-muted-foreground">{toMs(p.createdAt) ? new Date(toMs(p.createdAt)).toLocaleString() : '—'}</span>,
    },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (p) => (
        <div className="flex items-center justify-end">
          <Link to={`/party/${p.id}`} target="_blank" rel="noreferrer" className={iconBtn} aria-label="Open room" title="Open room">
            <ExternalLink className="size-4" />
          </Link>
          {statusOf(p) !== 'ended' && (
            <button type="button" onClick={() => endRoom(p)} disabled={busyId === p.id} className={iconBtn} aria-label="End room" title="End room">
              <Power className="size-4" />
            </button>
          )}
          <button type="button" onClick={() => deleteOne(p)} disabled={busyId === p.id} className={cn(iconBtn, 'hover:!text-destructive')} aria-label="Delete room" title="Delete room and chat">
            <Trash2 className="size-4" />
          </button>
        </div>
      ),
    },
  ];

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

      {demoRooms.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-foreground">
          <p className="min-w-0 flex-1">
            <strong>{demoRooms.length} demo room{demoRooms.length === 1 ? '' : 's'}</strong> (marked “Demo”) were created by the developer script{' '}
            <code>npm run seed:parties</code> to test the live-room bubbles - fake hosts and songs, not real listeners. Safe to delete.
          </p>
          <button type="button" onClick={clearDemo} disabled={busyId === 'bulk'} className="inline-flex items-center gap-1.5 rounded-[3px] border border-destructive/50 px-3 py-1.5 font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40">
            <Trash2 className="size-3.5" /> Delete demo rooms
          </button>
        </div>
      )}

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {parties === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={pageRows}
            rowKey={(r) => r.id}
            sort={sort}
            onSort={(key) => setSort((s0) => (s0.key === key ? { key, dir: s0.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: 'desc' }))}
            empty="No listening parties yet."
          />
          <Pagination page={page} pageCount={pageCount} onChange={setPage} pageSize={pageSize} total={sorted.length} onPageSize={setPageSize} />
        </>
      )}
    </div>
  );
}
