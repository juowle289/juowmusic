import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, deleteDoc, doc, getDoc, getDocs, limit, orderBy, query, where } from 'firebase/firestore';
import { Loader2, Trash2, X } from 'lucide-react';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import BulkBar from '@/components/admin/BulkBar';
import Toolbar, { FilterSelect } from '@/components/admin/Toolbar';
import useRowSelection from '@/components/admin/useRowSelection';
import { cn } from '@/lib/utils';
import { db } from '@/firebase';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const PAGE_SIZE_KEY = 'admin_page_size';
const DAY = 86_400_000;
const TIME_OPTIONS = [['all', 'Any time'], ['1', 'Last 24 hours'], ['7', 'Last 7 days'], ['30', 'Last 30 days']];
const rowBtn = 'inline-flex items-center gap-1.5 rounded-[3px] border px-2.5 py-1 text-xs font-medium transition-colors disabled:opacity-40';
const deleteBtn = cn(rowBtn, 'border-destructive/50 text-destructive hover:bg-destructive/10');

function toDate(ts) {
  if (!ts) return null;
  return typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
}
const toMs = (ts) => toDate(ts)?.getTime() || 0;
const within = (ts, days) => days === 'all' || toMs(ts) >= Date.now() - Number(days) * DAY;
const songOptions = (slugs) => [['all', 'All songs'], ...[...new Set(slugs.filter(Boolean))].sort().map((s) => [s, s])];

async function clearReports(commentId) {
  const snap = await getDocs(query(collection(db, 'reports'), where('commentId', '==', commentId)));
  await Promise.all(snap.docs.map((d) => deleteDoc(d.ref)));
}
async function purgeComment(commentId) {
  await deleteDoc(doc(db, 'comments', commentId));
  await clearReports(commentId);
}

/** Runs `task` on every id; resolves to the ids that worked, so a partial failure is shown honestly. */
async function runAll(ids, task) {
  const results = await Promise.allSettled(ids.map(task));
  return ids.filter((_, i) => results[i].status === 'fulfilled');
}

const byValue = (val, dir) => (a, b) => {
  const x = val(a);
  const y = val(b);
  const c = typeof x === 'number' ? x - y : String(x).localeCompare(String(y));
  return dir === 'asc' ? c : -c;
};

/** Sort, paging and page size shared by both lists. */
function useTable(filtered, initialSort, filterKey) {
  const [sort, setSort] = useState(initialSort);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => Number(localStorage.getItem(PAGE_SIZE_KEY)) || 25);
  useEffect(() => setPage(1), [filterKey, sort, pageSize]);
  return {
    sort,
    onSort: (key) => setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: ['author', 'song', 'text'].includes(key) ? 'asc' : 'desc' })),
    paginate: (sorted) => {
      const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
      const current = Math.min(page, pageCount); // deleting the last row of the last page must not leave it blank
      return {
        rows: sorted.slice((current - 1) * pageSize, current * pageSize),
        props: {
          page: current,
          pageCount,
          onChange: setPage,
          pageSize,
          total: filtered.length,
          onPageSize: (n) => {
            localStorage.setItem(PAGE_SIZE_KEY, String(n));
            setPageSize(n);
          },
        },
      };
    },
  };
}

const textColumn = (get, isReply) => ({
  id: 'text',
  label: 'Comment',
  cell: (row) => (
    <p className="line-clamp-3 max-w-xl break-words text-foreground">
      {get(row)}
      {isReply?.(row) ? <span className="ml-1 text-xs text-muted-foreground">(reply)</span> : null}
    </p>
  ),
});
const songColumn = (get) => ({
  id: 'song',
  label: 'Song',
  sortable: true,
  className: 'hidden md:table-cell',
  cell: (row) => (
    <Link to={`/lyrics/${get(row)}`} className="text-xs text-[#8a6d00] hover:underline dark:text-juow-accent">
      {get(row)}
    </Link>
  ),
});

/** Browse the latest comments (not only reported ones) so spam can be removed
 * before anyone reports it. */
function RecentComments() {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [song, setSong] = useState('all');
  const [type, setType] = useState('all');
  const [time, setTime] = useState('all');
  const [busy, setBusy] = useState(null); // comment id or 'bulk'
  const [error, setError] = useState('');

  useEffect(() => {
    getDocs(query(collection(db, 'comments'), orderBy('createdAt', 'desc'), limit(300)))
      .then((snap) => setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch((err) => {
        setError(err.message || 'Could not load comments.');
        setItems([]);
      });
  }, []);

  const filterKey = `${q}|${song}|${type}|${time}`;
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items ?? []).filter((c) => {
      if (song !== 'all' && c.songSlug !== song) return false;
      if (type === 'comment' && c.parentId) return false;
      if (type === 'reply' && !c.parentId) return false;
      if (!within(c.createdAt, time)) return false;
      return !needle || `${c.text ?? ''} ${c.displayName ?? ''} ${c.songSlug ?? ''}`.toLowerCase().includes(needle);
    });
  }, [items, q, song, type, time]);

  const table = useTable(filtered, { key: 'when', dir: 'desc' }, filterKey);
  const val = {
    author: (c) => (c.displayName || '').toLowerCase(),
    song: (c) => c.songSlug || '',
    when: (c) => toMs(c.createdAt),
  }[table.sort.key];
  const sorted = [...filtered].sort(byValue(val, table.sort.dir));
  const { rows, props: pagination } = table.paginate(sorted);
  const selection = useRowSelection({ rows: sorted, pageRows: rows, getId: (c) => c.id, resetKey: filterKey });

  async function remove(ids) {
    const many = ids.length > 1;
    if (!window.confirm(many ? `Delete ${ids.length} comments for everyone?` : 'Delete this comment for everyone?')) return;
    setBusy(many ? 'bulk' : ids[0]);
    setError('');
    const done = await runAll(ids, purgeComment);
    setItems((prev) => prev.filter((x) => !done.includes(x.id)));
    selection.setSelected((prev) => prev.filter((id) => !done.includes(id)));
    if (done.length < ids.length) setError(`Could not delete ${ids.length - done.length} of ${ids.length}.`);
    setBusy(null);
  }

  const columns = [
    textColumn((c) => c.text, (c) => c.parentId),
    { id: 'author', label: 'Author', sortable: true, cell: (c) => <span className="text-muted-foreground">{c.displayName || 'a user'}</span> },
    songColumn((c) => c.songSlug),
    { id: 'when', label: 'Posted', sortable: true, className: 'hidden md:table-cell', cell: (c) => <span className="whitespace-nowrap text-xs text-muted-foreground">{toDate(c.createdAt)?.toLocaleString() ?? '—'}</span> },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (c) => (
        <button type="button" onClick={() => remove([c.id])} disabled={busy === c.id || busy === 'bulk'} className={deleteBtn}>
          {busy === c.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Delete
        </button>
      ),
    },
  ];
  const filtersActive = filterKey !== '|all|all|all';

  if (items === null) return <p className="text-sm text-muted-foreground">Loading…</p>;

  return (
    <>
      <Toolbar query={q} onQuery={setQ} placeholder="Text, author or song" canClear={filtersActive} onClear={() => { setQ(''); setSong('all'); setType('all'); setTime('all'); }}>
        <FilterSelect label="Song" value={song} onChange={setSong} options={songOptions((items ?? []).map((c) => c.songSlug))} />
        <FilterSelect label="Type" value={type} onChange={setType} options={[['all', 'All'], ['comment', 'Comments'], ['reply', 'Replies']]} />
        <FilterSelect label="Posted" value={time} onChange={setTime} options={TIME_OPTIONS} />
      </Toolbar>
      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
      <DataTable columns={columns} rows={rows} rowKey={(c) => c.id} sort={table.sort} onSort={table.onSort} {...selection.tableProps} empty={filtersActive ? 'No comments match these filters.' : 'No comments yet.'} />
      <Pagination {...pagination} />
      <p className="mt-2 text-xs text-muted-foreground">Showing the latest {items.length} comments.</p>
      <BulkBar {...selection.barProps} busy={busy === 'bulk'} onDelete={() => remove(selection.selected)} />
    </>
  );
}

/** Comments somebody reported, most-reported first: dismiss the reports or delete the comment. */
function ReportedComments() {
  const [items, setItems] = useState(null); // [{ commentId, reportCount, lastReportAt, songSlug, comment }]
  const [q, setQ] = useState('');
  const [song, setSong] = useState('all');
  const [time, setTime] = useState('all');
  const [count, setCount] = useState('all');
  const [busy, setBusy] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc')))
      .then(async (snap) => {
        const byComment = new Map();
        for (const r of snap.docs.map((d) => d.data())) {
          const existing = byComment.get(r.commentId);
          if (existing) existing.reportCount += 1;
          else byComment.set(r.commentId, { commentId: r.commentId, reportCount: 1, lastReportAt: r.createdAt, songSlug: r.songSlug });
        }
        const grouped = await Promise.all(
          [...byComment.values()].map(async (entry) => {
            const c = await getDoc(doc(db, 'comments', entry.commentId));
            return { ...entry, comment: c.exists() ? { id: c.id, ...c.data() } : null };
          }),
        );
        // Reports on already-deleted comments are stale: nothing left to moderate.
        setItems(grouped.filter((g) => g.comment));
      })
      .catch((err) => {
        setError(err.message || 'Could not load reported comments.');
        setItems([]);
      });
  }, []);

  const filterKey = `${q}|${song}|${time}|${count}`;
  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (items ?? []).filter((e) => {
      if (song !== 'all' && e.songSlug !== song) return false;
      if (!within(e.lastReportAt, time)) return false;
      if (count !== 'all' && e.reportCount < Number(count)) return false;
      return !needle || `${e.comment.text ?? ''} ${e.comment.displayName ?? ''} ${e.songSlug ?? ''}`.toLowerCase().includes(needle);
    });
  }, [items, q, song, time, count]);

  const table = useTable(filtered, { key: 'reports', dir: 'desc' }, filterKey);
  const val = {
    author: (e) => (e.comment.displayName || '').toLowerCase(),
    song: (e) => e.songSlug || '',
    reports: (e) => e.reportCount,
    last: (e) => toMs(e.lastReportAt),
  }[table.sort.key];
  const sorted = [...filtered].sort(byValue(val, table.sort.dir));
  const { rows, props: pagination } = table.paginate(sorted);
  const selection = useRowSelection({ rows: sorted, pageRows: rows, getId: (e) => e.commentId, resetKey: filterKey });

  async function act(ids, kind) {
    const n = ids.length;
    const many = n > 1;
    if (kind === 'delete' && !window.confirm(`Delete ${many ? `${n} comments` : 'this comment'}? This removes ${many ? 'them' : 'it'} for everyone and clears the reports.`)) return;
    if (kind === 'dismiss' && many && !window.confirm(`Dismiss the reports on ${n} comments? The comments stay.`)) return;
    setBusy(many ? 'bulk' : ids[0]);
    setError('');
    const done = await runAll(ids, kind === 'delete' ? purgeComment : clearReports);
    setItems((prev) => prev.filter((x) => !done.includes(x.commentId)));
    selection.setSelected((prev) => prev.filter((id) => !done.includes(id)));
    if (done.length < n) setError(`Could not ${kind} ${n - done.length} of ${n}.`);
    setBusy(null);
  }

  const columns = [
    textColumn((e) => e.comment.text, (e) => e.comment.parentId),
    { id: 'author', label: 'Author', sortable: true, cell: (e) => <span className="text-muted-foreground">{e.comment.displayName || 'a user'}</span> },
    songColumn((e) => e.songSlug),
    { id: 'reports', label: 'Reports', sortable: true, align: 'right', cell: (e) => <span className="rounded-[2px] bg-destructive/10 px-2 py-0.5 text-xs font-medium tabular-nums text-destructive">{e.reportCount}</span> },
    { id: 'last', label: 'Last report', sortable: true, className: 'hidden md:table-cell', cell: (e) => <span className="whitespace-nowrap text-xs text-muted-foreground">{toDate(e.lastReportAt)?.toLocaleDateString() ?? '—'}</span> },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (e) => {
        const disabled = busy === e.commentId || busy === 'bulk';
        return (
          <div className="flex items-center justify-end gap-2">
            <button type="button" onClick={() => act([e.commentId], 'dismiss')} disabled={disabled} className={cn(rowBtn, 'border-border text-foreground hover:border-foreground/40')}>
              <X className="size-3.5" /> Dismiss
            </button>
            <button type="button" onClick={() => act([e.commentId], 'delete')} disabled={disabled} className={deleteBtn}>
              {busy === e.commentId ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Delete
            </button>
          </div>
        );
      },
    },
  ];
  const filtersActive = filterKey !== '|all|all|all';

  if (items === null) return <p className="text-sm text-muted-foreground">Loading…</p>;

  return (
    <>
      <Toolbar query={q} onQuery={setQ} placeholder="Text, author or song" canClear={filtersActive} onClear={() => { setQ(''); setSong('all'); setTime('all'); setCount('all'); }}>
        <FilterSelect label="Song" value={song} onChange={setSong} options={songOptions((items ?? []).map((e) => e.songSlug))} />
        <FilterSelect label="Last report" value={time} onChange={setTime} options={TIME_OPTIONS} />
        <FilterSelect label="Reports" value={count} onChange={setCount} options={[['all', 'Any'], ['2', '2 or more'], ['5', '5 or more']]} />
      </Toolbar>
      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
      <DataTable columns={columns} rows={rows} rowKey={(e) => e.commentId} sort={table.sort} onSort={table.onSort} {...selection.tableProps} empty={filtersActive ? 'No reports match these filters.' : 'No reported comments right now.'} />
      <Pagination {...pagination} />
      <BulkBar
        {...selection.barProps}
        busy={busy === 'bulk'}
        actions={[{ label: 'Dismiss reports', icon: X, onClick: () => act(selection.selected, 'dismiss') }]}
        onDelete={() => act(selection.selected, 'delete')}
      />
    </>
  );
}

export default function AdminComments() {
  useDocumentTitle('Admin · Comments');
  const [tab, setTab] = useState('reported');

  return (
    <div>
      <h1 className="mb-5 font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Comments</h1>

      <div className="mb-5 flex gap-1 border-b border-border">
        {[
          ['reported', 'Reported'],
          ['recent', 'All recent'],
        ].map(([id, label]) => (
          <button
            key={id}
            type="button"
            onClick={() => setTab(id)}
            className={cn(
              'border-b-2 px-3 py-2 text-sm font-medium transition-colors',
              tab === id ? 'border-juow-accent text-[#8a6d00] dark:text-juow-accent' : 'border-transparent text-muted-foreground hover:text-foreground',
            )}
          >
            {label}
          </button>
        ))}
      </div>

      {tab === 'recent' ? <RecentComments /> : <ReportedComments />}
    </div>
  );
}
