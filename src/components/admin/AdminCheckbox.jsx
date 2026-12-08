import { useEffect, useRef } from 'react';
import { Check, Minus } from 'lucide-react';
import { cn } from '@/lib/utils';

/** Small square checkbox (slightly rounded) that fills with the brand colour
 * when ticked; `indeterminate` shows a dash (used by "select all" when only
 * some rows are ticked). */
export default function AdminCheckbox({ checked, indeterminate = false, onChange, label, className }) {
  const ref = useRef(null);
  useEffect(() => {
    if (ref.current) ref.current.indeterminate = indeterminate && !checked;
  }, [indeterminate, checked]);

  return (
    <span className={cn('relative inline-flex size-[18px] shrink-0', className)}>
      <input
        ref={ref}
        type="checkbox"
        checked={checked}
        onChange={onChange}
        aria-label={label}
        className="peer absolute inset-0 size-[18px] cursor-pointer appearance-none rounded-[3px] border-[1.5px] border-muted-foreground/45 bg-background transition-colors hover:border-juow-accent checked:border-juow-accent checked:bg-juow-accent indeterminate:border-juow-accent indeterminate:bg-juow-accent focus-visible:ring-2 focus-visible:ring-juow-accent/50"
      />
      <Check className="pointer-events-none absolute inset-0 m-auto size-3 text-black opacity-0 peer-checked:opacity-100" strokeWidth={3.2} />
      <Minus className="pointer-events-none absolute inset-0 m-auto size-3 text-black opacity-0 peer-indeterminate:opacity-100" strokeWidth={3.2} />
    </span>
  );
}
