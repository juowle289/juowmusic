import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeftRight, Copy, ExternalLink, Eye, EyeOff, Lock, Pencil, Plus, RefreshCw, Trash2, Users } from 'lucide-react';
import { ARTISTS_BY_SLUG } from '@/data/artists';
import { artistsAdmin, readAdminIndex, songsForArtist } from '@/lib/adminData';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import BulkBar from '@/components/admin/BulkBar';
import StatusBadge from '@/components/admin/StatusBadge';
import Toolbar, { FilterSelect } from '@/components/admin/Toolbar';
import ImportExportDialog from '@/components/admin/ImportExportDialog';
import GeniusBulkFill from '@/components/admin/GeniusBulkFill';
import useDocumentTitle from '@/hooks/useDocumentTitle';
import { cn } from '@/lib/utils';

// Hand-written artist pages (src/data/artists/*.json): gold outline, read-only.
const BUILTIN_ARTISTS = Object.values(ARTISTS_BY_SLUG).map((a) => ({
  id: a.slug,
  displayName: a.displayName,
  avatarImg: a.avatarImg,
  genre: a.genre,
  country: a.countryName || '',
  countryFlag: a.countryFlag || '',
  builtin: true,
}));

const PAGE_SIZE_KEY = 'admin_page_size';
const iconBtn = 'rounded-[3px] p-1.5 text-muted-foreground transition-colors hover:text-[#8a6d00] disabled:opacity-40 dark:hover:text-juow-accent';

const SORTERS = {
  name: (a, b) => (a.displayName || a.id).localeCompare(b.displayName || b.id),
  genre: (a, b) => (a.genre || '').localeCompare(b.genre || ''),
  country: (a, b) => (a.country || '').localeCompare(b.country || ''),
  songs: (a, b) => (a._songs ?? 0) - (b._songs ?? 0),
  status: (a, b) => (a.status || 'published').localeCompare(b.status || 'published'),
  updated: (a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0),
};

export default function AdminArtistsList() {
  useDocumentTitle('Admin · Artists');
  const navigate = useNavigate();
  const [artists, setArtists] = useState(null);
  const [songCounts, setSongCounts] = useState({});
  const [loadError, setLoadError] = useState('');
  const [error, setError] = useState('');
  const [q, setQ] = useState('');
  const [status, setStatus] = useState('all');
  const [source, setSource] = useState('all');
  const [issue, setIssue] = useState('all');
  const [sort, setSort] = useState({ key: 'updated', dir: 'desc' });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(() => Number(localStorage.getItem(PAGE_SIZE_KEY)) || 25);
  const [selected, setSelected] = useState([]);
  const [bulkBusy, setBulkBusy] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [dataOpen, setDataOpen] = useState(false);

  function load() {
    setLoadError('');
    readAdminIndex()
      .then((d) => {
        setArtists(d.artists);
        // Songs per artist, matched by artistSlug or (older songs) exact name.
        const counts = {};
        d.songs.forEach((s) => {
          const key = s.artistSlug || `name:${(s.artistName || '').toLowerCase()}`;
          counts[key] = (counts[key] ?? 0) + 1;
        });
        setSongCounts(counts);
      })
      .catch((err) => {
        setLoadError(err.message || 'Could not load artists.');
        setArtists((prev) => prev ?? []);
      });
  }
  useEffect(load, []);

  const filtersActive = q !== '' || status !== 'all' || source !== 'all' || issue !== 'all';
  const clearFilters = () => {
    setQ('');
    setStatus('all');
    setSource('all');
    setIssue('all');
  };

  const filtered = useMemo(() => {
    if (!artists) return [];
    const query = q.trim().toLowerCase();
    const withCounts = [...artists, ...BUILTIN_ARTISTS].map((a) => ({
      ...a,
      _songs: a.builtin ? 0 : (songCounts[a.id] ?? 0) + (a.displayName ? (songCounts[`name:${a.displayName.toLowerCase()}`] ?? 0) : 0),
    }));
    const list = withCounts.filter((a) => {
      if (source === 'editable' && a.builtin) return false;
      if (source === 'builtin' && !a.builtin) return false;
      if (status === 'published' && !a.builtin && a.status === 'draft') return false;
      if (status === 'draft' && (a.builtin || a.status !== 'draft')) return false;
      if (issue === 'noavatar' && a.avatarImg) return false;
      if (issue === 'nogenre' && a.genre) return false;
      if (issue === 'nocountry' && a.country && a.countryFlag) return false;
      if (issue === 'nosongs' && (a.builtin || a._songs > 0)) return false;
      if (query && !`${a.displayName ?? ''} ${a.id}`.toLowerCase().includes(query)) return false;
      return true;
    });
    const cmp = SORTERS[sort.key];
    list.sort((a, b) => (sort.dir === 'asc' ? cmp(a, b) : cmp(b, a)));
    return list;
  }, [artists, songCounts, q, status, source, issue, sort]);

  useEffect(() => setSelected([]), [q, status, source, issue]);
  useEffect(() => setPage(1), [q, status, source, issue, sort, pageSize, artists]);

  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const pageRows = filtered.slice((page - 1) * pageSize, page * pageSize);
  const pageIds = pageRows.filter((r) => !r.builtin).map((r) => r.id);
  const allOnPage = pageIds.length > 0 && pageIds.every((id) => selected.includes(id));
  const someOnPage = pageIds.some((id) => selected.includes(id));
  const matchingIds = filtered.filter((r) => !r.builtin).map((r) => r.id);
  // Genius bulk fetch: the ticked rows if any, otherwise everything the current filters show (built-ins are read-only).
  const geniusRows = useMemo(() => {
    const picked = new Set(selected);
    return selected.length ? filtered.filter((r) => picked.has(r.id)) : filtered.filter((r) => !r.builtin);
  }, [filtered, selected]);
  const geniusScope = selected.length ? 'đang chọn' : filtersActive ? 'đang hiển thị theo bộ lọc' : 'toàn bộ';

  const toggleSort = (key) =>
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: ['name', 'genre', 'country'].includes(key) ? 'asc' : 'desc' }));
  const toggleRow = (id) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleAll = () => setSelected((prev) => (allOnPage ? prev.filter((id) => !pageIds.includes(id)) : [...new Set([...prev, ...pageIds])]));

  async function runBulk(action) {
    if (selected.length === 0) return;
    if (action === 'delete' && !window.confirm(`Delete ${selected.length} artists? Their songs stay, but lose the artist page link.`)) return;
    setError('');
    setBulkBusy(true);
    try {
      if (action === 'delete') {
        await artistsAdmin.bulkRemove(selected);
        setArtists((prev) => prev.filter((x) => !selected.includes(x.id)));
      } else {
        const next = action === 'publish' ? 'published' : 'draft';
        await artistsAdmin.bulkSetStatus(selected, next);
        setArtists((prev) => prev.map((x) => (selected.includes(x.id) ? { ...x, status: next } : x)));
      }
      setSelected([]);
    } catch (err) {
      setError(err.message || 'Bulk action failed.');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleDelete(a) {
    setError('');
    setBusyId(a.id);
    try {
      const linked = await songsForArtist(a.id, a.displayName);
      const warning = linked.length
        ? `\n\n${linked.length} song${linked.length === 1 ? ' is' : 's are'} linked to this artist. They won't be deleted, but they'll lose their artist profile link.`
        : '';
      if (!window.confirm(`Delete "${a.displayName || a.id}"? This can't be undone.${warning}`)) return;
      await artistsAdmin.remove(a.id);
      setArtists((prev) => prev.filter((x) => x.id !== a.id));
    } catch (err) {
      setError(err.message || 'Could not delete this artist.');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleStatus(a) {
    const next = a.status === 'draft' ? 'published' : 'draft';
    setError('');
    setBusyId(a.id);
    try {
      await artistsAdmin.update(a.id, { status: next });
      setArtists((prev) => prev.map((x) => (x.id === a.id ? { ...x, status: next } : x)));
    } catch (err) {
      setError(err.message || 'Could not change this artist’s status.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDuplicate(a) {
    setError('');
    setBusyId(a.id);
    try {
      navigate(`/admin/artists/${await artistsAdmin.duplicate(a.id)}`);
    } catch (err) {
      setError(err.message || 'Could not duplicate this artist.');
      setBusyId(null);
    }
  }

  const columns = [
    {
      id: 'name',
      label: 'Artist',
      sortable: true,
      cell: (a) => (
        <div className="flex items-center gap-3">
          {a.avatarImg ? (
            <img src={a.avatarImg} alt="" loading="lazy" className="size-9 shrink-0 rounded-full object-cover" />
          ) : (
            <div className="grid size-9 shrink-0 place-items-center rounded-full bg-muted">
              <Users className="size-4 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0">
            {a.builtin ? (
              <p className="truncate font-medium text-foreground">{a.displayName}</p>
            ) : (
              <Link to={`/admin/artists/${a.id}`} className="block truncate font-medium text-foreground hover:underline">
                {a.displayName || a.id}
              </Link>
            )}
            <p className="truncate text-xs text-muted-foreground">/artist/{a.id}</p>
          </div>
        </div>
      ),
    },
    { id: 'genre', label: 'Genre', sortable: true, cell: (a) => <span className="text-muted-foreground">{a.genre || '—'}</span> },
    {
      id: 'country',
      label: 'Country',
      sortable: true,
      className: 'hidden md:table-cell',
      cell: (a) => (
        <span className="inline-flex items-center gap-2 text-muted-foreground">
          {a.countryFlag && <img src={a.countryFlag} alt="" className="h-3.5 w-5 rounded-[1px] object-cover" />}
          {a.country || '—'}
        </span>
      ),
    },
    { id: 'songs', label: 'Songs', sortable: true, align: 'right', cell: (a) => <span className="tabular-nums text-muted-foreground">{a.builtin ? '—' : a._songs}</span> },
    {
      id: 'status',
      label: 'Status',
      sortable: true,
      cell: (a) =>
        a.builtin ? (
          <span className="rounded-[2px] bg-juow-accent/15 px-2 py-0.5 text-[11px] font-medium text-[#8a6d00] dark:text-juow-accent">Built-in</span>
        ) : (
          <StatusBadge status={a.status} />
        ),
    },
    {
      id: 'updated',
      label: 'Updated',
      sortable: true,
      className: 'hidden md:table-cell',
      cell: (a) =>
        a.updatedAt ? (
          <span className="whitespace-nowrap text-xs text-muted-foreground" title={new Date(a.updatedAt).toLocaleString()}>
            {new Date(a.updatedAt).toLocaleDateString()}
          </span>
        ) : (
          <span className="text-muted-foreground/50">—</span>
        ),
    },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (a) => (
        <div className="flex items-center justify-end">
          <Link to={`/artist/${a.id}${a.status === 'draft' ? '?preview=1' : ''}`} target="_blank" rel="noreferrer" className={iconBtn} aria-label="View on site" title={a.status === 'draft' ? 'Preview draft' : 'View on site'}>
            <ExternalLink className="size-4" />
          </Link>
          {a.builtin ? (
            <span className="p-1.5 text-muted-foreground/60" title="Built-in artist - edit src/data/artists/" aria-label="Read-only">
              <Lock className="size-4" />
            </span>
          ) : (
            <>
              <button type="button" onClick={() => toggleStatus(a)} disabled={busyId === a.id} className={iconBtn} aria-label={a.status === 'draft' ? 'Publish' : 'Unpublish'} title={a.status === 'draft' ? 'Publish' : 'Move back to draft'}>
                {a.status === 'draft' ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
              </button>
              <button type="button" onClick={() => handleDuplicate(a)} disabled={busyId === a.id} className={iconBtn} aria-label="Duplicate" title="Duplicate as a draft">
                <Copy className="size-4" />
              </button>
              <Link to={`/admin/artists/${a.id}`} className={iconBtn} aria-label="Edit">
                <Pencil className="size-4" />
              </Link>
              <button type="button" onClick={() => handleDelete(a)} disabled={busyId === a.id} className={cn(iconBtn, 'hover:!text-destructive')} aria-label="Delete">
                <Trash2 className="size-4" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Artists</h1>
          {artists && (
            <p className="mt-1 text-xs text-muted-foreground">
              {artists.length} editable ·{' '}
              <span className="text-[#8a6d00] dark:text-juow-accent">{BUILTIN_ARTISTS.length} built-in (gold outline, read-only)</span>
            </p>
          )}
        </div>
        <Link to="/admin/artists/new" className="inline-flex items-center gap-1.5 rounded-[3px] border border-juow-accent px-4 py-2 text-sm font-medium text-[#8a6d00] transition-colors hover:bg-juow-accent hover:text-black dark:text-juow-accent">
          <Plus className="size-4" /> New artist
        </Link>
      </div>

      <Toolbar
        query={q}
        onQuery={setQ}
        placeholder="Name or slug"
        canClear={filtersActive}
        onClear={clearFilters}
        actions={
          <>
          <GeniusBulkFill kind="artists" rows={geniusRows} scopeLabel={geniusScope} onFinished={load} />
          <button type="button" onClick={() => setDataOpen(true)} className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-border px-3 text-xs font-medium text-foreground transition-colors hover:border-juow-accent">
            <ArrowLeftRight className="size-3.5" /> Import / Export
          </button>
          </>
        }
      >
        <FilterSelect label="Status" value={status} onChange={setStatus} options={[['all', 'All'], ['published', 'Published'], ['draft', 'Draft']]} />
        <FilterSelect label="Source" value={source} onChange={setSource} options={[['all', 'All'], ['editable', 'Editable'], ['builtin', 'Built-in']]} />
        <FilterSelect
          label="Issues"
          value={issue}
          onChange={setIssue}
          options={[['all', 'Any'], ['noavatar', 'Missing avatar'], ['nogenre', 'Missing genre'], ['nocountry', 'Missing country / flag'], ['nosongs', 'No songs']]}
        />
      </Toolbar>

      {error && <p className="mb-3 text-sm text-destructive">{error}</p>}
      {loadError && (
        <p className="mb-3 flex flex-wrap items-center gap-3 text-sm text-destructive">
          {loadError}
          <button type="button" onClick={load} className="inline-flex items-center gap-1 underline underline-offset-4">
            <RefreshCw className="size-3.5" /> Retry
          </button>
        </p>
      )}

      {artists === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={pageRows}
            rowKey={(r) => r.id}
            sort={sort}
            onSort={toggleSort}
            selectable
            isSelectable={(r) => !r.builtin}
            selectedIds={selected}
            onToggleRow={toggleRow}
            allSelected={allOnPage}
            someSelected={someOnPage}
            onToggleAll={toggleAll}
            rowClassName={(r) => (r.builtin ? 'shadow-[inset_0_0_0_1px_var(--color-juow-accent)]' : '')}
            empty={filtersActive ? 'No artists match these filters.' : loadError ? 'Artists could not be loaded.' : 'No artists yet - add your first one above.'}
          />
          <Pagination page={page} pageCount={pageCount} onChange={setPage} pageSize={pageSize} total={filtered.length} onPageSize={(n) => { localStorage.setItem(PAGE_SIZE_KEY, String(n)); setPageSize(n); }} />
        </>
      )}

      <BulkBar
        selectedCount={selected.length}
        matchingCount={matchingIds.length}
        onSelectAllMatching={() => setSelected(matchingIds)}
        onClear={() => setSelected([])}
        onPublish={() => runBulk('publish')}
        onDraft={() => runBulk('draft')}
        onDelete={() => runBulk('delete')}
        busy={bulkBusy}
      />
      {dataOpen && <ImportExportDialog kind="artists" onClose={() => setDataOpen(false)} onImported={load} />}
    </div>
  );
}
