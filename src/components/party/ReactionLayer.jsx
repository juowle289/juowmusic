import { memo, useEffect, useRef } from 'react';
import { useReducedMotion } from 'motion/react';
import { useStore } from 'zustand';

const DURATION_MS = 3200;

/** One emoji. Animated with the Web Animations API on transform + opacity only, so it runs on the
 * compositor: no layout work, and no JavaScript per frame while music and sync are running. */
const FloatingEmoji = memo(function FloatingEmoji({ event, onDone }) {
  const ref = useRef(null);

  useEffect(() => {
    const { key, rise } = event;
    const at = (y, scale, rotate) => `translate3d(0, ${y}px, 0) scale(${scale}) rotate(${rotate}deg)`;
    const animation = ref.current.animate(
      [
        { offset: 0, opacity: 0, transform: at(40, 0.6, -8) },
        { offset: 0.12, opacity: 1, transform: at(40 - (rise + 40) * 0.23, 1.15, 8) },
        { offset: 0.7, opacity: 1, transform: at(40 - (rise + 40) * 0.9, 1, -4) },
        { offset: 1, opacity: 0, transform: at(-rise, 0.9, 6) },
      ],
      { duration: DURATION_MS, easing: 'linear', fill: 'forwards' },
    );
    animation.onfinish = () => onDone(key);
    return () => {
      animation.onfinish = null;
      animation.cancel();
    };
  }, [event, onDone]);

  return (
    <span ref={ref} className="absolute bottom-0 text-4xl opacity-0 will-change-[transform,opacity] sm:text-5xl" style={{ left: `${event.x}%` }}>
      {event.emoji}
    </span>
  );
});

/** Emoji that float up from the bottom of the screen when anyone in the room reacts. Subscribes to
 * the reaction store itself, so the room around it does not re-render. Purely decorative
 * (aria-hidden) and ignored with reduced motion. */
function ReactionLayer({ store }) {
  const reduce = useReducedMotion();
  const events = useStore(store, (s) => s.events);
  const remove = useStore(store, (s) => s.remove);
  if (reduce) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-30 overflow-hidden [contain:strict]">
      {events.map((e) => (
        <FloatingEmoji key={e.key} event={e} onDone={remove} />
      ))}
    </div>
  );
}

export default memo(ReactionLayer);
