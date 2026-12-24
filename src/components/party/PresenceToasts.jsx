import { memo, useEffect, useRef, useState } from 'react';

const SHOW_MS = 3000;
const MAX_TOASTS = 3;

/** "… đã vào phòng / đã rời phòng", worked out from the members list. The first list that comes
 * from the server is only the starting point, not news. Fixed overlay: never shifts the layout. */
function PresenceToasts({ members, ready }) {
  const prevMembersRef = useRef(null); // Map uid -> name
  const timersRef = useRef(new Set());
  const nextIdRef = useRef(0);
  const [toasts, setToasts] = useState([]);

  useEffect(() => {
    if (!ready) {
      prevMembersRef.current = null;
      return;
    }
    const current = new Map(members.filter((m) => !m.isSelf).map((m) => [m.id, m.name]));
    const previous = prevMembersRef.current;
    prevMembersRef.current = current;
    if (!previous) return;

    const texts = [];
    current.forEach((name, uid) => !previous.has(uid) && texts.push(`${name} đã vào phòng`));
    previous.forEach((name, uid) => !current.has(uid) && texts.push(`${name} đã rời phòng`));
    if (texts.length === 0) return;

    const added = texts.map((text) => ({ id: ++nextIdRef.current, text }));
    setToasts((list) => [...list, ...added].slice(-MAX_TOASTS));
    const timer = setTimeout(() => {
      timersRef.current.delete(timer);
      setToasts((list) => list.filter((t) => !added.some((a) => a.id === t.id)));
    }, SHOW_MS);
    timersRef.current.add(timer);
  }, [members, ready]);

  useEffect(() => {
    const timers = timersRef.current;
    return () => timers.forEach(clearTimeout);
  }, []);

  return (
    <div role="status" aria-live="polite" className="pointer-events-none fixed inset-x-0 top-20 z-[160] flex flex-col items-center gap-2 px-4">
      {toasts.map((t) => (
        <p key={t.id} className="max-w-full truncate rounded-full border border-white/25 bg-black/70 px-4 py-2 text-xs text-white shadow-lg animate-in fade-in">
          {t.text}
        </p>
      ))}
    </div>
  );
}

export default memo(PresenceToasts);
