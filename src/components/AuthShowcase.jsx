import { useEffect, useMemo, useState } from "react";
import { AnimatePresence, motion, useReducedMotion } from "framer-motion";
import { playableTracks } from "@/data/playableTracks";
import { ARTISTS_BY_SLUG } from "@/data/artists";
import { handleImageError } from "@/lib/imageFallback";

const LOGO = "https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com/images/logo-juowmusic.png";

const SLIDES = [
  { title: "Lyrics, with the story behind them", text: "Follow every line in time with the song - and learn what it means." },
  { title: "Meet the artists", text: "Bios, charts and the numbers behind the people you love." },
  { title: "Listen together, in real time", text: "Open a room, share the link, and hear the same beat at the same moment." },
];

// Resting angle / offset of each cover in the fan.
const FAN = [
  { rotate: -18, x: -150, y: 26 },
  { rotate: -9, x: -75, y: 8 },
  { rotate: 0, x: 0, y: 0 },
  { rotate: 9, x: 75, y: 8 },
  { rotate: 18, x: 150, y: 26 },
];

const BARS = Array.from({ length: 28 }, (_, i) => ({
  delay: (i * 0.11) % 1.3,
  duration: 0.9 + ((i * 37) % 7) / 10,
  peak: 0.35 + ((i * 53) % 10) / 14,
}));

/** Animated brand panel shown beside the login / sign-up form (large screens). */
export default function AuthShowcase() {
  const reduce = useReducedMotion();
  const [slide, setSlide] = useState(0);

  useEffect(() => {
    if (reduce) return undefined;
    const id = setInterval(() => setSlide((s) => (s + 1) % SLIDES.length), 4200);
    return () => clearInterval(id);
  }, [reduce]);

  const covers = useMemo(() => playableTracks.filter((t) => t.coverSrc).slice(0, FAN.length), []);
  const names = useMemo(() => Object.values(ARTISTS_BY_SLUG).map((a) => a.displayName), []);

  return (
    <aside className="relative hidden min-h-screen flex-col justify-between overflow-hidden bg-[#08080a] px-12 py-10 text-white lg:flex">
      {/* Drifting colour blobs */}
      {[
        { c: "#feec93", s: "top-[-10%] left-[-10%] size-[26rem]", a: { x: [0, 60, 0], y: [0, 40, 0] }, d: 18 },
        { c: "#7c5cff", s: "bottom-[-15%] right-[-10%] size-[30rem]", a: { x: [0, -50, 0], y: [0, -60, 0] }, d: 22 },
        { c: "#ff5c7a", s: "top-[35%] right-[10%] size-[16rem]", a: { x: [0, -30, 0], y: [0, 50, 0] }, d: 16 },
      ].map((b, i) => (
        <motion.div
          key={i}
          aria-hidden
          className={`absolute rounded-full opacity-25 blur-3xl ${b.s}`}
          style={{ background: b.c }}
          animate={reduce ? undefined : b.a}
          transition={{ duration: b.d, repeat: Infinity, ease: "easeInOut" }}
        />
      ))}
      <div
        aria-hidden
        className="absolute inset-0 opacity-[0.12]"
        style={{ backgroundImage: "radial-gradient(rgba(255,255,255,0.6) 1px, transparent 1px)", backgroundSize: "24px 24px" }}
      />

      {/* Brand */}
      <div className="relative z-10 flex items-center gap-3">
        <img src={LOGO} alt="" className="size-9 rounded-lg bg-black p-1.5 ring-1 ring-white/10" onError={handleImageError} />
        <span className="font-[family-name:var(--font-anton)] text-xl tracking-wide">JUOWLE</span>
      </div>

      {/* Stage: spinning vinyl, fan of covers, equalizer */}
      <div className="relative z-10 flex flex-1 flex-col items-center justify-center">
        <div className="relative h-72 w-full max-w-lg">
          <motion.div
            aria-hidden
            className="absolute left-1/2 top-1/2 size-72 -translate-x-1/2 -translate-y-1/2 rounded-full"
            style={{
              background:
                "radial-gradient(circle, #1a1a1d 0 14%, #feec93 14% 24%, #0b0b0c 24% 26%, transparent 26%), repeating-radial-gradient(circle, #111 0 2px, #1b1b1e 2px 4px)",
              boxShadow: "0 0 80px rgba(254,236,147,0.12)",
            }}
            animate={reduce ? undefined : { rotate: 360 }}
            transition={{ duration: 14, repeat: Infinity, ease: "linear" }}
          />
          {covers.map((t, i) => {
            const f = FAN[i];
            return (
              <motion.img
                key={t.slug}
                src={t.coverSrc}
                alt=""
                onError={handleImageError}
                className="absolute left-1/2 top-1/2 size-36 -translate-x-1/2 -translate-y-1/2 rounded-lg object-cover shadow-2xl ring-1 ring-white/15"
                style={{ zIndex: 10 - Math.abs(i - 2) }}
                initial={reduce ? false : { opacity: 0, x: 0, y: 40, rotate: 0, scale: 0.8 }}
                animate={{ opacity: 1, x: f.x, y: reduce ? f.y : [f.y, f.y - 10, f.y], rotate: f.rotate, scale: 1 }}
                transition={{
                  opacity: { duration: 0.6, delay: 0.15 * i },
                  x: { type: "spring", stiffness: 70, damping: 14, delay: 0.15 * i },
                  rotate: { type: "spring", stiffness: 70, damping: 14, delay: 0.15 * i },
                  scale: { duration: 0.5, delay: 0.15 * i },
                  y: reduce ? { duration: 0 } : { duration: 4 + i * 0.5, repeat: Infinity, ease: "easeInOut", delay: 0.8 + i * 0.2 },
                }}
              />
            );
          })}
        </div>

        <div aria-hidden className="mt-6 flex h-12 items-end gap-1">
          {BARS.map((b, i) => (
            <motion.span
              key={i}
              className="w-1.5 origin-bottom rounded-full bg-juow-accent/80"
              style={{ height: "100%" }}
              initial={{ scaleY: 0.12 }}
              animate={reduce ? { scaleY: 0.3 } : { scaleY: [0.12, b.peak, 0.18, b.peak * 0.7, 0.12] }}
              transition={{ duration: b.duration, delay: b.delay, repeat: Infinity, ease: "easeInOut" }}
            />
          ))}
        </div>

        {/* Rotating message */}
        <div className="mt-8 min-h-[7rem] max-w-md text-center">
          <AnimatePresence mode="wait">
            <motion.div
              key={slide}
              initial={reduce ? false : { opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              exit={reduce ? undefined : { opacity: 0, y: -14 }}
              transition={{ duration: 0.45 }}
            >
              <h2 className="text-2xl font-semibold leading-snug">{SLIDES[slide].title}</h2>
              <p className="mt-2 text-sm text-white/60">{SLIDES[slide].text}</p>
            </motion.div>
          </AnimatePresence>
          <div className="mt-4 flex justify-center gap-2">
            {SLIDES.map((_, i) => (
              <button
                key={i}
                type="button"
                aria-label={`Show message ${i + 1}`}
                onClick={() => setSlide(i)}
                className={`h-1.5 rounded-full transition-all ${i === slide ? "w-6 bg-juow-accent" : "w-1.5 bg-white/25"}`}
              />
            ))}
          </div>
        </div>
      </div>

      {/* Artist ticker */}
      <div className="relative z-10 -mx-12 overflow-hidden border-t border-white/10 py-3" aria-hidden>
        <motion.div
          className="flex w-max gap-10 whitespace-nowrap text-xs uppercase tracking-[0.25em] text-white/35"
          animate={reduce ? undefined : { x: ["0%", "-50%"] }}
          transition={{ duration: 36, repeat: Infinity, ease: "linear" }}
        >
          {[...names, ...names, ...names, ...names].map((n, i) => (
            <span key={i}>{n}</span>
          ))}
        </motion.div>
      </div>
    </aside>
  );
}
