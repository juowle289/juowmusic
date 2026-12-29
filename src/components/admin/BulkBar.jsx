import { Eye, EyeOff, Loader2, Trash2, X } from 'lucide-react';

/** Floating action bar, fixed at the bottom-centre of the screen while rows
 * are ticked: "2 selected · Publish · Move to draft · Delete · Clear".
 * Publish / draft / delete show only when their handler is given; other pages
 * add their own buttons through `actions` ({ label, icon, onClick, destructive }). */
export default function BulkBar({ selectedCount, matchingCount, onSelectAllMatching, onClear, onPublish, onDraft, onDelete, actions = [], busy }) {
  if (selectedCount === 0) return null;
  const btn = 'inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-medium transition-colors disabled:opacity-40';
  const all = [
    ...(onPublish ? [{ label: 'Publish', icon: Eye, onClick: onPublish }] : []),
    ...(onDraft ? [{ label: 'Move to draft', icon: EyeOff, onClick: onDraft }] : []),
    ...actions,
    ...(onDelete ? [{ label: 'Delete', icon: Trash2, onClick: onDelete, destructive: true }] : []),
  ];
  return (
    <div
      role="toolbar"
      aria-label="Bulk actions"
      className="fixed bottom-6 left-1/2 z-50 flex w-max max-w-[calc(100vw-1.5rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-1.5 rounded-2xl border border-border bg-background/95 px-3 py-2 shadow-2xl shadow-black/30 backdrop-blur"
    >
      <span className="px-2 text-sm font-semibold text-foreground">{selectedCount} selected</span>
      {matchingCount > selectedCount && (
        <button type="button" onClick={onSelectAllMatching} className="px-1 text-xs text-[#8a6d00] underline underline-offset-4 dark:text-juow-accent">
          Select all {matchingCount}
        </button>
      )}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      {all.map(({ label, icon: Icon, onClick, destructive }) => (
        <button key={label} type="button" onClick={onClick} disabled={busy} className={`${btn} ${destructive ? 'text-destructive hover:bg-destructive/10' : 'text-foreground hover:bg-muted'}`}>
          {Icon && <Icon className="size-3.5" />} {label}
        </button>
      ))}
      <span className="mx-1 h-5 w-px bg-border" aria-hidden />
      <button type="button" onClick={onClear} className={`${btn} text-muted-foreground hover:bg-muted hover:text-foreground`}>
        <X className="size-3.5" /> Clear
      </button>
      {busy && <Loader2 className="ml-1 size-4 animate-spin text-muted-foreground" />}
    </div>
  );
}
