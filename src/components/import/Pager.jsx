import { ChevronLeft, ChevronRight } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Page numbers with ellipses: 1 … 4 5 [6] 7 8 … 20 */
export function pageWindow(current, count) {
  if (count <= 7) return Array.from({ length: count }, (_, i) => i);
  const set = new Set([0, count - 1, current - 1, current, current + 1]);
  if (current < 3) [1, 2, 3].forEach((n) => set.add(n));
  if (current > count - 4) [count - 2, count - 3, count - 4].forEach((n) => set.add(n));
  const pages = [...set].filter((n) => n >= 0 && n < count).sort((a, b) => a - b);
  const out = [];
  pages.forEach((n, i) => {
    if (i > 0 && n - pages[i - 1] > 1) out.push('gap');
    out.push(n);
  });
  return out;
}

const btn = 'grid h-10 min-w-10 place-items-center rounded-[4px] border px-2 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-35 sm:h-8 sm:min-w-8';

/** Pagination for the themed (non-admin) pages. `page` is 0-based. */
export default function Pager({ page, pageSize, total, onPage, className }) {
  const count = Math.max(1, Math.ceil(total / pageSize));
  if (total <= pageSize) return null;
  const from = page * pageSize + 1;
  const to = Math.min(total, (page + 1) * pageSize);
  return (
    <nav aria-label="Pagination" className={cn('mt-4 flex flex-wrap items-center justify-between gap-3', className)}>
      <p className="text-xs text-juow-soft/50">
        Showing {from}–{to} of {total}
      </p>
      <div className="flex items-center gap-1">
        <button type="button" onClick={() => onPage(page - 1)} disabled={page === 0} aria-label="Previous page" className={cn(btn, 'border-page-fg/20 text-juow-soft hover:border-juow-accent hover:text-juow-accent')}>
          <ChevronLeft className="size-4" />
        </button>
        {pageWindow(page, count).map((n, i) =>
          n === 'gap' ? (
            <span key={`gap-${i}`} className="px-1 text-xs text-juow-soft/40">
              …
            </span>
          ) : (
            <button
              key={n}
              type="button"
              onClick={() => onPage(n)}
              aria-current={n === page ? 'page' : undefined}
              className={cn(btn, n === page ? 'border-juow-accent bg-juow-accent text-black' : 'border-page-fg/20 text-juow-soft hover:border-juow-accent hover:text-juow-accent')}
            >
              {n + 1}
            </button>
          ),
        )}
        <button type="button" onClick={() => onPage(page + 1)} disabled={page >= count - 1} aria-label="Next page" className={cn(btn, 'border-page-fg/20 text-juow-soft hover:border-juow-accent hover:text-juow-accent')}>
          <ChevronRight className="size-4" />
        </button>
      </div>
    </nav>
  );
}
