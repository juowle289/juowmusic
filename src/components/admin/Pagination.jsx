import { useState } from 'react';
import { ChevronLeft, ChevronRight, ChevronsLeft, ChevronsRight } from 'lucide-react';
import { cn } from '@/lib/utils';

const btn =
  'inline-flex size-8 items-center justify-center rounded-[3px] border border-border text-foreground transition-colors hover:border-juow-accent disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:border-border';

/** Compact page list with ellipses: 1 … 4 5 [6] 7 8 … 40 */
function pageWindow(page, count) {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i + 1);
  const set = new Set([1, count, page, page - 1, page + 1]);
  if (page <= 3) [2, 3, 4].forEach((n) => set.add(n));
  if (page >= count - 2) [count - 1, count - 2, count - 3].forEach((n) => set.add(n));
  const nums = [...set].filter((n) => n >= 1 && n <= count).sort((a, b) => a - b);
  const out = [];
  nums.forEach((n, i) => {
    if (i > 0 && n - nums[i - 1] > 1) out.push('gap');
    out.push(n);
  });
  return out;
}

/** Table footer: range label, rows-per-page, first/prev/numbers/next/last and
 * "go to page". Works over an in-memory list (the admin index is one cheap
 * document), so thousands of rows page instantly. */
export default function Pagination({ page, pageCount, onChange, pageSize, onPageSize, total, pageSizes = [10, 25, 50, 100] }) {
  const [jump, setJump] = useState('');
  const from = total === 0 ? 0 : (page - 1) * pageSize + 1;
  const to = Math.min(total, page * pageSize);

  return (
    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 text-xs text-muted-foreground">
      <div className="flex items-center gap-3">
        <span>
          {from}–{to} of {total}
        </span>
        <label className="inline-flex items-center gap-1.5">
          Rows
          <select
            value={pageSize}
            onChange={(e) => onPageSize(Number(e.target.value))}
            className="h-8 rounded-[3px] border border-input bg-transparent px-1.5 text-xs text-foreground outline-none"
          >
            {pageSizes.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
      </div>

      {pageCount > 1 && (
        <div className="flex flex-wrap items-center gap-1.5">
          <button type="button" className={btn} onClick={() => onChange(1)} disabled={page <= 1} aria-label="First page">
            <ChevronsLeft className="size-4" />
          </button>
          <button type="button" className={btn} onClick={() => onChange(page - 1)} disabled={page <= 1} aria-label="Previous page">
            <ChevronLeft className="size-4" />
          </button>
          {pageWindow(page, pageCount).map((n, i) =>
            n === 'gap' ? (
              <span key={`g${i}`} className="px-1">
                …
              </span>
            ) : (
              <button
                key={n}
                type="button"
                onClick={() => onChange(n)}
                aria-current={n === page ? 'page' : undefined}
                className={cn(btn, 'min-w-8 px-2 text-xs', n === page && 'border-juow-accent bg-juow-accent/15 font-semibold text-[#8a6d00] dark:text-juow-accent')}
              >
                {n}
              </button>
            ),
          )}
          <button type="button" className={btn} onClick={() => onChange(page + 1)} disabled={page >= pageCount} aria-label="Next page">
            <ChevronRight className="size-4" />
          </button>
          <button type="button" className={btn} onClick={() => onChange(pageCount)} disabled={page >= pageCount} aria-label="Last page">
            <ChevronsRight className="size-4" />
          </button>
          {pageCount > 7 && (
            <form
              className="ml-1 inline-flex items-center gap-1"
              onSubmit={(e) => {
                e.preventDefault();
                const n = Math.min(pageCount, Math.max(1, parseInt(jump, 10) || 1));
                onChange(n);
                setJump('');
              }}
            >
              <input
                value={jump}
                onChange={(e) => setJump(e.target.value.replace(/\D/g, ''))}
                placeholder="Go to"
                inputMode="numeric"
                className="h-8 w-16 rounded-[3px] border border-input bg-transparent px-2 text-xs text-foreground outline-none"
              />
            </form>
          )}
        </div>
      )}
    </div>
  );
}
