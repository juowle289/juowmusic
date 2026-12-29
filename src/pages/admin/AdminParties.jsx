import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, deleteDoc, doc, getDocs, limit, orderBy, query, writeBatch } from 'firebase/firestore';
import { ExternalLink, Loader2, Power, Radio, RefreshCw, Trash2 } from 'lucide-react';
import { db } from '@/firebase';
import { endParties, getPartyStatus } from '@/lib/partyStatus';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import BulkBar from '@/components/admin/BulkBar';
import Toolbar, { FilterSelect } from '@/components/admin/Toolbar';
import useRowSelection from '@/components/admin/useRowSelection';
import useDocumentTitle from '@/hooks/useDocumentTitle';
import { cn } from '@/lib/utils';

// Deleting is irreversible, so "Clear" waits much longer than the 3-minute "stale" badge: a host whose
// phone is locked looks stale but may well come back.
const DELETE_AFTER_MS = 30 * 60 * 1000;

const toMs = (ts) => (ts && typeof ts.toMillis === 'function' ? ts.toMillis() : 0);
const lastSeen = (p) => toMs(p.updatedAt) || toMs(p.createdAt);
const statusOf = (p) => getPartyStatus(p, { members: p.members });
const isClearable = (p) => statusOf(p) === 'ended' || (statusOf(p) === 'stale' && Date.now() - lastSeen(p) > DELETE_AFTER_MS);

/** Rooms created by `npm run seed:parties` (scripts/seed-mock-parties.js) - a
 * developer helper that writes fake rooms ("Sunset Drive", "Neon Rain", "Paper
 * Moon" with made-up hosts) to test the live-room bubbles. Not real users. */
const isDemo = (p) => String(p.song?.slug ?? '').startsWith('mock-') || p.song?.artistName === 'Mock Artist';

const STATUS_LABEL = { live: 'Active', stale: 'Stale', ended: 'Ended' };
const BADGE = {
  live: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  stale: 'bg-amber-500/10 text-amber-600 dark:text-amber-400',
  ended: 'bg-muted text-muted-foreground',
};
const PAGE_SIZE_KEY = 'admin_page_size';
const iconBtn = 'rounded-[3px] p-1.5 text-muted-foreground transition-colors hover:text-[#8a6d00] disabled:opacity-40 dark:hover:text-juow-accent';

/** A room with no recent `updatedAt` may still have its host in it (no song loaded), so
 * check the host member's `seenAt` before calling it stale. */
async function withHostPresence(room) {
  if (getPartyStatus(room) !== 'stale') return room;
  try {
    const snap = await getDocs(collection(db, 'parties', room.id, 'members'));
    return { ...room, members: snap.docs.map((d) => d.data()) };
  } catch {
    return room;
  }
}

/** Listening-party rooms: end rooms that are still open, or delete rooms
 * (and their chat) that are over - they otherwise pile up forever. */
export default function AdminParties() {
  useDocumentTitle('Admin · Listening parties');
  const [parties, setParties] = useState(null);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [source, setSource] = useState('all');
  const [sort, setSort] = useState({ key: 'created', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => Number(localStorage.getItem(PAGE_SIZE_KEY)) || 25);
  const busy = busyId === 'bulk';

  function load() {
    setError('');
    getDocs(query(collection(db, 'parties'), orderBy('createdAt', 'desc'), limit(100)))
      .then((snap) => Promise.all(snap.docs.map((d) => withHostPresence({ id: d.id, ...d.data() }))))
      .then(setParties)
      .catch((err) => {
        setError(err.message || 'Could not load parties.');
        setParties([]);
      });
  }
  useEffect(load, []);

  const filtersActive = q !== '' || status !== 'all' || source !== 'all';
  const clearFilters = () => {
    setQ('');
    setStatus('all');
    setSource('all');
  };

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const val = {
      room: (p) => (p.song?.songTitle || '').toLowerCase(),
      host: (p) => (p.hostName || '').toLowerCase(),
      status: (p) => statusOf(p),
      created: (p) => toMs(p.createdAt),
      active: lastSeen,
    }[sort.key];
    return (parties ?? [])
      .filter((p) => {
        if (status !== 'all' && statusOf(p) !== status) return false;
        if (source === 'real' && isDemo(p)) return false;
        if (source === 'demo' && !isDemo(p)) return false;
        return !needle || `${p.id} ${p.song?.songTitle ?? ''} ${p.song?.artistName ?? ''} ${p.hostName ?? ''}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => {
        const x = val(a);
        const y = val(b);
        const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
        return sort.dir === 'asc' ? c : -c;
      });
  }, [parties, q, status, source, sort]);

  useEffect(() => setPage(1), [q, status, source, sort, pageSize, parties]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const selection = useRowSelection({ rows: filtered, pageRows, getId: (p) => p.id, resetKey: `${q}|${status}|${source}` });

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

  /** Ends rooms through the batch helper and reflects what actually changed. */
  async function end(ids) {
    const { ended, failed } = await endParties(ids);
    setParties((prev) => prev.map((x) => (ended.includes(x.id) ? { ...x, ended: true } : x)));
    if (failed.length) setError(`Could not end ${failed.length} of ${ids.length} room${ids.length === 1 ? '' : 's'}.`);
  }

  async function endOne(p) {
    setBusyId(p.id);
    setError('');
    try {
      await end([p.id]);
    } catch (err) {
      setError(err.message || 'Could not end this party.');
    } finally {
      setBusyId(null);
    }
  }

  async function endSelected() {
    const ids = (parties ?? []).filter((p) => selection.selected.includes(p.id) && !p.ended).map((p) => p.id);
    if (ids.length === 0) {
      setError('The selected rooms have already ended.');
      return;
    }
    const activeCount = (parties ?? []).filter((p) => ids.includes(p.id) && statusOf(p) === 'live').length;
    const warning = activeCount ? `\n\n${activeCount} of them ${activeCount === 1 ? 'is' : 'are'} still active. A host who is still online will re-open their room.` : '';
    if (!window.confirm(`End ${ids.length} room${ids.length === 1 ? '' : 's'}?${warning}`)) return;
    setBusyId('bulk');
    setError('');
    try {
      await end(ids);
      selection.setSelected([]);
    } catch (err) {
      setError(err.message || 'Could not end the selected rooms.');
      load();
    } finally {
      setBusyId(null);
    }
  }

  async function deleteRooms(list, question) {
    if (list.length === 0 || !window.confirm(question)) return;
    setBusyId(list.length === 1 ? list[0].id : 'bulk');
    setError('');
    try {
      for (const p of list) {
        await removeRoom(p.id);
        setParties((prev) => prev.filter((x) => x.id !== p.id));
      }
      selection.setSelected([]);
    } catch (err) {
      setError(err.message || 'Could not delete every room.');
      load();
    } finally {
      setBusyId(null);
    }
  }

  const old = (parties ?? []).filter(isClearable);
  const demoRooms = (parties ?? []).filter(isDemo);
  const count = (st) => (parties ?? []).filter((p) => statusOf(p) === st).length;
  const picked = (parties ?? []).filter((p) => selection.selected.includes(p.id));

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
            <span className={cn('rounded-[2px] px-2 py-0.5 text-[11px] font-medium', BADGE[st])}>{STATUS_LABEL[st]}</span>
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
      id: 'active',
      label: 'Last activity',
      sortable: true,
      className: 'hidden lg:table-cell',
      cell: (p) => <span className="whitespace-nowrap text-xs text-muted-foreground">{lastSeen(p) ? new Date(lastSeen(p)).toLocaleString() : '—'}</span>,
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
          {!p.ended && (
            <button type="button" onClick={() => endOne(p)} disabled={busy || busyId === p.id} className={iconBtn} aria-label="End room" title="End room">
              <Power className="size-4" />
            </button>
          )}
          <button
            type="button"
            onClick={() => deleteRooms([p], 'Delete this room and its chat? Anyone inside will be dropped.')}
            disabled={busy || busyId === p.id}
            className={cn(iconBtn, 'hover:!text-destructive')}
            aria-label="Delete room"
            title="Delete room and chat"
          >
            <Trash2 className="size-4" />
          </button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Listening parties</h1>
          {parties && (
            <p className="mt-1 text-xs text-muted-foreground">
              {count('live')} active · {count('stale')} stale · {count('ended')} ended (latest 100 rooms)
            </p>
          )}
        </div>
        {old.length > 0 && (
          <button
            type="button"
            onClick={() => deleteRooms(old, `Delete ${old.length} ended / long-inactive room${old.length === 1 ? '' : 's'} and their chats?`)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-destructive/50 px-3 py-1.5 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40"
          >
            {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Clear {old.length} ended / inactive
          </button>
        )}
      </div>

      {demoRooms.length > 0 && (
        <div className="mb-4 flex flex-wrap items-center gap-3 rounded-lg border border-amber-500/40 bg-amber-500/10 px-4 py-3 text-xs text-foreground">
          <p className="min-w-0 flex-1">
            <strong>{demoRooms.length} demo room{demoRooms.length === 1 ? '' : 's'}</strong> (marked “Demo”) were created by the developer script{' '}
            <code>npm run seed:parties</code> to test the live-room bubbles - fake hosts and songs, not real listeners. Safe to delete.
          </p>
          <button
            type="button"
            onClick={() => deleteRooms(demoRooms, `Delete ${demoRooms.length} demo room${demoRooms.length === 1 ? '' : 's'} created by the seed script?`)}
            disabled={busy}
            className="inline-flex items-center gap-1.5 rounded-[3px] border border-destructive/50 px-3 py-1.5 font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40"
          >
            <Trash2 className="size-3.5" /> Delete demo rooms
          </button>
        </div>
      )}

      <Toolbar
        query={q}
        onQuery={setQ}
        placeholder="Room id, song or host"
        canClear={filtersActive}
        onClear={clearFilters}
        actions={
          <button type="button" onClick={load} className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-border px-3 text-xs font-medium text-foreground transition-colors hover:border-juow-accent">
            <RefreshCw className="size-3.5" /> Refresh
          </button>
        }
      >
        <FilterSelect label="Status" value={status} onChange={setStatus} options={[['all', 'All'], ['live', 'Active'], ['stale', 'Stale'], ['ended', 'Ended']]} />
        <FilterSelect label="Source" value={source} onChange={setSource} options={[['all', 'All'], ['real', 'Real'], ['demo', 'Demo']]} />
      </Toolbar>

      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}

      {parties === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={pageRows}
            rowKey={(r) => r.id}
            sort={sort}
            onSort={(key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: ['room', 'host'].includes(key) ? 'asc' : 'desc' }))}
            {...selection.tableProps}
            empty={filtersActive ? 'No rooms match these filters.' : 'No listening parties yet.'}
          />
          <Pagination page={page} pageCount={pageCount} onChange={setPage} pageSize={pageSize} total={filtered.length} onPageSize={(n) => { localStorage.setItem(PAGE_SIZE_KEY, String(n)); setPageSize(n); }} />
        </>
      )}

      <BulkBar
        {...selection.barProps}
        busy={busy}
        actions={[{ label: 'End selected rooms', icon: Power, onClick: endSelected }]}
        onDelete={() => deleteRooms(picked, `Delete ${picked.length} room${picked.length === 1 ? '' : 's'} and their chats? Anyone inside will be dropped.`)}
      />
    </div>
  );
}
