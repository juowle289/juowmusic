import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  where,
} from 'firebase/firestore';
import { Loader2, MessageSquareWarning, Trash2, X } from 'lucide-react';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import Toolbar from '@/components/admin/Toolbar';
import { cn } from '@/lib/utils';
import { db } from '@/firebase';
import useDocumentTitle from '@/hooks/useDocumentTitle';

function toDate(ts) {
  if (!ts) return null;
  return typeof ts.toDate === 'function' ? ts.toDate() : new Date(ts);
}

/** Browse the latest comments (not only reported ones) so spam can be removed
 * before anyone reports it. */
function RecentComments() {
  const [items, setItems] = useState(null);
  const [q, setQ] = useState('');
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    getDocs(query(collection(db, 'comments'), orderBy('createdAt', 'desc'), limit(300)))
      .then((snap) => setItems(snap.docs.map((d) => ({ id: d.id, ...d.data() }))))
      .catch((err) => setError(err.message || 'Could not load comments.'));
  }, []);

  const visible = useMemo(() => {
    const query = q.trim().toLowerCase();
    if (!query || !items) return items;
    return items.filter((c) => `${c.text ?? ''} ${c.displayName ?? ''} ${c.songSlug ?? ''}`.toLowerCase().includes(query));
  }, [items, q]);

  async function remove(c) {
    if (!window.confirm('Delete this comment for everyone?')) return;
    setBusyId(c.id);
    try {
      await deleteDoc(doc(db, 'comments', c.id));
      setItems((prev) => prev.filter((x) => x.id !== c.id));
    } catch (err) {
      setError(err.message || 'Could not delete this comment.');
    } finally {
      setBusyId(null);
    }
  }

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  useEffect(() => setPage(1), [q, pageSize, items]);

  if (error) return <p className="text-sm text-destructive">{error}</p>;
  if (items === null) return <p className="text-sm text-muted-foreground">Loading…</p>;

  const total = visible.length;
  const rows = visible.slice((page - 1) * pageSize, page * pageSize);
  const columns = [
    {
      id: 'text',
      label: 'Comment',
      cell: (c) => <p className="line-clamp-3 max-w-xl break-words text-foreground">{c.text}{c.parentId ? <span className="ml-1 text-xs text-muted-foreground">(reply)</span> : null}</p>,
    },
    { id: 'author', label: 'Author', cell: (c) => <span className="text-muted-foreground">{c.displayName || 'a user'}</span> },
    {
      id: 'song',
      label: 'Song',
      className: 'hidden md:table-cell',
      cell: (c) => (
        <Link to={`/lyrics/${c.songSlug}`} className="text-xs text-[#8a6d00] hover:underline dark:text-juow-accent">
          {c.songSlug}
        </Link>
      ),
    },
    { id: 'when', label: 'Posted', className: 'hidden md:table-cell', cell: (c) => <span className="whitespace-nowrap text-xs text-muted-foreground">{toDate(c.createdAt)?.toLocaleString() ?? '—'}</span> },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (c) => (
        <button
          type="button"
          onClick={() => remove(c)}
          disabled={busyId === c.id}
          className="inline-flex items-center gap-1.5 rounded-[3px] border border-destructive/50 px-2.5 py-1 text-xs font-medium text-destructive transition-colors hover:bg-destructive/10 disabled:opacity-40"
        >
          {busyId === c.id ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Delete
        </button>
      ),
    },
  ];

  return (
    <>
      <Toolbar query={q} onQuery={setQ} placeholder="Text, author or song" canClear={q !== ''} onClear={() => setQ('')} />
      <DataTable columns={columns} rows={rows} rowKey={(c) => c.id} empty={q ? 'No comments match that search.' : 'No comments yet.'} />
      <Pagination page={page} pageCount={Math.max(1, Math.ceil(total / pageSize))} onChange={setPage} pageSize={pageSize} total={total} onPageSize={setPageSize} />
      <p className="mt-2 text-xs text-muted-foreground">Showing the latest {items.length} comments.</p>
    </>
  );
}

export default function AdminComments() {
  useDocumentTitle('Admin · Comments');
  const [tab, setTab] = useState('reported');
  const [items, setItems] = useState(null); // [{commentId, reportCount, lastReportAt, comment}]
  const [error, setError] = useState('');
  const [busyId, setBusyId] = useState(null);

  function load() {
    setError('');
    getDocs(query(collection(db, 'reports'), orderBy('createdAt', 'desc')))
      .then(async (snap) => {
        const reports = snap.docs.map((d) => d.data());
        const byComment = new Map();
        for (const r of reports) {
          const existing = byComment.get(r.commentId);
          if (existing) {
            existing.reportCount += 1;
          } else {
            byComment.set(r.commentId, { commentId: r.commentId, reportCount: 1, lastReportAt: r.createdAt, songSlug: r.songSlug });
          }
        }

        const grouped = await Promise.all(
          [...byComment.values()].map(async (entry) => {
            const snap = await getDoc(doc(db, 'comments', entry.commentId));
            return { ...entry, comment: snap.exists() ? { id: snap.id, ...snap.data() } : null };
          }),
        );
        // Already-deleted comments (no longer exist) are filtered out - their
        // reports are stale and there's nothing left to moderate.
        setItems(grouped.filter((g) => g.comment).sort((a, b) => b.reportCount - a.reportCount));
      })
      .catch((err) => setError(err.message || 'Could not load reported comments.'));
  }
  useEffect(load, []);

  async function deleteComment(entry) {
    if (!window.confirm('Delete this comment? This removes it for everyone and clears its reports.')) return;
    setBusyId(entry.commentId);
    try {
      await deleteDoc(doc(db, 'comments', entry.commentId));
      // Clear the reports that pointed at it so it doesn't keep showing up.
      const reportsSnap = await getDocs(query(collection(db, 'reports'), where('commentId', '==', entry.commentId)));
      await Promise.all(reportsSnap.docs.map((d) => deleteDoc(d.ref)));
      setItems((prev) => prev.filter((x) => x.commentId !== entry.commentId));
    } catch (err) {
      setError(err.message || 'Could not delete this comment.');
    } finally {
      setBusyId(null);
    }
  }

  async function dismiss(entry) {
    setBusyId(entry.commentId);
    try {
      const reportsSnap = await getDocs(query(collection(db, 'reports'), where('commentId', '==', entry.commentId)));
      await Promise.all(reportsSnap.docs.map((d) => deleteDoc(d.ref)));
      setItems((prev) => prev.filter((x) => x.commentId !== entry.commentId));
    } catch (err) {
      setError(err.message || 'Could not dismiss these reports.');
    } finally {
      setBusyId(null);
    }
  }

  const reportedColumns = [
    { id: 'text', label: 'Comment', cell: (e) => <p className="line-clamp-3 max-w-xl break-words text-foreground">{e.comment.text}</p> },
    { id: 'author', label: 'Author', cell: (e) => <span className="text-muted-foreground">{e.comment.displayName || 'a user'}</span> },
    {
      id: 'song',
      label: 'Song',
      className: 'hidden md:table-cell',
      cell: (e) => (
        <Link to={`/lyrics/${e.songSlug}`} className="text-xs text-[#8a6d00] hover:underline dark:text-juow-accent">
          {e.songSlug}
        </Link>
      ),
    },
    { id: 'reports', label: 'Reports', align: 'right', cell: (e) => <span className="rounded-[2px] bg-destructive/10 px-2 py-0.5 text-xs font-medium tabular-nums text-destructive">{e.reportCount}</span> },
    { id: 'last', label: 'Last report', className: 'hidden md:table-cell', cell: (e) => <span className="whitespace-nowrap text-xs text-muted-foreground">{toDate(e.lastReportAt)?.toLocaleDateString() ?? '—'}</span> },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (e) => (
        <div className="flex items-center justify-end gap-2">
          <button type="button" onClick={() => dismiss(e)} disabled={busyId === e.commentId} className="inline-flex items-center gap-1.5 rounded-[3px] border border-border px-2.5 py-1 text-xs font-medium text-foreground hover:border-foreground/40 disabled:opacity-40">
            <X className="size-3.5" /> Dismiss
          </button>
          <button type="button" onClick={() => deleteComment(e)} disabled={busyId === e.commentId} className="inline-flex items-center gap-1.5 rounded-[3px] border border-destructive/50 px-2.5 py-1 text-xs font-medium text-destructive hover:bg-destructive/10 disabled:opacity-40">
            {busyId === e.commentId ? <Loader2 className="size-3.5 animate-spin" /> : <Trash2 className="size-3.5" />} Delete
          </button>
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-6 flex items-center gap-2.5">
        <MessageSquareWarning className="size-5 text-[#8a6d00] dark:text-juow-accent" />
        <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Comments</h1>
      </div>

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

      {tab === 'recent' ? (
        <RecentComments />
      ) : (
        <>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      {!error && items === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : items?.length === 0 ? (
        <p className="text-sm text-muted-foreground">No reported comments right now.</p>
      ) : items ? (
        <DataTable
          columns={reportedColumns}
          rows={items}
          rowKey={(e) => e.commentId}
          empty="No reported comments right now."
        />
      ) : null}
        </>
      )}
    </div>
  );
}
