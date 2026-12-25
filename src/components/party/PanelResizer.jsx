import { useEffect, useRef } from 'react';

const MIN = 320;
const DEFAULT = 416; // 26rem
const KEY = 'juowmusic-party-panel-width';
const clamp = (w) => Math.round(Math.min(Math.max(w, MIN), Math.max(MIN, window.innerWidth * 0.5)));

export function readPanelWidth() {
  try {
    const saved = Number(localStorage.getItem(KEY));
    return saved >= MIN ? saved : DEFAULT;
  } catch {
    return DEFAULT;
  }
}

/** Drag handle between the stage and the side panel (desktop). While dragging it writes `--panel-w`
 * straight on the grid, so the page does not re-render on every pointer move. */
export default function PanelResizer({ gridRef, width, onCommit }) {
  const dragRef = useRef(null);

  const apply = (w) => gridRef.current?.style.setProperty('--panel-w', `${w}px`);
  const save = (w) => {
    apply(w);
    onCommit(w);
    try {
      localStorage.setItem(KEY, String(w));
    } catch {
      // not remembered - fine
    }
  };
  const release = () => {
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    if (gridRef.current) gridRef.current.style.transition = '';
  };
  useEffect(() => () => dragRef.current && release(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const end = () => {
    const drag = dragRef.current;
    if (!drag) return;
    dragRef.current = null;
    release();
    if (drag.moved) save(drag.width);
  };

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label="Resize panel"
      aria-valuemin={MIN}
      aria-valuenow={width}
      tabIndex={0}
      title="Drag to resize, double-click to reset"
      onPointerDown={(e) => {
        if (e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        dragRef.current = { width: clamp(width), moved: false };
        document.body.style.userSelect = 'none';
        document.body.style.cursor = 'col-resize';
        gridRef.current.style.transition = 'none';
      }}
      onPointerMove={(e) => {
        const drag = dragRef.current;
        if (!drag) return;
        drag.width = clamp(gridRef.current.getBoundingClientRect().right - e.clientX);
        drag.moved = true;
        apply(drag.width);
      }}
      onPointerUp={end}
      onPointerCancel={end}
      onLostPointerCapture={end}
      onDoubleClick={() => save(DEFAULT)}
      onKeyDown={(e) => {
        const step = { ArrowLeft: 16, ArrowRight: -16 }[e.key];
        if (!step) return;
        e.preventDefault();
        e.stopPropagation();
        save(clamp(clamp(width) + step));
      }}
      className="group absolute inset-y-0 z-30 hidden w-3 cursor-col-resize touch-none outline-none lg:block"
      style={{ right: 'calc(max(320px, min(var(--panel-w), 50vw)) - 6px)' }}
    >
      <span className="absolute inset-y-0 left-1/2 w-px -translate-x-1/2 bg-white/0 transition-colors group-hover:bg-white/60 group-focus-visible:bg-juow-accent group-active:bg-juow-accent" />
    </div>
  );
}
