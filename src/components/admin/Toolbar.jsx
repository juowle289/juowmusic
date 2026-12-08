import { Search, X } from 'lucide-react';
import { Input } from '@/components/ui/input';

/** One filter dropdown with a visible label (Status, Source, Issues...). */
export function FilterSelect({ label, value, onChange, options }) {
  return (
    <label className="flex flex-col gap-1">
      <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">{label}</span>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-8 min-w-32 rounded-[3px] border border-input bg-transparent px-2 text-sm text-foreground outline-none focus-visible:border-ring"
      >
        {options.map(([id, text]) => (
          <option key={id} value={id}>
            {text}
          </option>
        ))}
      </select>
    </label>
  );
}

/** Single toolbar row for a table: search, every filter, a clear button, and
 * trailing actions (Import / Export...). */
export default function Toolbar({ query, onQuery, placeholder, children, onClear, canClear, actions }) {
  return (
    <div className="mb-4 flex flex-wrap items-end gap-3 rounded-lg border border-border bg-muted/20 p-3">
      <label className="flex min-w-56 flex-1 flex-col gap-1 sm:max-w-sm">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-muted-foreground">Search</span>
        <span className="relative">
          <Search className="pointer-events-none absolute left-2.5 top-1/2 size-4 -translate-y-1/2 text-muted-foreground" />
          <Input value={query} onChange={(e) => onQuery(e.target.value)} placeholder={placeholder} className="pl-8" />
        </span>
      </label>
      {children}
      {canClear && (
        <button type="button" onClick={onClear} className="inline-flex h-8 items-center gap-1 px-1 text-xs text-muted-foreground underline underline-offset-4 hover:text-foreground">
          <X className="size-3.5" /> Clear filters
        </button>
      )}
      {actions && <div className="ml-auto flex items-center gap-2">{actions}</div>}
    </div>
  );
}
