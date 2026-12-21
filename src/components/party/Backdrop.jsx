import { AnimatePresence, motion } from 'motion/react';

/** Full-bleed background: the current song's cover, enlarged, blurred and lightly
 * darkened so it tints the room without competing with the content, under the same soft
 * white glows as the site's glass theme. Cross-fades when the song changes. A little film
 * grain stops big blurs from banding. */
export default function Backdrop({ cover, z = 'z-0' }) {
  return (
    <div aria-hidden className={`pointer-events-none fixed inset-0 ${z} overflow-hidden ${z === 'z-0' ? 'bg-[#34323a]' : ''}`}>
      <AnimatePresence>
        {cover && (
          <motion.div
            key={cover}
            className="absolute inset-[-12%] bg-cover bg-center"
            style={{ backgroundImage: `url("${cover}")`, filter: 'blur(72px) saturate(1.4) brightness(0.72)' }}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 1.4, ease: 'easeInOut' }}
          />
        )}
      </AnimatePresence>
      <div className="absolute inset-0 bg-gradient-to-b from-black/25 via-black/35 to-black/70" />
      <div
        className="absolute inset-0"
        style={{
          background:
            'radial-gradient(60% 50% at 12% 6%, rgba(255,255,255,0.16), transparent 70%), radial-gradient(50% 45% at 90% 96%, rgba(255,255,255,0.1), transparent 70%)',
        }}
      />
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
