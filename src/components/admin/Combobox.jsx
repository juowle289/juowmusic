import { useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

/**
 * Type-to-search dropdown that still accepts free text.
 *
 * `options`: [{ value, label?, keywords?: string[], leading?: ReactNode }].
 * Typing filters the list (matching label, value or keywords, ignoring
 * case); clicking - or Enter on - an option picks it. Whatever is typed is
 * reported through `onChange(text)`, so a value that isn't in the list is
 * allowed (set `allowCustom={false}` to only accept listed values on blur).
 * `onPick(option)` fires only when an actual option is chosen, so callers can
 * react to it (e.g. a country also filling in its flag).
 */
export default function Combobox({ value, onChange, onPick, options, placeholder, className, allowCustom = true, leading }) {
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const rootRef = useRef(null);
  const text = value ?? '';

  const filtered = useMemo(() => {
    const q = text.trim().toLowerCase();
    if (!q) return options;
    return options.filter((o) =>
      [o.label ?? o.value, o.value, ...(o.keywords ?? [])].some((k) => String(k).toLowerCase().includes(q)),
    );
  }, [options, text]);

  useEffect(() => {
    if (!open) return undefined;
    const onDown = (e) => {
      if (!rootRef.current?.contains(e.target)) setOpen(false);
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [open]);

  function pick(option) {
    onChange(option.value);
    onPick?.(option);
    setOpen(false);
  }

  function handleKeyDown(e) {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setOpen(true);
      setActive((i) => Math.min(i + 1, filtered.length - 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(i - 1, 0));
    } else if (e.key === 'Enter' && open && filtered[active]) {
      e.preventDefault();
      pick(filtered[active]);
    } else if (e.key === 'Escape') {
      setOpen(false);
    }
  }

  return (
    <div ref={rootRef} className={cn('relative', className)}>
      {leading && <span className="pointer-events-none absolute left-2 top-1/2 -translate-y-1/2">{leading}</span>}
      <Input
        value={text}
        onChange={(e) => {
          onChange(e.target.value);
          setOpen(true);
          setActive(0);
        }}
        onFocus={() => setOpen(true)}
        onKeyDown={handleKeyDown}
        placeholder={placeholder}
        autoComplete="off"
        role="combobox"
        aria-expanded={open}
        className={cn('pr-8', leading && 'pl-9')}
      />
      <button
        type="button"
        tabIndex={-1}
        aria-label="Show options"
        onClick={() => setOpen((o) => !o)}
        className="absolute right-1 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground hover:text-foreground"
      >
        <ChevronDown className={cn('size-4 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <ul className="absolute z-50 mt-1 max-h-56 w-full overflow-auto rounded-[2px] border border-border bg-popover py-1 text-sm shadow-lg">
          {filtered.length === 0 ? (
            <li className="px-3 py-2 text-xs text-muted-foreground">
              {allowCustom && text.trim() ? `Use “${text.trim()}” as typed` : 'No matches'}
            </li>
          ) : (
            filtered.map((o, i) => (
              <li key={o.value}>
                <button
                  type="button"
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => pick(o)}
                  onMouseEnter={() => setActive(i)}
                  className={cn(
                    'flex w-full items-center gap-2 px-3 py-1.5 text-left text-foreground',
                    i === active ? 'bg-muted' : 'hover:bg-muted/60',
                    o.value === text && 'font-medium',
                  )}
                >
                  {o.leading}
                  <span className="truncate">{o.label ?? o.value}</span>
                </button>
              </li>
            ))
          )}
        </ul>
      )}
    </div>
  );
}
