import { useEffect, useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ArrowLeftRight, AudioLines, Copy, ExternalLink, Eye, EyeOff, ImageOff, Link2, Lock, Music4, Pencil, Plus, RefreshCw, Trash2 } from 'lucide-react';
import { playableTracks } from '@/data/playableTracks';
import { readAdminIndex, songsAdmin } from '@/lib/adminData';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import BulkBar from '@/components/admin/BulkBar';
import StatusBadge from '@/components/admin/StatusBadge';
import Toolbar, { FilterSelect } from '@/components/admin/Toolbar';
import ImportExportDialog from '@/components/admin/ImportExportDialog';
import YouTubeAdminImport from '@/components/admin/YouTubeAdminImport';
import GeniusBulkFill from '@/components/admin/GeniusBulkFill';
import useDocumentTitle from '@/hooks/useDocumentTitle';
import { cn } from '@/lib/utils';

// The hand-written songs that ship with the app (src/data/lyrics/*.json): shown
// with a gold outline, read-only - edit their JSON files instead.
const BUILTIN_SONGS = playableTracks.map((t) => ({
  id: t.slug,
  songTitle: t.songTitle,
  artistName: t.artistName,
  coverSrc: t.coverSrc,
  audioSrc: t.audioSrc,
  lyrics: '1',
  artistSlug: '-',
  builtin: true,
}));

const PAGE_SIZE_KEY = 'admin_page_size';
const iconBtn = 'rounded-[3px] p-1.5 text-muted-foreground transition-colors hover:text-[#8a6d00] disabled:opacity-40 dark:hover:text-juow-accent';

const SORTERS = {
  title: (a, b) => (a.songTitle || a.id).localeCompare(b.songTitle || b.id),
  artist: (a, b) => (a.artistName || '').localeCompare(b.artistName || ''),
  genre: (a, b) => (a.genre || '').localeCompare(b.genre || ''),
  status: (a, b) => (a.status || 'published').localeCompare(b.status || 'published'),
  views: (a, b) => (a.views ?? 0) - (b.views ?? 0),
  updated: (a, b) => (a.updatedAt ?? 0) - (b.updatedAt ?? 0),
};

export default function AdminSongsList() {
  useDocumentTitle('Admin · Songs');
  const navigate = useNavigate();
  const [songs, setSongs] = useState(null);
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
  const [ytOpen, setYtOpen] = useState(false);

  function load() {
    setLoadError('');
    readAdminIndex()
      .then((d) => setSongs(d.songs))
      .catch((err) => {
        setLoadError(err.message || 'Could not load songs.');
        setSongs((prev) => prev ?? []);
      });
  }
  useEffect(load, []);

  const filtersActive = q !== '' || status !== 'all' || source !== 'all' || issue !== 'all';
  function clearFilters() {
    setQ('');
    setStatus('all');
    setSource('all');
    setIssue('all');
  }

  const filtered = useMemo(() => {
    if (!songs) return [];
    const query = q.trim().toLowerCase();
    const list = [...songs, ...BUILTIN_SONGS].filter((s) => {
      if (source === 'editable' && s.builtin) return false;
      if (source === 'builtin' && !s.builtin) return false;
      if (status === 'published' && (s.builtin ? false : s.status === 'draft')) return false;
      if (status === 'draft' && (s.builtin || s.status !== 'draft')) return false;
      if (issue === 'nocover' && s.coverSrc) return false;
      if (issue === 'noaudio' && s.audioSrc) return false;
      if (issue === 'nolyrics' && s.lyrics) return false;
      if (issue === 'nolink' && s.artistSlug) return false;
      if (query && !`${s.songTitle ?? ''} ${s.artistName ?? ''} ${s.id}`.toLowerCase().includes(query)) return false;
      return true;
    });
    const cmp = SORTERS[sort.key];
    list.sort((a, b) => (sort.dir === 'asc' ? cmp(a, b) : cmp(b, a)));
    return list;
  }, [songs, q, status, source, issue, sort]);

  useEffect(() => setSelected([]), [q, status, source, issue]);
  useEffect(() => setPage(1), [q, status, source, issue, sort, pageSize, songs]);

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
    setSort((s) => (s.key === key ? { key, dir: s.dir === 'asc' ? 'desc' : 'asc' } : { key, dir: key === 'title' || key === 'artist' || key === 'genre' ? 'asc' : 'desc' }));
  const toggleRow = (id) => setSelected((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  const toggleAll = () => setSelected((prev) => (allOnPage ? prev.filter((id) => !pageIds.includes(id)) : [...new Set([...prev, ...pageIds])]));

  async function runBulk(action) {
    if (selected.length === 0) return;
    if (action === 'delete' && !window.confirm(`Delete ${selected.length} songs? This can't be undone.`)) return;
    setError('');
    setBulkBusy(true);
    try {
      if (action === 'delete') {
        const { warning } = await songsAdmin.bulkRemove(selected);
        setSongs((prev) => prev.filter((x) => !selected.includes(x.id)));
        if (warning) setError(warning);
      } else {
        const next = action === 'publish' ? 'published' : 'draft';
        await songsAdmin.bulkSetStatus(selected, next);
        setSongs((prev) => prev.map((x) => (selected.includes(x.id) ? { ...x, status: next } : x)));
      }
      setSelected([]);
    } catch (err) {
      setError(err.message || 'Bulk action failed.');
    } finally {
      setBulkBusy(false);
    }
  }

  async function handleDelete(s) {
    if (!window.confirm(`Delete "${s.songTitle || s.id}"? This can't be undone.`)) return;
    setError('');
    setBusyId(s.id);
    try {
      const { warning } = await songsAdmin.remove(s.id);
      setSongs((prev) => prev.filter((x) => x.id !== s.id));
      if (warning) setError(warning);
    } catch (err) {
      setError(err.message || 'Could not delete this song.');
    } finally {
      setBusyId(null);
    }
  }

  async function toggleStatus(s) {
    const next = s.status === 'draft' ? 'published' : 'draft';
    setError('');
    setBusyId(s.id);
    try {
      await songsAdmin.update(s.id, { status: next });
      setSongs((prev) => prev.map((x) => (x.id === s.id ? { ...x, status: next } : x)));
    } catch (err) {
      setError(err.message || 'Could not change this song’s status.');
    } finally {
      setBusyId(null);
    }
  }

  async function handleDuplicate(s) {
    setError('');
    setBusyId(s.id);
    try {
      navigate(`/admin/songs/${await songsAdmin.duplicate(s.id)}`);
    } catch (err) {
      setError(err.message || 'Could not duplicate this song.');
      setBusyId(null);
    }
  }

  const columns = [
    {
      id: 'title',
      label: 'Song',
      sortable: true,
      cell: (s) => (
        <div className="flex items-center gap-3">
          {s.coverSrc ? (
            <img src={s.coverSrc} alt="" loading="lazy" className="size-9 shrink-0 rounded object-cover" />
          ) : (
            <div className="grid size-9 shrink-0 place-items-center rounded bg-muted">
              <Music4 className="size-4 text-muted-foreground" />
            </div>
          )}
          <div className="min-w-0">
            {s.builtin ? (
              <p className="truncate font-medium text-foreground">{s.songTitle}</p>
            ) : (
              <Link to={`/admin/songs/${s.id}`} className="block truncate font-medium text-foreground hover:underline">
                {s.songTitle || s.id}
              </Link>
            )}
            <p className="flex items-center gap-2 truncate text-xs text-muted-foreground">
              <span className="truncate">/lyrics/{s.id}</span>
              {!s.builtin && !s.coverSrc && (
                <span className="inline-flex items-center gap-0.5 text-destructive" title="No cover art"><ImageOff className="size-3" /> cover</span>
              )}
              {!s.builtin && !s.audioSrc && (
                <span className="inline-flex items-center gap-0.5 text-destructive" title="No audio"><AudioLines className="size-3" /> audio</span>
              )}
            </p>
          </div>
        </div>
      ),
    },
    { id: 'artist', label: 'Artist', sortable: true, cell: (s) => <span className="text-foreground">{s.artistName || '—'}</span> },
    { id: 'genre', label: 'Genre', sortable: true, className: 'hidden lg:table-cell', cell: (s) => <span className="text-muted-foreground">{s.genre || '—'}</span> },
    {
      id: 'status',
      label: 'Status',
      sortable: true,
      cell: (s) =>
        s.builtin ? (
          <span className="rounded-[2px] bg-juow-accent/15 px-2 py-0.5 text-[11px] font-medium text-[#8a6d00] dark:text-juow-accent">Built-in</span>
        ) : (
          <StatusBadge status={s.status} />
        ),
    },
    { id: 'views', label: 'Views', sortable: true, align: 'right', cell: (s) => <span className="tabular-nums text-muted-foreground">{s.builtin ? '—' : (s.views ?? 0).toLocaleString()}</span> },
    {
      id: 'updated',
      label: 'Updated',
      sortable: true,
      className: 'hidden md:table-cell',
      cell: (s) =>
        s.updatedAt ? (
          <span className="whitespace-nowrap text-xs text-muted-foreground" title={new Date(s.updatedAt).toLocaleString()}>
            {new Date(s.updatedAt).toLocaleDateString()}
          </span>
        ) : (
          <span className="text-muted-foreground/50">—</span>
        ),
    },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (s) => (
        <div className="flex items-center justify-end">
          <Link to={`/lyrics/${s.id}${s.status === 'draft' ? '?preview=1' : ''}`} target="_blank" rel="noreferrer" className={iconBtn} aria-label="View on site" title={s.status === 'draft' ? 'Preview draft' : 'View on site'}>
            <ExternalLink className="size-4" />
          </Link>
          {s.builtin ? (
            <span className="p-1.5 text-muted-foreground/60" title="Built-in song - edit src/data/lyrics/" aria-label="Read-only">
              <Lock className="size-4" />
            </span>
          ) : (
            <>
              <button type="button" onClick={() => toggleStatus(s)} disabled={busyId === s.id} className={iconBtn} aria-label={s.status === 'draft' ? 'Publish' : 'Unpublish'} title={s.status === 'draft' ? 'Publish' : 'Move back to draft'}>
                {s.status === 'draft' ? <Eye className="size-4" /> : <EyeOff className="size-4" />}
              </button>
              <button type="button" onClick={() => handleDuplicate(s)} disabled={busyId === s.id} className={iconBtn} aria-label="Duplicate" title="Duplicate as a draft">
                <Copy className="size-4" />
              </button>
              <Link to={`/admin/songs/${s.id}`} className={iconBtn} aria-label="Edit">
                <Pencil className="size-4" />
              </Link>
              <button type="button" onClick={() => handleDelete(s)} disabled={busyId === s.id} className={cn(iconBtn, 'hover:!text-destructive')} aria-label="Delete">
                <Trash2 className="size-4" />
              </button>
            </>
          )}
        </div>
      ),
    },
  ];

  const draftCount = (songs ?? []).filter((s) => s.status === 'draft').length;

  return (
    <div>
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Songs</h1>
          {songs && (
            <p className="mt-1 text-xs text-muted-foreground">
              {songs.length} editable{draftCount > 0 ? ` · ${draftCount} draft${draftCount === 1 ? '' : 's'}` : ''} ·{' '}
              <span className="text-[#8a6d00] dark:text-juow-accent">{BUILTIN_SONGS.length} built-in (gold outline, read-only)</span>
            </p>
          )}
        </div>
        <Link to="/admin/songs/new" className="inline-flex items-center gap-1.5 rounded-[3px] border border-juow-accent px-4 py-2 text-sm font-medium text-[#8a6d00] transition-colors hover:bg-juow-accent hover:text-black dark:text-juow-accent">
          <Plus className="size-4" /> New song
        </Link>
      </div>

      <Toolbar
        query={q}
        onQuery={setQ}
        placeholder="Title, artist or slug"
        canClear={filtersActive}
        onClear={clearFilters}
        actions={
          <>
          <GeniusBulkFill kind="songs" rows={geniusRows} scopeLabel={geniusScope} onFinished={load} />
          <button type="button" onClick={() => setYtOpen(true)} className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-border px-3 text-xs font-medium text-foreground transition-colors hover:border-juow-accent">
            <Link2 className="size-3.5" /> From YouTube
          </button>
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
          options={[['all', 'Any'], ['nocover', 'Missing cover'], ['noaudio', 'Missing audio'], ['nolyrics', 'Missing lyrics'], ['nolink', 'No artist page linked']]}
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

      {songs === null ? (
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
            empty={filtersActive ? 'No songs match these filters.' : loadError ? 'Songs could not be loaded.' : 'No songs yet - add your first one above.'}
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
      {ytOpen && <YouTubeAdminImport onClose={() => setYtOpen(false)} onImported={load} />}
      {dataOpen && <ImportExportDialog kind="songs" onClose={() => setDataOpen(false)} onImported={load} />}
    </div>
  );
}
