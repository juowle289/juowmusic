import { useEffect, useState } from 'react';
import { Loader2, ShieldBan, ShieldCheck, ShieldPlus, ShieldMinus, Users } from 'lucide-react';
import { useMemo } from 'react';
import { useAuth } from '@/context/AuthContext';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import BulkBar from '@/components/admin/BulkBar';
import useRowSelection from '@/components/admin/useRowSelection';
import Toolbar, { FilterSelect } from '@/components/admin/Toolbar';
import {
  listUsers,
  listUsersFromFirestore,
  setUserDisabled,
  setUserRole,
  setUserRoleViaFirestore,
} from '@/lib/adminUsersApi';
import useDocumentTitle from '@/hooks/useDocumentTitle';

function fmtDate(iso) {
  if (!iso) return '—';
  return new Date(iso).toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
}

export default function AdminUsers() {
  useDocumentTitle('Admin · Users');
  const { user: me } = useAuth();
  const [q, setQ] = useState('');
  const [role, setRole] = useState('all');
  const [sort, setSort] = useState({ key: 'joined', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [users, setUsers] = useState(null);
  const [nextPageToken, setNextPageToken] = useState(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [busyUid, setBusyUid] = useState(null);
  const [error, setError] = useState('');
  // When the server API can't be reached (not deployed, running plain `npm run dev`, or no service-account
  // key) the tab falls back to the Firestore profile mirror instead of showing nothing.
  const [fallbackReason, setFallbackReason] = useState('');

  function load() {
    setError('');
    setFallbackReason('');
    listUsers()
      .then((data) => {
        setUsers(data.users);
        setNextPageToken(data.nextPageToken);
      })
      .catch((apiErr) => {
        listUsersFromFirestore()
          .then((data) => {
            setUsers(data.users);
            setNextPageToken(null);
            setFallbackReason(apiErr.message || 'The users API is unavailable.');
          })
          .catch((err) => setError(err.message || apiErr.message || 'Could not load users.'));
      });
  }
  useEffect(load, []);

  const visibleUsers = useMemo(() => {
    if (!users) return [];
    const query = q.trim().toLowerCase();
    const time = (v) => (v ? new Date(v).getTime() || 0 : 0);
    const key = {
      name: (u) => (u.displayName || u.email || '').toLowerCase(),
      role: (u) => (u.isAdmin ? 0 : u.disabled ? 2 : 1),
      joined: (u) => time(u.createdAt),
      seen: (u) => time(u.lastSignInAt),
    }[sort.key];
    return users
      .filter((u) => {
        if (role === 'admin' && !u.isAdmin) return false;
        if (role === 'disabled' && !u.disabled) return false;
        if (role === 'verified' && !u.emailVerified) return false;
        if (role === 'unverified' && u.emailVerified) return false;
        return !query || `${u.displayName ?? ''} ${u.email ?? ''} ${u.uid}`.toLowerCase().includes(query);
      })
      .sort((x, y) => {
        const a1 = key(x);
        const b1 = key(y);
        const c = typeof a1 === 'number' ? a1 - b1 : String(a1).localeCompare(String(b1));
        return sort.dir === 'asc' ? c : -c;
      });
  }, [users, q, role, sort]);
  useEffect(() => setPage(1), [q, role, sort, pageSize, users]);
  const pageCount = Math.max(1, Math.ceil(visibleUsers.length / pageSize));
  const pageRows = visibleUsers.slice((page - 1) * pageSize, page * pageSize);

  // Bulk disable / re-enable only (granting admin stays one-at-a-time on purpose). Never yourself.
  const [bulkBusy, setBulkBusy] = useState(false);
  const selection = useRowSelection({ rows: visibleUsers, pageRows, getId: (u) => u.uid, isSelectable: (u) => u.uid !== me?.uid, resetKey: `${q}|${role}` });

  async function setDisabledBulk(disabled) {
    const ids = (users ?? []).filter((u) => selection.selected.includes(u.uid) && Boolean(u.disabled) !== disabled).map((u) => u.uid);
    if (ids.length === 0) {
      setError(`The selected accounts are already ${disabled ? 'disabled' : 'enabled'}.`);
      return;
    }
    if (!window.confirm(`${disabled ? 'Disable' : 'Re-enable'} sign-in for ${ids.length} account${ids.length === 1 ? '' : 's'}?`)) return;
    setError('');
    setBulkBusy(true);
    const results = await Promise.allSettled(ids.map((uid) => setUserDisabled(uid, disabled)));
    const done = ids.filter((_, i) => results[i].status === 'fulfilled');
    setUsers((prev) => prev.map((x) => (done.includes(x.uid) ? { ...x, disabled } : x)));
    if (done.length < ids.length) setError(`Could not change ${ids.length - done.length} of ${ids.length} accounts.`);
    selection.setSelected([]);
    setBulkBusy(false);
  }

  async function loadMore() {
    if (!nextPageToken) return;
    setLoadingMore(true);
    try {
      const data = await listUsers(nextPageToken);
      setUsers((prev) => [...(prev ?? []), ...data.users]);
      setNextPageToken(data.nextPageToken);
    } catch (err) {
      setError(err.message || 'Could not load more users.');
    } finally {
      setLoadingMore(false);
    }
  }

  async function toggleAdmin(u) {
    const next = !u.isAdmin;
    if (!window.confirm(`${next ? 'Grant' : 'Revoke'} admin access for ${u.email || u.uid}?`)) return;
    setBusyUid(u.uid);
    try {
      if (fallbackReason) await setUserRoleViaFirestore(u.uid, next, u.email);
      else await setUserRole(u.uid, next, u.email);
      setUsers((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, isAdmin: next } : x)));
    } catch (err) {
      setError(err.message || `Could not ${next ? 'grant' : 'revoke'} admin access.`);
    } finally {
      setBusyUid(null);
    }
  }

  async function toggleDisabled(u) {
    const action = u.disabled ? 're-enable' : 'disable';
    if (!window.confirm(`${action === 'disable' ? 'Disable' : 'Re-enable'} sign-in for ${u.email || u.uid}?`)) return;
    setBusyUid(u.uid);
    try {
      await setUserDisabled(u.uid, !u.disabled);
      setUsers((prev) => prev.map((x) => (x.uid === u.uid ? { ...x, disabled: !x.disabled } : x)));
    } catch (err) {
      setError(err.message || `Could not ${action} this account.`);
    } finally {
      setBusyUid(null);
    }
  }

  const actionBtn = 'inline-flex items-center gap-1.5 rounded-[3px] border border-border px-2.5 py-1 text-xs font-medium text-foreground transition-colors disabled:opacity-40';
  const columns = [
    {
      id: 'name',
      label: 'User',
      sortable: true,
      cell: (u) => (
        <div className="min-w-0">
          <p className="truncate font-medium text-foreground">{u.displayName || u.email || u.uid}</p>
          <p className="truncate text-xs text-muted-foreground">{u.email}</p>
        </div>
      ),
    },
    {
      id: 'role',
      label: 'Role',
      sortable: true,
      cell: (u) => (
        <span className="flex flex-wrap gap-1.5">
          {u.uid === me?.uid && <span className="rounded-[2px] bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">You</span>}
          {u.isAdmin ? (
            <span className="rounded-[2px] bg-juow-accent/15 px-2 py-0.5 text-[11px] font-medium text-[#8a6d00] dark:text-juow-accent">Admin</span>
          ) : (
            <span className="rounded-[2px] bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Member</span>
          )}
          {u.disabled && <span className="rounded-[2px] bg-destructive/10 px-2 py-0.5 text-[11px] font-medium text-destructive">Disabled</span>}
          {!u.emailVerified && <span className="rounded-[2px] bg-amber-500/10 px-2 py-0.5 text-[11px] font-medium text-amber-600">Unverified</span>}
        </span>
      ),
    },
    { id: 'joined', label: 'Joined', sortable: true, className: 'hidden md:table-cell', cell: (u) => <span className="whitespace-nowrap text-xs text-muted-foreground">{fmtDate(u.createdAt)}</span> },
    { id: 'seen', label: 'Last seen', sortable: true, className: 'hidden md:table-cell', cell: (u) => <span className="whitespace-nowrap text-xs text-muted-foreground">{fmtDate(u.lastSignInAt)}</span> },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (u) => (
        <div className="flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={() => toggleAdmin(u)}
            disabled={busyUid === u.uid || u.uid === me?.uid}
            title={u.uid === me?.uid ? "You can't change your own admin access" : undefined}
            className={`${actionBtn} hover:border-juow-accent`}
          >
            {u.isAdmin ? <ShieldMinus className="size-3.5" /> : <ShieldPlus className="size-3.5" />}
            {u.isAdmin ? 'Revoke admin' : 'Make admin'}
          </button>
          {!fallbackReason && (
            <button
              type="button"
              onClick={() => toggleDisabled(u)}
              disabled={busyUid === u.uid || u.uid === me?.uid}
              title={u.uid === me?.uid ? "You can't disable your own account" : undefined}
              className={`${actionBtn} hover:border-destructive hover:text-destructive`}
            >
              {busyUid === u.uid ? <Loader2 className="size-3.5 animate-spin" /> : u.disabled ? <ShieldCheck className="size-3.5" /> : <ShieldBan className="size-3.5" />}
              {u.disabled ? 'Re-enable' : 'Disable'}
            </button>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-6 flex items-center gap-2.5">
        <Users className="size-5 text-[#8a6d00] dark:text-juow-accent" />
        <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Users</h1>
      </div>

      {fallbackReason && (
        <div className="mb-4 rounded-[2px] border border-juow-accent/40 bg-juow-accent/10 px-3 py-2 text-xs text-foreground">
          <p className="font-medium">Showing the accounts saved in Firestore (users/{'{uid}'}).</p>
          <p className="mt-1 text-muted-foreground">
            The server API couldn&apos;t list every Firebase account ({fallbackReason}). Accounts appear here the next time they sign in; the
            disable/enable action needs the API. To list all accounts, deploy to Vercel (or run <code>vercel dev</code>) and set
            FIREBASE_SERVICE_ACCOUNT_KEY.
          </p>
        </div>
      )}

      {error && (
        <p className="mb-4 text-sm text-destructive">
          {error}
          {error.includes('FIREBASE_SERVICE_ACCOUNT_KEY') && (
            <>
              {' '}
              — this tab needs a Firebase service account key set up server-side (see the README for setup steps).
            </>
          )}
        </p>
      )}

      {users === null && !error ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : users ? (
        <>
          <Toolbar query={q} onQuery={setQ} placeholder="Name, email or uid" canClear={q !== '' || role !== 'all'} onClear={() => { setQ(''); setRole('all'); }}>
            <FilterSelect
              label="Show"
              value={role}
              onChange={setRole}
              options={[['all', 'Everyone'], ['admin', 'Admins'], ['disabled', 'Disabled'], ['verified', 'Email verified'], ['unverified', 'Email not verified']]}
            />
          </Toolbar>
          {nextPageToken && q && (
            <p className="mb-2 text-xs text-muted-foreground">Searching the accounts loaded so far - use “Load more” to include the rest.</p>
          )}
          <DataTable
            columns={columns}
            rows={pageRows}
            rowKey={(u) => u.uid}
            sort={sort}
            {...(fallbackReason ? {} : selection.tableProps)}
            onSort={(key) => setSort((s0) => (s0.key === key ? { key, dir: s0.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'name' ? 'asc' : 'desc' }))}
            empty={users.length === 0 ? 'No accounts yet.' : 'No accounts match these filters.'}
          />
          <Pagination page={page} pageCount={pageCount} onChange={setPage} pageSize={pageSize} total={visibleUsers.length} onPageSize={setPageSize} />
          {!fallbackReason && (
            <BulkBar
              {...selection.barProps}
              busy={bulkBusy}
              actions={[
                { label: 'Disable', icon: ShieldBan, onClick: () => setDisabledBulk(true), destructive: true },
                { label: 'Re-enable', icon: ShieldCheck, onClick: () => setDisabledBulk(false) },
              ]}
            />
          )}

          {nextPageToken && (
            <button
              type="button"
              onClick={loadMore}
              disabled={loadingMore}
              className="mt-4 inline-flex items-center gap-1.5 rounded-[2px] border border-border px-4 py-2 text-sm font-medium text-foreground hover:border-juow-accent"
            >
              {loadingMore && <Loader2 className="size-4 animate-spin" />}
              Load more
            </button>
          )}
        </>
      ) : null}
    </div>
  );
}
