import { memo, useEffect, useRef, useState } from 'react';

const SHOW_MS = 3000;
const MAX_TOASTS = 3;

/** Short pop-ups for the join / leave notices (the same lines stay in the Chat tab).
 * Fixed overlay: never shifts the layout. */
function PresenceToasts({ notices }) {
  const lastIdRef = useRef(notices.at(-1)?.id ?? 0);
  const timersRef = useRef(new Set());
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    const added = notices.filter((n) => n.id > lastIdRef.current);
    if (added.length === 0) return;
    lastIdRef.current = added[added.length - 1].id;
    setToasts((list) => [...list, ...added].slice(-MAX_TOASTS));
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      setToasts((list) => list.filter((t) => !added.some((a) => a.id === t.id)));
    }, SHOW_MS);
    timersRef.current.add(timer);
  }, [notices]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-16 z-[160] flex flex-col items-center gap-2 px-4 sm:top-20">
      {toasts.map((t) => (
        <p key={t.id} className="max-w-full truncate rounded-full border border-white/25 bg-black/70 px-4 py-2 text-xs text-white shadow-lg animate-in fade-in">
          {t.text}
        </p>
      ))}
    </div>
  );
}

export default memo(PresenceToasts);
