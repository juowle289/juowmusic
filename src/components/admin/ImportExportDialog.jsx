import { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowLeftRight, CheckCircle2, Download, FileSpreadsheet, FileUp, Loader2, Upload, X } from 'lucide-react';
import { ARTISTS_BY_SLUG } from '@/data/artists';
import { commitImport, readAdminIndex } from '@/lib/adminData';
import { MAX_IMPORT_ROWS, csvTemplate, docsToCsv, downloadFile, exportDocs, planImport, readRows } from '@/lib/adminImport';
import useCountries from '@/hooks/useCountries';
import DataTable from '@/components/admin/DataTable';
import Pagination from '@/components/admin/Pagination';
import { Button } from '@/components/ui/button';
import Select from '@/components/admin/Select';
import AdminCheckbox from '@/components/admin/AdminCheckbox';
import { cn } from '@/lib/utils';

const BADGE = {
  create: 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400',
  update: 'bg-sky-500/10 text-sky-600 dark:text-sky-400',
  skip: 'bg-muted text-muted-foreground',
  error: 'bg-destructive/10 text-destructive',
};
const LABEL = { create: 'New', update: 'Update', skip: 'Skip', error: 'Error' };

/** Import / Export for one list (songs or artists), opened from that list's
 * toolbar. `onImported` lets the list reload after a successful import. */
export default function ImportExportDialog({ kind, onClose, onImported }) {
  const noun = kind === 'songs' ? 'songs' : 'artists';
  const countries = useCountries();
  const fileRef = useRef(null);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !progress && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [onClose]);

  const [index, setIndex] = useState(null);
  const [exporting, setExporting] = useState('');
  const [rows, setRows] = useState(null);
  const [fileName, setFileName] = useState('');
  const [parseError, setParseError] = useState('');
  const [onConflict, setOnConflict] = useState('update');
  const [forceDraft, setForceDraft] = useState(false);
  const [progress, setProgress] = useState(null);
  const [result, setResult] = useState(null);
  const [error, setError] = useState('');
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(25);

  useEffect(() => {
    readAdminIndex().then(setIndex).catch(() => setIndex({ songs: [], artists: [] }));
  }, [result]);

  // Switching between Songs / Artists discards a half-finished import.
  useEffect(() => {
    setRows(null);
    setFileName('');
    setParseError('');
    setResult(null);
    setError('');
    if (fileRef.current) fileRef.current.value = '';
  }, [kind]);

  const plan = useMemo(() => {
    if (!rows || !index) return null;
    const existing = new Set((kind === 'songs' ? index.songs : index.artists).map((x) => x.id));
    const artistList = [
      ...Object.values(ARTISTS_BY_SLUG).map((a) => ({ slug: a.slug, name: a.displayName })),
      ...index.artists.map((a) => ({ slug: a.id, name: a.displayName })),
    ];
    return planImport(kind, rows, { existing, artists: artistList, countries, onConflict, forceDraft });
  }, [rows, index, kind, countries, onConflict, forceDraft]);

  useEffect(() => setPage(1), [plan, pageSize]);

  const counts = useMemo(() => {
    const c = { create: 0, update: 0, skip: 0, error: 0 };
    (plan ?? []).forEach((p) => {
      c[p.action] += 1;
    });
    return c;
  }, [plan]);

  async function doExport(format) {
    setExporting(format);
    setError('');
    try {
      const docs = await exportDocs(kind);
      const stamp = new Date().toISOString().slice(0, 10);
      if (format === 'json') downloadFile(`juowmusic-${kind}-${stamp}.json`, JSON.stringify(docs, null, 2), 'application/json');
      else downloadFile(`juowmusic-${kind}-${stamp}.csv`, docsToCsv(kind, docs), 'text/csv;charset=utf-8');
    } catch (err) {
      setError(err.message || 'Could not export.');
    } finally {
      setExporting('');
    }
  }

  async function onFile(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    setParseError('');
    setResult(null);
    setRows(null);
    setFileName(file.name);
    try {
      const parsed = readRows(kind, file.name, await file.text());
      if (parsed.length === 0) throw new Error('The file has no rows.');
      if (parsed.length > MAX_IMPORT_ROWS) throw new Error(`Too many rows (${parsed.length}). Split the file into chunks of at most ${MAX_IMPORT_ROWS}.`);
      setRows(parsed);
    } catch (err) {
      setParseError(err.message || 'Could not read this file.');
    }
  }

  async function runImport() {
    setError('');
    setProgress({ done: 0, total: counts.create + counts.update });
    try {
      const outcome = await commitImport(kind, plan, (done, total) => setProgress({ done, total }));
      setResult(outcome);
      onImported?.();
      setRows(null);
      setFileName('');
      if (fileRef.current) fileRef.current.value = '';
    } catch (err) {
      setError(err.message || 'Import failed - nothing after the failed batch was written.');
    } finally {
      setProgress(null);
    }
  }

  const pageRows = (plan ?? []).slice((page - 1) * pageSize, page * pageSize);
  const columns = [
    { id: 'line', label: 'Row', cell: (p) => <span className="tabular-nums text-muted-foreground">{p.line}</span> },
    { id: 'slug', label: 'Slug', cell: (p) => <span className="font-mono text-xs text-foreground">{p.slug || '—'}</span> },
    { id: 'title', label: kind === 'songs' ? 'Title' : 'Name', cell: (p) => <span className="text-foreground">{p.title || '—'}</span> },
    { id: 'action', label: 'Result', cell: (p) => <span className={cn('rounded-[2px] px-2 py-0.5 text-[11px] font-medium', BADGE[p.action])}>{LABEL[p.action]}</span> },
    {
      id: 'notes',
      label: 'Notes',
      cell: (p) => (
        <div className="space-y-0.5 text-xs">
          {p.errors.map((m) => (
            <p key={m} className="text-destructive">{m}</p>
          ))}
          {p.warnings.map((m) => (
            <p key={m} className="text-amber-600 dark:text-amber-400">{m}</p>
          ))}
        </div>
      ),
    },
  ];

  const importable = counts.create + counts.update;

  return createPortal(
    <div
      className="fixed inset-0 z-[300] overflow-y-auto bg-black/60 p-4 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && !progress && onClose()}
    >
      <div role="dialog" aria-modal="true" aria-label={`Import / Export ${noun}`} className="mx-auto my-6 w-full max-w-4xl rounded-[4px] border border-border bg-background p-5 text-foreground shadow-2xl">
        <div className="mb-5 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5">
            <ArrowLeftRight className="size-5 text-[#8a6d00] dark:text-juow-accent" />
            <h2 className="font-[family-name:var(--font-anton)] text-xl font-bold capitalize text-foreground">Import / Export {noun}</h2>
          </div>
          <button type="button" onClick={onClose} disabled={Boolean(progress)} aria-label="Close" className="rounded-[2px] p-1 text-muted-foreground hover:text-foreground disabled:opacity-40">
            <X className="size-5" />
          </button>
        </div>

      {error && <p className="mb-4 text-sm text-destructive">{error}</p>}
      {result && (
        <p className="mb-4 flex flex-wrap items-center gap-2 rounded-[3px] border border-emerald-500/30 bg-emerald-500/10 px-3 py-2 text-sm text-emerald-600 dark:text-emerald-400">
          <CheckCircle2 className="size-4 shrink-0" /> Imported: {result.created} new, {result.updated} updated.{' '}
          <button type="button" onClick={onClose} className="underline underline-offset-4">Back to {noun}</button>
        </p>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_2fr]">
        {/* Export */}
        <section className="rounded-lg border border-border bg-muted/20 p-4">
          <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-foreground"><Download className="size-4" /> Export</h2>
          <p className="mb-3 text-xs text-muted-foreground">Everything you manage ({noun}), drafts included. JSON keeps every field; CSV is spreadsheet-friendly.</p>
          <div className="flex flex-col gap-2">
            <Button type="button" variant="outline" disabled={Boolean(exporting)} onClick={() => doExport('json')} className="justify-start gap-2">
              {exporting === 'json' ? <Loader2 className="size-4 animate-spin" /> : <Download className="size-4" />} Export JSON
            </Button>
            <Button type="button" variant="outline" disabled={Boolean(exporting)} onClick={() => doExport('csv')} className="justify-start gap-2">
              {exporting === 'csv' ? <Loader2 className="size-4 animate-spin" /> : <FileSpreadsheet className="size-4" />} Export CSV
            </Button>
            <Button type="button" variant="ghost" onClick={() => downloadFile(`${kind}-template.csv`, csvTemplate(kind), 'text/csv;charset=utf-8')} className="justify-start gap-2 text-muted-foreground">
              <FileUp className="size-4" /> Download an empty CSV template
            </Button>
          </div>
        </section>

        {/* Import */}
        <section className="rounded-lg border border-border bg-muted/20 p-4">
          <h2 className="mb-1 flex items-center gap-2 text-sm font-semibold text-foreground"><Upload className="size-4" /> Import</h2>
          <p className="mb-3 text-xs text-muted-foreground">
            Upload a <code>.csv</code> (see the template) or a <code>.json</code> (an export or backup file). You&apos;ll see a preview of every row before anything is written - up to {MAX_IMPORT_ROWS} rows at a time.
          </p>

          <label className="flex cursor-pointer flex-col items-center justify-center gap-1 rounded-[3px] border border-dashed border-border px-4 py-6 text-center text-sm text-muted-foreground transition-colors hover:border-juow-accent hover:text-foreground">
            <Upload className="size-5" />
            {fileName ? <span className="font-medium text-foreground">{fileName}</span> : <span>Choose a CSV or JSON file</span>}
            <input ref={fileRef} type="file" accept=".csv,.json,text/csv,application/json" onChange={onFile} className="sr-only" />
          </label>
          {parseError && <p className="mt-2 text-sm text-destructive">{parseError}</p>}

          {plan && (
            <>
              <div className="mt-4 flex flex-wrap items-center gap-x-5 gap-y-2 text-xs">
                <label className="inline-flex items-center gap-2 text-foreground">
                  If the slug already exists
                  <Select
                    value={onConflict}
                    onChange={setOnConflict}
                    className="w-60"
                    options={[['update', "Update it (merge the file's fields)"], ['skip', 'Skip it']]}
                  />
                </label>
                <label className="inline-flex cursor-pointer items-center gap-2 text-foreground">
                  <AdminCheckbox checked={forceDraft} onChange={(e) => setForceDraft(e.target.checked)} label="Import everything as draft" />
                  Import everything as drafts
                </label>
              </div>

              <div className="mt-4 flex flex-wrap gap-2 text-xs">
                {['create', 'update', 'skip', 'error'].map((k) => (
                  <span key={k} className={cn('rounded-[3px] px-2.5 py-1 font-medium', BADGE[k])}>
                    {counts[k]} {LABEL[k].toLowerCase()}
                  </span>
                ))}
              </div>
              {counts.error > 0 && <p className="mt-2 text-xs text-muted-foreground">Rows with errors are skipped; fix them in the file and import again if you need them.</p>}

              <div className="mt-4">
                <DataTable columns={columns} rows={pageRows} rowKey={(p) => `${p.line}:${p.slug}`} />
                <Pagination page={page} pageCount={Math.max(1, Math.ceil(plan.length / pageSize))} onChange={setPage} pageSize={pageSize} total={plan.length} onPageSize={setPageSize} />
              </div>

              <div className="mt-4 flex items-center gap-3">
                <Button type="button" onClick={runImport} disabled={importable === 0 || Boolean(progress)} className="gap-1.5 bg-juow-accent text-black hover:bg-juow-accent/85">
                  {progress ? <Loader2 className="size-4 animate-spin" /> : <Upload className="size-4" />}
                  {progress ? `Importing ${progress.done}/${progress.total}…` : `Import ${importable} ${noun}`}
                </Button>
                {importable === 0 && <span className="text-xs text-muted-foreground">Nothing importable in this file.</span>}
              </div>
            </>
          )}
        </section>
      </div>
      </div>
    </div>,
    document.body,
  );
}
