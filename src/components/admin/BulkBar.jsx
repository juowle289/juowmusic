import { Eye, EyeOff, Loader2, Trash2, X } from 'lucide-react';

/** Floating action bar, fixed at the bottom-centre of the screen while rows
 * are ticked: "2 selected · Publish · Move to draft · Delete · Clear". */
export default function BulkBar({ selectedCount, matchingCount, onSelectAllMatching, onClear, onPublish, onDraft, onDelete, busy }) {
  if (selectedCount === 0) return null;
  const btn = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-40';
  return (
    <div
      role="toolbar"
      aria-label="Bulk actions"
      className="fixed bottom-6 left-1/2 z-50 flex max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-border bg-background/95 px-3 py-2 shadow-2xl shadow-black/30 backdrop-blur"
    >
      <span className="px-2 text-sm font-semibold text-foreground">{selectedCount} selected</span>
      {matchingCount > selectedCount && (
        <button type="button" onClick={onSelectAllMatching} className="px-1 text-xs text-[#8a6d00] underline underline-offset-4 dark:text-juow-accent">
          Select all {matchingCount}
        </button>
      )}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <button type="button" onClick={onPublish} disabled={busy} className={`${btn} text-foreground hover:bg-muted`}>
        <Eye className="size-3.5" /> Publish
      </button>
      <button type="button" onClick={onDraft} disabled={busy} className={`${btn} text-foreground hover:bg-muted`}>
        <EyeOff className="size-3.5" /> Move to draft
      </button>
      <button type="button" onClick={onDelete} disabled={busy} className={`${btn} text-destructive hover:bg-destructive/10`}>
        <Trash2 className="size-3.5" /> Delete
      </button>
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <button type="button" onClick={onClear} className={`${btn} text-muted-foreground hover:bg-muted hover:text-foreground`}>
        <X className="size-3.5" /> Clear
      </button>
      {busy && <Loader2 className="ml-1 size-4 animate-spin text-muted-foreground" />}
    </div>
  );
}
