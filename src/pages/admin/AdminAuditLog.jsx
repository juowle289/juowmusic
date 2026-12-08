import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { History, Pencil, Plus, Trash2 } from 'lucide-react';
import { db } from '@/firebase';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import Toolbar, { FilterSelect } from '@/components/admin/Toolbar';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const ACTION_META = {
  create: { label: 'Created', icon: Plus, tone: 'text-emerald-500' },
  update: { label: 'Updated', icon: Pencil, tone: 'text-sky-500' },
  delete: { label: 'Deleted', icon: Trash2, tone: 'text-destructive' },
};

const KIND_OF = { songs: 'Song', artists: 'Artist', countries: 'Country' };
const kindOf = (e) => KIND_OF[e.collection] ?? 'Account';

function toMs(ts) {
  if (!ts) return 0;
  return typeof ts.toMillis === 'function' ? ts.toMillis() : new Date(ts).getTime() || 0;
}

export default function AdminAuditLog() {
  useDocumentTitle('Admin · Audit log');
  const [entries, setEntries] = useState(null);
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [action, setAction] = useState('all');
  const [kind, setKind] = useState('all');
  const [sort, setSort] = useState({ key: 'when', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    getDocs(query(collection(db, 'adminAuditLog'), orderBy('createdAt', 'desc'), limit(500)))
      .then((snap) => setEntries(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch((err) => setError(err.message || 'Could not load the audit log.'));
  }, []);

  const visible = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const key = {
      when: (e) => toMs(e.createdAt),
      who: (e) => (e.actorEmail || '').toLowerCase(),
      action: (e) => e.action || '',
      target: (e) => (e.label || e.docId || '').toLowerCase(),
    }[sort.key];
    return (entries ?? [])
      .filter((e) => {
        if (action !== 'all' && e.action !== action) return false;
        if (kind !== 'all' && kindOf(e) !== kind) return false;
        return !needle || `${e.actorEmail ?? ''} ${e.label ?? ''} ${e.docId ?? ''} ${(e.changed ?? []).join(' ')}`.toLowerCase().includes(needle);
      })
      .sort((a, b) => {
        const x = key(a);
        const y = key(b);
        const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
        return sort.dir === 'asc' ? c : -c;
      });
  }, [entries, q, action, kind, sort]);

  useEffect(() => setPage(1), [q, action, kind, sort, pageSize, entries]);
  const pageCount = Math.max(1, Math.ceil(visible.length / pageSize));
  const rows = visible.slice((page - 1) * pageSize, page * pageSize);

  const columns = [
    {
      id: 'when',
      label: 'When',
      sortable: true,
      cell: (e) => (
        <span className="whitespace-nowrap text-xs text-muted-foreground">
          {toMs(e.createdAt) ? new Date(toMs(e.createdAt)).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '—'}
        </span>
      ),
    },
    { id: 'who', label: 'Who', sortable: true, cell: (e) => <span className="text-foreground">{e.actorEmail || 'Someone'}</span> },
    {
      id: 'action',
      label: 'Action',
      sortable: true,
      cell: (e) => {
        const meta = ACTION_META[e.action] ?? ACTION_META.update;
        const Icon = meta.icon;
        return (
          <span className={`inline-flex items-center gap-1.5 text-xs font-medium ${meta.tone}`}>
            <Icon className="size-3.5" /> {meta.label}
          </span>
        );
      },
    },
    {
      id: 'target',
      label: 'Target',
      sortable: true,
      cell: (e) => {
        const isBulk = String(e.docId ?? '').startsWith('(');
        const to = isBulk || e.action === 'delete' ? null : e.collection === 'songs' ? `/admin/songs/${e.docId}` : e.collection === 'artists' ? `/admin/artists/${e.docId}` : null;
        return (
          <span>
            {to ? (
              <Link to={to} className="text-[#8a6d00] hover:underline dark:text-juow-accent">
                {e.label || e.docId}
              </Link>
            ) : (
              <span className="text-foreground">{e.label || e.docId}</span>
            )}{' '}
            <span className="text-xs text-muted-foreground">
              ({kindOf(e).toLowerCase()}
              {isBulk ? 's, bulk' : ''})
            </span>
          </span>
        );
      },
    },
    {
      id: 'changed',
      label: 'Changed',
      className: 'hidden lg:table-cell',
      cell: (e) => <span className="text-xs text-muted-foreground">{Array.isArray(e.changed) && e.changed.length > 0 ? e.changed.join(', ') : '—'}</span>,
    },
  ];

  return (
    <div>
      <div className="mb-2 flex items-center gap-2.5">
        <History className="size-5 text-[#8a6d00] dark:text-juow-accent" />
        <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Audit log</h1>
      </div>
      <p className="mb-5 text-sm text-muted-foreground">
        Every create, edit and delete made in the admin - plus role and account changes (latest 500). Edits list which fields changed.
      </p>

      <Toolbar
        query={q}
        onQuery={setQ}
        placeholder="Who, what or field"
        canClear={q !== '' || action !== 'all' || kind !== 'all'}
        onClear={() => {
          setQ('');
          setAction('all');
          setKind('all');
        }}
      >
        <FilterSelect label="Action" value={action} onChange={setAction} options={[['all', 'All'], ['create', 'Created'], ['update', 'Updated'], ['delete', 'Deleted']]} />
        <FilterSelect label="Type" value={kind} onChange={setKind} options={[['all', 'All'], ['Song', 'Songs'], ['Artist', 'Artists'], ['Country', 'Countries'], ['Account', 'Accounts']]} />
      </Toolbar>

      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
      {!error && entries === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : entries ? (
        <>
          <DataTable
            columns={columns}
            rows={rows}
            rowKey={(e) => e.id}
            sort={sort}
            onSort={(key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'when' ? 'desc' : 'asc' }))}
            empty={entries.length === 0 ? 'Nothing logged yet.' : 'No entries match these filters.'}
          />
          <Pagination page={page} pageCount={pageCount} onChange={setPage} pageSize={pageSize} total={visible.length} onPageSize={setPageSize} />
        </>
      ) : null}
    </div>
  );
}
