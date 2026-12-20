import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Check, ChevronDown } from 'lucide-react';
import { cn } from '@/lib/utils';

/**
 * Themed dropdown that replaces the browser's native <select> across /admin
 * (the native list can't be styled, so it always looked like a default
 * Windows control). Same idea as Combobox but without typing.
 *
 * options: [[value, label], ...]  (or [{ value, label }])
 * The list is portalled to <body> and positioned from the button, so it is
 * never clipped by a table / card with overflow hidden, and it flips upward
 * when there is no room below (e.g. the pagination footer).
 */
export default function Select({ value, onChange, options, placeholder = 'Select…', className, buttonClassName, disabled, 'aria-label': ariaLabel }) {
  const items = options.map((o) => (Array.isArray(o) ? { value: o[0], label: o[1] } : o));
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState(null);
  const btnRef = useRef(null);
  const listRef = useRef(null);
  const id = useId();
  const current = items.find((o) => String(o.value) === String(value));

  useLayoutEffect(() => {
    if (!open || !btnRef.current) return;
    const r = btnRef.current.getBoundingClientRect();
    const maxH = 260;
    const below = window.innerHeight - r.bottom;
    const up = below < Math.min(maxH, items.length * 34 + 8) && r.top > below;
    const width = Math.max(r.width, 140);
    // Never hang off the right edge of a phone screen.
    const left = Math.max(8, Math.min(r.left, window.innerWidth - width - 8));
    setPos({ left, width, top: up ? undefined : r.bottom + 4, bottom: up ? window.innerHeight - r.top + 4 : undefined, maxH: Math.min(maxH, (up ? r.top : below) - 12) });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (!open) return undefined;
    const close = (e) => {
      if (btnRef.current?.contains(e.target) || listRef.current?.contains(e.target)) return;
      setOpen(false);
    };
    const startY = window.scrollY;
    const startW = window.innerWidth;
    const onScroll = (e) => {
      if (listRef.current?.contains(e.target)) return;
      // iOS fires tiny scroll / resize events while its toolbar moves or the control is focused:
      // only a real scroll (or a real width change, e.g. rotating the phone) closes the list.
      if (e.type === 'resize' ? window.innerWidth === startW : Math.abs(window.scrollY - startY) < 12 && e.target === document) return;
      setOpen(false);
    };
    document.addEventListener('mousedown', close);
    document.addEventListener('touchstart', close, { passive: true });
    window.addEventListener('scroll', onScroll, true);
    window.addEventListener('resize', onScroll);
    return () => {
      document.removeEventListener('mousedown', close);
      document.removeEventListener('touchstart', close);
      window.removeEventListener('scroll', onScroll, true);
      window.removeEventListener('resize', onScroll);
    };
  }, [open]);

  useEffect(() => {
    if (open) setActive(Math.max(0, items.findIndex((o) => String(o.value) === String(value))));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open]);

  useEffect(() => {
    if (open && active >= 0) listRef.current?.querySelector(`[data-i="${active}"]`)?.scrollIntoView({ block: 'nearest' });
  }, [active, open]);

  const choose = (item) => {
    onChange(item.value);
    setOpen(false);
    btnRef.current?.focus();
  };

  const onKeyDown = (e) => {
    if (disabled) return;
    if (!open) {
      if (['ArrowDown', 'ArrowUp', 'Enter', ' '].includes(e.key)) {
        e.preventDefault();
        setOpen(true);
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      setOpen(false);
    } else if (e.key === 'ArrowDown') {
      e.preventDefault();
      setActive((i) => Math.min(items.length - 1, i + 1));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setActive((i) => Math.max(0, i - 1));
    } else if (e.key === 'Home') {
      e.preventDefault();
      setActive(0);
    } else if (e.key === 'End') {
      e.preventDefault();
      setActive(items.length - 1);
    } else if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      if (items[active]) choose(items[active]);
    } else if (e.key === 'Tab') {
      setOpen(false);
    }
  };

  return (
    <div className={cn('relative', className)}>
      <button
        ref={btnRef}
        type="button"
        disabled={disabled}
        role="combobox"
        aria-expanded={open}
        aria-haspopup="listbox"
        aria-controls={`${id}-list`}
        aria-label={ariaLabel}
        onClick={() => setOpen((v) => !v)}
        onKeyDown={onKeyDown}
        className={cn(
          'flex h-10 w-full min-w-0 items-center justify-between gap-2 rounded-[2px] border bg-transparent px-2.5 text-left text-sm text-foreground outline-none transition-colors sm:h-8',
          'hover:border-juow-accent focus-visible:border-juow-accent focus-visible:ring-2 focus-visible:ring-juow-accent/30 disabled:cursor-not-allowed disabled:opacity-50',
          open ? 'border-juow-accent' : 'border-input',
          buttonClassName,
        )}
      >
        <span className={cn('truncate', !current && 'text-muted-foreground')}>{current ? current.label : placeholder}</span>
        <ChevronDown className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-180')} />
      </button>

      {open &&
        pos &&
        createPortal(
          <ul
            ref={listRef}
            id={`${id}-list`}
            role="listbox"
            style={{ left: pos.left, width: pos.width, top: pos.top, bottom: pos.bottom, maxHeight: pos.maxH }}
            className="fixed z-[500] overflow-auto rounded-[2px] border border-border bg-popover py-1 text-sm text-popover-foreground shadow-xl"
          >
            {items.map((o, i) => {
              const selected = String(o.value) === String(value);
              return (
                <li
                  key={String(o.value)}
                  data-i={i}
                  role="option"
                  aria-selected={selected}
                  onMouseEnter={() => setActive(i)}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => choose(o)}
                  className={cn(
                    'flex cursor-pointer items-center justify-between gap-3 px-2.5 py-2.5 sm:py-1.5',
                    i === active && 'bg-juow-accent/20',
                    selected && 'font-semibold text-[#8a6d00] dark:text-juow-accent',
                  )}
                >
                  <span className="truncate">{o.label}</span>
                  {selected && <Check className="size-3.5 shrink-0" />}
                </li>
              );
            })}
          </ul>,
          document.body,
        )}
    </div>
  );
}
