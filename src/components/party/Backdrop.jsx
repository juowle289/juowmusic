import { AnimatePresence, motion } from 'framer-motion';

/** Full-bleed background: the current song's cover, enlarged, heavily blurred and
 * darkened so it tints the room without competing with the content. Cross-fades
 * when the song changes. A little film grain stops big blurs from banding. */
export default function Backdrop({ cover, z = 'z-0' }) {
  return (
    <div aria-hidden className={`pointer-events-none fixed inset-0 ${z} overflow-hidden ${z === 'z-0' ? 'bg-[#0a0a0b]' : ''}`}>
      <AnimatePresence>
        {cover && (
          <motion.div
            key={cover}
            className="absolute inset-[-12%] bg-cover bg-center"
            style={{ backgroundImage: `url("${cover}")`, filter: 'blur(64px) saturate(1.35) brightness(0.55)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.4, ease: 'easeInOut' }}
          />
        )}
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-b from-black/45 via-black/55 to-black/85" />
      <div
        className="absolute inset-0 opacity-[0.07] mix-blend-overlay"
        style={{
          backgroundImage:
            "url(\"data:image/svg+xml;utf8,<svg xmlns='http://www.w3.org/2000/svg' width='160' height='160'><filter id='n'><feTurbulence type='fractalNoise' baseFrequency='.9' numOctaves='2' stitchTiles='stitch'/></filter><rect width='100%' height='100%' filter='url(%23n)'/></svg>\")",
        }}
      />
    </div>
  );
}
