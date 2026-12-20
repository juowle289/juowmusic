import { useEffect, useMemo } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight, X } from 'lucide-react';
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog';
import { playableTracks } from '@/data/playableTracks';
import { handleImageError } from '@/lib/imageFallback';

const EASE = [0.22, 1, 0.36, 1];

const pad = (n) => String(n + 1).padStart(2, '0');

/**
 * Opens from a card in the home page's artist carousel. Left: who the artist is and what
 * of theirs is on Juowle. Right: the portrait with previous / next and the link to their page.
 * Left / right arrow keys step through the artists too.
 *
 * @param {object[]} artists - the list shown in the carousel (same objects, same order)
 * @param {number} index - which artist is showing
 * @param {boolean} open
 * @param {() => void} onClose
 * @param {(dir: 1 | -1) => void} onStep - move to the next / previous artist
 */
export default function ArtistModal({ artists, index, open, onClose, onStep }) {
  const artist = artists[index];

  const tracks = useMemo(
    () => (artist ? playableTracks.filter((t) => t.artistName === artist.name).slice(0, 5) : []),
    [artist],
  );

  useEffect(() => {
    if (!open) return undefined;
    const onKey = (e) => {
      if (e.key === 'ArrowRight') onStep(1);
      else if (e.key === 'ArrowLeft') onStep(-1);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onStep]);

  if (!artist) return null;

  return (
    <Dialog open={open} onOpenChange={(next) => !next && onClose()}>
      <DialogContent
        showCloseButton={false}
        overlayClassName="z-[200] bg-black/70 supports-backdrop-filter:backdrop-blur-sm"
        className="z-[201] max-h-[92dvh] gap-0 overflow-y-auto rounded-[6px] border border-white/10 bg-[#0b0b0c] p-0 text-white shadow-2xl ring-0 [--color-juow-accent:#feec93] [--color-juow-soft:#f5f5fc] [--page-fg:#fff] sm:max-w-4xl"
      >
        <div className="grid md:grid-cols-2">
          {/* Left: information */}
          <div className="order-2 flex flex-col justify-center p-7 sm:p-10 md:order-1 md:p-12">
            <p className="text-sm font-semibold uppercase tracking-[0.3em] text-juow-accent md:text-base">Artist</p>

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={artist.name}
                initial={{ opacity: 0, y: 16 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0, y: -10 }}
                transition={{ duration: 0.35, ease: EASE }}
              >
                <DialogTitle className="mt-4 font-[family-name:var(--font-anton)] text-[clamp(2.5rem,6vw,4.25rem)] font-normal uppercase leading-[0.98] tracking-tight text-white">
                  {artist.name}
                </DialogTitle>

                <div className="mt-5 flex flex-wrap items-center gap-3 text-base text-white/70">
                  {artist.flag && (
                    <img
                      src={artist.flag}
                      alt=""
                      className="h-4 w-6 object-cover"
                      onError={(e) => {
                        e.currentTarget.style.display = 'none';
                      }}
                    />
                  )}
                  <span>{artist.genre}</span>
                </div>

                <hr className="my-8 border-white/10" />

                <h3 className="text-xs font-semibold uppercase tracking-[0.22em] text-white/50">On Juowle</h3>
                {tracks.length > 0 ? (
                  <ul className="mt-4 divide-y divide-white/10 border-y border-white/10">
                    {tracks.map((t) => (
                      <li key={t.slug}>
                        <Link
                          to={`/lyrics/${t.slug}`}
                          onClick={onClose}
                          className="group flex items-center gap-4 py-3 transition-colors hover:text-juow-accent"
                        >
                          <img src={t.coverSrc} alt="" onError={handleImageError} className="size-11 shrink-0 rounded-[2px] object-cover" />
                          <span className="min-w-0 flex-1 truncate text-base">{t.songTitle}</span>
                          <ArrowUpRight className="size-4 shrink-0 opacity-40 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:opacity-100" />
                        </Link>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="mt-3 text-base leading-relaxed text-white/55">No songs from this artist on Juowle yet.</p>
                )}
              </motion.div>
            </AnimatePresence>
          </div>

          {/* Right: portrait + navigation */}
          <div className="relative order-1 aspect-[5/4] bg-black md:order-2 md:aspect-auto md:min-h-[34rem]">
            <AnimatePresence initial={false}>
              <motion.img
                key={artist.img}
                src={artist.img}
                alt={artist.name}
                initial={{ opacity: 0, scale: 1.04 }}
                animate={{ opacity: 1, scale: 1 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.6, ease: 'easeInOut' }}
                onError={handleImageError}
                className="absolute inset-0 size-full object-cover"
              />
            </AnimatePresence>

            <button
              type="button"
              onClick={onClose}
              aria-label="Close"
              className="absolute right-3 top-3 z-10 grid size-10 place-items-center rounded-full bg-black/60 text-white backdrop-blur-sm transition-colors hover:bg-black/80"
            >
              <X className="size-5" />
            </button>

            <div className="absolute inset-x-0 bottom-0 z-10 flex items-center justify-between gap-3 bg-gradient-to-t from-black/85 via-black/40 to-transparent p-4 pt-20 sm:p-5 sm:pt-24">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onStep(-1)}
                  aria-label="Previous artist"
                  className="grid size-11 place-items-center rounded-full border border-white/30 bg-black/40 transition-colors hover:border-juow-accent hover:text-juow-accent"
                >
                  <ArrowLeft className="size-5" />
                </button>
                <span className="min-w-[4.25rem] text-center text-sm font-semibold tabular-nums tracking-[0.18em] text-white/80">
                  {pad(index)} / {pad(artists.length - 1)}
                </span>
                <button
                  type="button"
                  onClick={() => onStep(1)}
                  aria-label="Next artist"
                  className="grid size-11 place-items-center rounded-full border border-white/30 bg-black/40 transition-colors hover:border-juow-accent hover:text-juow-accent"
                >
                  <ArrowRight className="size-5" />
                </button>
              </div>

              {artist.to ? (
                <Link
                  to={artist.to}
                  onClick={onClose}
                  className="inline-flex h-11 items-center gap-2 bg-juow-accent px-5 text-xs font-bold uppercase tracking-[0.16em] text-black transition-colors hover:bg-white"
                >
                  <span className="hidden sm:inline">View&nbsp;</span>profile <ArrowRight className="size-4" />
                </Link>
              ) : (
                <span className="text-xs font-semibold uppercase tracking-[0.16em] text-white/55">Profile coming soon</span>
              )}
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
