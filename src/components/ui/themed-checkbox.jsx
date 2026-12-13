import { Check } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * JuowMusic's own checkbox: a small square (slightly rounded) that fills with the accent colour
 * when ticked - used instead of the browser's default control. A real button with
 * role="checkbox", so it is keyboard- and screen-reader-friendly.
 *
 *   <ThemedCheckbox checked={x} onChange={(next) => ...} label="Select song" />
 */
export default function ThemedCheckbox({ checked, onChange, disabled = false, label, className }) {
  return (
    <button
      type="button"
      role="checkbox"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        'grid size-[18px] shrink-0 place-items-center rounded-[3px] border-[1.5px] outline-none transition-colors focus-visible:ring-2 focus-visible:ring-juow-accent/50',
        checked ? 'border-juow-accent bg-juow-accent text-black' : 'border-page-fg/40 bg-transparent hover:border-juow-accent',
        disabled && 'cursor-not-allowed opacity-40 hover:border-page-fg/40',
        className,
      )}
    >
      {checked && <Check className="size-3" strokeWidth={3.4} />}
    </button>
  );
}
