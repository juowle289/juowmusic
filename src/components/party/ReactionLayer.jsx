import { AnimatePresence, motion, useReducedMotion } from 'framer-motion';

/** Emoji that float up from the bottom of the screen when anyone in the room
 * reacts. Purely decorative (aria-hidden) and ignored with reduced motion. */
export default function ReactionLayer({ events }) {
  const reduce = useReducedMotion();
  if (reduce) return null;
  return (
    <div aria-hidden className="pointer-events-none fixed inset-0 z-30 overflow-hidden">
      <AnimatePresence>
        {events.map((e) => (
          <motion.span
            key={e.key}
            className="absolute bottom-0 text-4xl drop-shadow-[0_4px_12px_rgba(0,0,0,0.5)] sm:text-5xl"
            style={{ left: `${e.x}%` }}
            initial={{ y: 40, opacity: 0, scale: 0.6, rotate: -8 }}
            animate={{ y: -e.rise, opacity: [0, 1, 1, 0], scale: [0.6, 1.15, 1, 0.9], rotate: [-8, 8, -4, 6] }}
            transition={{ duration: 3.2, ease: 'easeOut', times: [0, 0.12, 0.7, 1] }}
          >
            {e.emoji}
          </motion.span>
        ))}
      </AnimatePresence>
    </div>
  );
}
