import { useEffect, useMemo, useState } from 'react';
import { CheckCircle2, Loader2, Lock, Pencil, Plus, Save, Trash2, X } from 'lucide-react';
import { countriesAdmin } from '@/lib/adminData';
import { BUILTIN_COUNTRIES } from '@/data/countries';
import { slugify } from '@/lib/slug';
import { validateOptionalUrl } from '@/lib/slug';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import Field from '@/components/admin/Field';
import FileUploadField from '@/components/admin/FileUploadField';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import BulkBar from '@/components/admin/BulkBar';
import Toolbar, { FilterSelect } from '@/components/admin/Toolbar';
import useRowSelection from '@/components/admin/useRowSelection';
import { cn } from '@/lib/utils';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const EMPTY = { name: '', flag: '' };

function Flag({ src, className }) {
  return src ? (
    <img src={src} alt="" className={cn('h-6 w-9 shrink-0 rounded-[2px] border border-border object-cover', className)} />
  ) : (
    <div className="h-6 w-9 shrink-0 rounded-[2px] border border-dashed border-border" />
  );
}

/** Country catalogue: name + flag image. Picking a country on an artist fills
 * in its flag automatically. The four built-in countries are read-only (gold
 * outline); everything else is added/edited/deleted here, with the flag
 * image uploaded straight to Vercel Blob. */
export default function AdminCountries() {
  useDocumentTitle('Admin · Countries');
  const [items, setItems] = useState(null);
  const [editing, setEditing] = useState(null); // null | 'new' | country id
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const [busyId, setBusyId] = useState(null);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [q, setQ] = useState('');
  const [source, setSource] = useState('all');
  const [dir, setDir] = useState('asc');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);
  const [bulkBusy, setBulkBusy] = useState(false);

  function load() {
    countriesAdmin
      .list()
      .then(setItems)
      .catch((err) => {
        setError(err.message || 'Could not load countries.');
        setItems([]);
      });
  }
  useEffect(load, []);

  const takenNames = useMemo(
    () => new Set([...BUILTIN_COUNTRIES.map((c) => c.name), ...(items ?? []).filter((c) => c.id !== editing).map((c) => c.name)].map((n) => n.toLowerCase())),
    [items, editing],
  );

  function startNew() {
    setEditing('new');
    setForm(EMPTY);
    setError('');
    setNotice('');
  }
  function startEdit(c) {
    setEditing(c.id);
    setForm({ name: c.name || '', flag: c.flag || '' });
    setError('');
    setNotice('');
  }
  function cancel() {
    setEditing(null);
    setForm(EMPTY);
    setError('');
  }

  async function save(e) {
    e.preventDefault();
    setError('');
    setNotice('');
    const name = form.name.trim();
    if (!name) return setError('Country name is required.');
    if (takenNames.has(name.toLowerCase())) return setError(`"${name}" already exists.`);
    const flagError = validateOptionalUrl(form.flag.trim(), 'Flag');
    if (flagError) return setError(flagError);
    if (!form.flag.trim()) return setError('Upload a flag image (or paste its URL).');

    setSaving(true);
    try {
      if (editing === 'new') {
        const id = slugify(name);
        if (!id) throw new Error('Please use letters or numbers in the name.');
        await countriesAdmin.create({ name, flag: form.flag.trim() }, id);
        setNotice(`Added ${name}.`);
      } else {
        const result = await countriesAdmin.update(editing, { name, flag: form.flag.trim() });
        setNotice(
          result.updatedArtists
            ? `Saved. ${result.updatedArtists} artist${result.updatedArtists === 1 ? '' : 's'} updated too.`
            : result.changed?.length === 0
              ? 'No changes to save.'
              : 'Saved.',
        );
      }
      setEditing(null);
      setForm(EMPTY);
      load();
    } catch (err) {
      setError(err.message || 'Could not save this country.');
    } finally {
      setSaving(false);
    }
  }

  async function remove(c) {
    if (!window.confirm(`Delete "${c.name}"? Artists already using it keep their saved country and flag.`)) return;
    setError('');
    setBusyId(c.id);
    try {
      await countriesAdmin.remove(c.id);
      setItems((prev) => prev.filter((x) => x.id !== c.id));
    } catch (err) {
      setError(err.message || 'Could not delete this country.');
    } finally {
      setBusyId(null);
    }
  }

  const filtered = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return [...BUILTIN_COUNTRIES.map((c) => ({ ...c, builtin: true })), ...(items ?? [])]
      .filter((c) => {
        if (source === 'custom' && c.builtin) return false;
        if (source === 'builtin' && !c.builtin) return false;
        return !needle || String(c.name ?? '').toLowerCase().includes(needle);
      })
      .sort((a, b) => (dir === 'asc' ? 1 : -1) * String(a.name).localeCompare(String(b.name)));
  }, [items, q, source, dir]);
  useEffect(() => setPage(1), [q, source, dir, pageSize]);
  const pageCount = Math.max(1, Math.ceil(filtered.length / pageSize));
  const current = Math.min(page, pageCount);
  const pageRows = filtered.slice((current - 1) * pageSize, current * pageSize);
  const selection = useRowSelection({ rows: filtered, pageRows, getId: (c) => c.id, isSelectable: (c) => !c.builtin, resetKey: `${q}|${source}` });

  async function removeSelected() {
    const ids = selection.selected;
    if (!window.confirm(`Delete ${ids.length} ${ids.length === 1 ? 'country' : 'countries'}? Artists already using them keep their saved country and flag.`)) return;
    setError('');
    setBulkBusy(true);
    const results = await Promise.allSettled(ids.map((id) => countriesAdmin.remove(id)));
    const done = ids.filter((_, i) => results[i].status === 'fulfilled');
    setItems((prev) => prev.filter((x) => !done.includes(x.id)));
    if (done.length < ids.length) setError(`Could not delete ${ids.length - done.length} of ${ids.length}.`);
    selection.setSelected([]);
    setBulkBusy(false);
  }

  const columns = [
    {
      id: 'name',
      label: 'Country',
      sortable: true,
      cell: (c) => (
        <div className="flex items-center gap-3">
          <Flag src={c.flag} />
          <span className="font-medium text-foreground">{c.name}</span>
        </div>
      ),
    },
    {
      id: 'source',
      label: 'Source',
      cell: (c) =>
        c.builtin ? (
          <span className="rounded-[2px] bg-juow-accent/15 px-2 py-0.5 text-[11px] font-medium text-[#8a6d00] dark:text-juow-accent">Built-in</span>
        ) : (
          <span className="rounded-[2px] bg-muted px-2 py-0.5 text-[11px] font-medium text-muted-foreground">Custom</span>
        ),
    },
    {
      id: 'actions',
      label: '',
      align: 'right',
      cell: (c) =>
        c.builtin ? (
          <span className="inline-block p-1.5 text-muted-foreground/60" title="Built-in country" aria-label="Read-only">
            <Lock className="size-4" />
          </span>
        ) : (
          <div className="flex items-center justify-end">
            <button type="button" onClick={() => startEdit(c)} className="rounded-[3px] p-1.5 text-muted-foreground transition-colors hover:text-[#8a6d00] dark:hover:text-juow-accent" aria-label="Edit">
              <Pencil className="size-4" />
            </button>
            <button type="button" onClick={() => remove(c)} disabled={busyId === c.id} className="rounded-[3px] p-1.5 text-muted-foreground transition-colors hover:text-destructive disabled:opacity-40" aria-label="Delete">
              <Trash2 className="size-4" />
            </button>
          </div>
        ),
    },
  ];

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Countries</h1>
          <p className="mt-1 text-xs text-muted-foreground">
            Pick a country on an artist and its flag is filled in for you. Flag images are uploaded to Vercel Blob from here.
          </p>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={startNew}
            className="inline-flex items-center gap-1.5 rounded-[2px] border border-juow-accent px-4 py-2 text-sm font-medium text-[#8a6d00] transition-colors hover:bg-juow-accent hover:text-black dark:text-juow-accent"
          >
            <Plus className="size-4" /> New country
          </button>
        )}
      </div>

      {notice && (
        <p className="mb-4 flex items-center gap-2 rounded-[2px] border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-4 shrink-0" /> {notice}
        </p>
      )}

      {editing && (
        <form onSubmit={save} className="mb-6 max-w-2xl space-y-4 rounded-lg border border-border bg-muted/20 p-4">
          <p className="text-sm font-medium text-foreground">{editing === 'new' ? 'New country' : `Edit ${form.name || 'country'}`}</p>
          <Field label="Country name *">
            <Input value={form.name} onChange={(e) => setForm((f) => ({ ...f, name: e.target.value }))} placeholder="Japan" />
          </Field>
          <FileUploadField label="Flag image *" kind="image" value={form.flag} onChange={(v) => setForm((f) => ({ ...f, flag: v }))} folder="countries/flags" />
          {error && <p className="text-sm text-destructive">{error}</p>}
          <div className="flex gap-3">
            <Button type="submit" disabled={saving} className="gap-1.5 bg-juow-accent text-black hover:bg-juow-accent/85">
              {saving ? <Loader2 className="size-4 animate-spin" /> : <Save className="size-4" />}
              {editing === 'new' ? 'Add country' : 'Save changes'}
            </Button>
            <Button type="button" variant="ghost" onClick={cancel} className="gap-1.5">
              <X className="size-4" /> Cancel
            </Button>
          </div>
        </form>
      )}

      {!editing && error && <p className="mb-4 text-sm text-destructive">{error}</p>}

      <Toolbar query={q} onQuery={setQ} placeholder="Country name" canClear={q !== '' || source !== 'all'} onClear={() => { setQ(''); setSource('all'); }}>
        <FilterSelect label="Source" value={source} onChange={setSource} options={[['all', 'All'], ['custom', 'Custom'], ['builtin', 'Built-in']]} />
      </Toolbar>

      {items === null ? (
        <p className="text-sm text-muted-foreground">Loading…</p>
      ) : (
        <>
          <DataTable
            columns={columns}
            rows={pageRows}
            rowKey={(c) => c.id}
            sort={{ key: 'name', dir }}
            onSort={() => setDir((d) => (d === 'asc' ? 'desc' : 'asc'))}
            {...selection.tableProps}
            rowClassName={(c) => (c.builtin ? 'shadow-[inset_0_0_0_1px_var(--color-juow-accent)]' : '')}
            empty="No countries match these filters."
          />
          <Pagination page={current} pageCount={pageCount} onChange={setPage} pageSize={pageSize} total={filtered.length} onPageSize={setPageSize} />
        </>
      )}
      <BulkBar {...selection.barProps} busy={bulkBusy} onDelete={removeSelected} />
    </div>
  );
}
