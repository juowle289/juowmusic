import { Eye, EyeOff, Loader2, Trash2 } from 'lucide-react';

/** Select-all + bulk actions strip above an admin list. Only shows actions
 * once something is selected. */
export default function BulkBar({ selectableCount, selectedCount, allSelected, onToggleAll, onClear, onPublish, onDraft, onDelete, busy }) {
  if (selectableCount === 0) return null;
  return (
    <div className="mb-2 flex flex-wrap items-center gap-3 rounded-[2px] border border-border bg-muted/30 px-3 py-2 text-xs">
      <label className="inline-flex cursor-pointer items-center gap-2 text-muted-foreground">
        <input type="checkbox" checked={allSelected} onChange={onToggleAll} className="size-3.5 accent-[#feec93]" />
        {selectedCount > 0 ? `${selectedCount} selected` : 'Select this page'}
      </label>
      {selectedCount > 0 && (
        <>
          <button type="button" onClick={onPublish} disabled={busy} className="inline-flex items-center gap-1 font-medium text-foreground hover:text-[#8a6d00] disabled:opacity-40 dark:hover:text-juow-accent">
            <Eye className="size-3.5" /> Publish
          </button>
          <button type="button" onClick={onDraft} disabled={busy} className="inline-flex items-center gap-1 font-medium text-foreground hover:text-[#8a6d00] disabled:opacity-40 dark:hover:text-juow-accent">
            <EyeOff className="size-3.5" /> Move to draft
          </button>
          <button type="button" onClick={onDelete} disabled={busy} className="inline-flex items-center gap-1 font-medium text-destructive hover:underline disabled:opacity-40">
            <Trash2 className="size-3.5" /> Delete
          </button>
          <button type="button" onClick={onClear} className="text-muted-foreground underline underline-offset-4">
            Clear
          </button>
          {busy && <Loader2 className="size-3.5 animate-spin text-muted-foreground" />}
        </>
      )}
    </div>
  );
}
