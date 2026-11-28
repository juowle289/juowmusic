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

  return (
    <div className="max-w-2xl">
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
        <form onSubmit={save} className="mb-6 space-y-4 rounded-lg border border-border bg-muted/20 p-4">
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

      <ul className="divide-y divide-border rounded-lg border border-border bg-muted/20">
        {BUILTIN_COUNTRIES.map((c) => (
          <li key={c.id} className="flex items-center gap-3 px-4 py-3 ring-1 ring-inset ring-juow-accent">
            <Flag src={c.flag} />
            <span className="flex-1 text-sm font-medium text-foreground">{c.name}</span>
            <span className="rounded-[2px] bg-juow-accent/15 px-2 py-0.5 text-[11px] font-medium text-[#8a6d00] dark:text-juow-accent">Built-in</span>
            <span className="p-2 text-muted-foreground/60" title="Built-in country" aria-label="Read-only">
              <Lock className="size-4" />
            </span>
          </li>
        ))}
        {items === null ? (
          <li className="px-4 py-3 text-sm text-muted-foreground">Loading…</li>
        ) : (
          items.map((c) => (
            <li key={c.id} className="flex items-center gap-3 px-4 py-3">
              <Flag src={c.flag} />
              <span className="flex-1 text-sm font-medium text-foreground">{c.name}</span>
              <button
                type="button"
                onClick={() => startEdit(c)}
                className="rounded-[2px] p-2 text-muted-foreground transition-colors hover:text-[#8a6d00] dark:hover:text-juow-accent"
                aria-label="Edit"
              >
                <Pencil className="size-4" />
              </button>
              <button
                type="button"
                onClick={() => remove(c)}
                disabled={busyId === c.id}
                className="rounded-[2px] p-2 text-muted-foreground transition-colors hover:text-destructive disabled:opacity-40"
                aria-label="Delete"
              >
                <Trash2 className="size-4" />
              </button>
            </li>
          ))
        )}
      </ul>
    </div>
  );
}
