import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore } from 'react';
import { motion } from 'motion/react';
import { cn } from '@/lib/utils';

const MOBILE = '(max-width: 1023.98px)'; // below Tailwind's lg
const subscribe = (onChange) => {
  const media = window.matchMedia(MOBILE);
  media.addEventListener('change', onChange);
  return () => media.removeEventListener('change', onChange);
};
export const useIsSheetLayout = () => useSyncExternalStore(subscribe, () => window.matchMedia(MOBILE).matches);

const DRAG_START_PX = 6;
const EASING = 'transform 320ms cubic-bezier(0.32, 0.72, 0, 1)';

/** Window height, and how much of it the on-screen keyboard covers. */
function readViewport() {
  const vv = window.visualViewport;
  const height = window.innerHeight;
  const covered = vv ? height - vv.height - vv.offsetTop : 0;
  return { height, keyboard: covered > 80 ? Math.round(covered) : 0 };
}

/**
 * The room's side panel. Desktop: the normal right-hand column. Phone: a bottom sheet over the
 * stage with three stops (peek / half / full), dragged by its handle or tab bar and moved with
 * transform only. The same element in both layouts, so the tabs inside never remount.
 *
 * `keepClear`: selector of something the sheet must never cover (the YouTube player - its API
 * terms forbid overlays on it).
 */
export default function PanelSheet({ mobile, snap, onSnapChange, panelOpen, keepClear, contentKey, header, bodyClassName, children }) {
  const sheetRef = useRef(null);
  const dragAreaRef = useRef(null);
  const safeRef = useRef(null);
  const dragRef = useRef(null);
  const draggedRef = useRef(false);
  const placedRef = useRef(false);
  const [viewport, setViewport] = useState(readViewport);
  const [size, setSize] = useState(null); // { height, stops: { peek, half, full }, chrome, safe }

  useEffect(() => {
    if (!mobile) return undefined;
    const update = () => setViewport(readViewport());
    update();
    const vv = window.visualViewport;
    window.addEventListener('resize', update);
    vv?.addEventListener('resize', update);
    vv?.addEventListener('scroll', update);
    return () => {
      window.removeEventListener('resize', update);
      vv?.removeEventListener('resize', update);
      vv?.removeEventListener('scroll', update);
    };
  }, [mobile]);

  useLayoutEffect(() => {
    if (!mobile) {
      setSize(null);
      return;
    }
    const headerHeight = document.querySelector('[data-party-header]')?.offsetHeight ?? 56;
    const height = viewport.height - viewport.keyboard - headerHeight - 8;
    const safe = safeRef.current?.offsetHeight ?? 0;
    const chrome = dragAreaRef.current?.offsetHeight ?? 66;
    const peek = chrome + 8 + safe;
    let full = height;
    const clear = keepClear && document.querySelector(keepClear);
    if (clear) full = Math.min(full, Math.max(peek, viewport.height - viewport.keyboard - clear.getBoundingClientRect().bottom - 8));
    const half = Math.min(full, Math.max(peek, Math.round(viewport.height * 0.58)));
    setSize({ height, chrome, safe, stops: { peek, half, full } });
  }, [mobile, viewport, keepClear, contentKey, snap]);

  // With the keyboard up the sheet takes all the room above it.
  const visible = size ? size.stops[viewport.keyboard ? 'full' : snap] : 0;

  const place = (shown, animate = true) => {
    const el = sheetRef.current;
    if (!el || !size) return;
    el.style.transition = animate ? EASING : 'none';
    el.style.transform = `translate3d(0, ${size.height - shown}px, 0)`;
  };

  useLayoutEffect(() => {
    if (!mobile) {
      placedRef.current = false;
      if (sheetRef.current) sheetRef.current.style.cssText = '';
      return;
    }
    if (!size || dragRef.current?.moved) return;
    place(visible, placedRef.current); // the very first placement does not slide in
    placedRef.current = true;
  });

  const onPointerDown = (event) => {
    draggedRef.current = false;
    if (!mobile || !size || event.button !== 0) return;
    dragRef.current = { id: event.pointerId, startY: event.clientY, startShown: visible, shown: visible, lastY: event.clientY, lastAt: event.timeStamp, speed: 0, moved: false };
  };

  const onPointerMove = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    const dy = event.clientY - drag.startY;
    if (!drag.moved) {
      if (Math.abs(dy) < DRAG_START_PX) return;
      drag.moved = true;
      // Captured only now, so a plain tap still reaches the tab under the finger.
      event.currentTarget.setPointerCapture(event.pointerId);
    }
    const elapsed = event.timeStamp - drag.lastAt;
    if (elapsed > 0) drag.speed = (event.clientY - drag.lastY) / elapsed; // px/ms, + = downwards
    drag.lastY = event.clientY;
    drag.lastAt = event.timeStamp;
    drag.shown = Math.min(size.stops.full, Math.max(size.stops.peek, drag.startShown - dy));
    place(drag.shown, false);
  };

  const endDrag = (event) => {
    const drag = dragRef.current;
    if (!drag || drag.id !== event.pointerId) return;
    dragRef.current = null;
    if (!drag.moved) return;
    draggedRef.current = true;
    // A flick carries further than where the finger let go.
    const target = drag.shown - (event.type === 'pointerup' ? drag.speed * 180 : 0);
    const [next, shown] = Object.entries(size.stops).reduce((best, stop) => (Math.abs(stop[1] - target) < Math.abs(best[1] - target) ? stop : best));
    place(shown);
    onSnapChange(next);
  };

  const collapsed = mobile && snap === 'peek';
  // At least half height, so there is already content to see while dragging up from the peek.
  const bodyHeight = size ? Math.max(0, Math.max(visible, size.stops.half) - size.chrome - size.safe) : 0;

  return (
    <aside
      ref={sheetRef}
      aria-label="Room panel"
      aria-hidden={(!mobile && !panelOpen) || undefined}
      inert={(!mobile && !panelOpen) || undefined}
      className={cn(
        'flex min-h-0 flex-col overflow-hidden',
        mobile
          ? // Near-opaque instead of blurred: blurring a moving sheet stutters on phones.
            // The top fades in from the song backdrop: no edge, no corners, no shadow, and nothing drawn
            // outside the box, so the gap kept below a YouTube player stays untouched.
            'fixed inset-x-0 z-40 bg-[linear-gradient(to_bottom,rgba(20,20,22,0)_0px,rgba(20,20,22,0.55)_20px,rgba(20,20,22,0.85)_40px,rgba(20,20,22,0.96)_64px)] will-change-transform'
          : cn('border-white/15 bg-white/[0.07] backdrop-blur-2xl lg:border-l', !panelOpen && 'lg:border-l-0'),
      )}
      // Only layout here: transform is set directly on the element (see place), also while dragging.
      style={mobile ? { bottom: viewport.keyboard, height: size?.height ?? 0 } : undefined}
    >
      <span ref={safeRef} aria-hidden className="pointer-events-none invisible absolute h-[env(safe-area-inset-bottom)] w-0" />
      <div
        ref={dragAreaRef}
        className={cn('shrink-0', mobile && 'touch-none select-none')}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={endDrag}
        onPointerCancel={endDrag}
        onClickCapture={(e) => {
          if (!draggedRef.current) return;
          draggedRef.current = false;
          e.preventDefault();
          e.stopPropagation();
        }}
      >
        {mobile && (
          <button
            type="button"
            onClick={() => onSnapChange(collapsed ? 'half' : 'peek')}
            aria-label={collapsed ? 'Open panel' : 'Close panel'}
            aria-expanded={!collapsed}
            className="flex h-6 w-full items-center justify-center"
          >
            <svg width="28" height="14" viewBox="0 0 28 14" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" className="text-white/55" aria-hidden>
              <motion.path initial={false} animate={{ d: collapsed ? 'M4 10 L14 4 L24 10' : 'M4 4 L14 10 L24 4' }} transition={{ type: 'spring', stiffness: 300, damping: 26 }} />
            </svg>
          </button>
        )}
        {header}
      </div>
      <div
        className={cn('min-h-0', mobile ? 'w-full shrink-0' : 'w-[max(320px,min(var(--panel-w,26rem),50vw))] max-w-full flex-1', bodyClassName)}
        style={mobile ? { height: bodyHeight } : undefined}
        inert={collapsed || undefined}
        // Typing needs the room: open fully when a text field gets the focus.
        onFocusCapture={(e) => mobile && e.target.matches('input, textarea') && onSnapChange('full')}
      >
        {children}
      </div>
    </aside>
  );
}
