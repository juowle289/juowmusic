import { ArrowDown, ArrowUp, ChevronsUpDown } from 'lucide-react';
import AdminCheckbox from '@/components/admin/AdminCheckbox';
import { cn } from '@/lib/utils';

/**
 * Admin data table. Columns: `{ id, label, sortable?, align?, className?, cell(row) }`.
 * Click a sortable header to sort (parent owns `sort = { key, dir }`).
 * With `selectable`, the first column holds checkboxes; ticked rows get a
 * border + soft fill via `selectedIds`.
 */
export default function DataTable({
  columns,
  rows,
  rowKey,
  sort,
  onSort,
  selectable = false,
  isSelectable = () => true,
  selectedIds = [],
  onToggleRow,
  allSelected = false,
  someSelected = false,
  onToggleAll,
  rowClassName,
  empty,
}) {
  return (
    <div className="overflow-x-auto rounded-lg border border-border bg-background">
      <table className="w-full min-w-[720px] border-collapse text-sm">
        <thead>
          <tr className="border-b border-border bg-muted/40 text-left text-[11px] font-semibold uppercase tracking-wider text-muted-foreground">
            {selectable && (
              <th className="w-10 px-3 py-2.5">
                <AdminCheckbox checked={allSelected} indeterminate={someSelected} onChange={onToggleAll} label="Select all on this page" />
              </th>
            )}
            {columns.map((c) => {
              const active = sort?.key === c.id;
              const Icon = !active ? ChevronsUpDown : sort.dir === 'asc' ? ArrowUp : ArrowDown;
              return (
                <th key={c.id} className={cn('px-3 py-2.5', c.align === 'right' && 'text-right', c.className)} aria-sort={active ? (sort.dir === 'asc' ? 'ascending' : 'descending') : undefined}>
                  {c.sortable ? (
                    <button
                      type="button"
                      onClick={() => onSort(c.id)}
                      className={cn('inline-flex items-center gap-1 uppercase tracking-wider hover:text-foreground', active && 'text-foreground')}
                    >
                      {c.label}
                      <Icon className={cn('size-3', !active && 'opacity-40')} />
                    </button>
                  ) : (
                    c.label
                  )}
                </th>
              );
            })}
          </tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr>
              <td colSpan={columns.length + (selectable ? 1 : 0)} className="px-4 py-10 text-center text-sm text-muted-foreground">
                {empty ?? 'Nothing to show.'}
              </td>
            </tr>
          )}
          {rows.map((row) => {
            const id = rowKey(row);
            const canSelect = selectable && isSelectable(row);
            const picked = canSelect && selectedIds.includes(id);
            return (
              <tr
                key={id}
                className={cn(
                  'border-b border-border/70 transition-colors last:border-b-0 hover:bg-muted/30',
                  picked && 'bg-juow-accent/10 shadow-[inset_0_0_0_1px_var(--color-juow-accent)] hover:bg-juow-accent/15',
                  rowClassName?.(row),
                )}
              >
                {selectable && (
                  <td className="w-10 px-3 py-2.5">
                    {canSelect && <AdminCheckbox checked={picked} onChange={() => onToggleRow(id)} label="Select row" />}
                  </td>
                )}
                {columns.map((c) => (
                  <td key={c.id} className={cn('px-3 py-2.5 align-middle', c.align === 'right' && 'text-right', c.className)}>
                    {c.cell(row)}
                  </td>
                ))}
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
