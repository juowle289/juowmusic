import { useMemo } from 'react';
import { Link } from 'react-router-dom';
import { motion } from 'framer-motion';
import { BarChart3, Disc3, Eye, Globe2, Mic2 } from 'lucide-react';
import { songs as staticSongs } from '@/data/songs';
import { ARTISTS_BY_SLUG } from '@/data/artists';
import { SONG_COUNTRY_ID } from '@/data/songCountries';
import { usePublicSongsStore } from '@/lib/publicSongsCache';
import { usePublicArtistsStore } from '@/lib/publicArtistsCache';
import { handleImageError } from '@/lib/imageFallback';
import { cn } from '@/lib/utils';

const MULT = { '': 1, K: 1e3, M: 1e6, B: 1e9 };
const compact = new Intl.NumberFormat('en', { notation: 'compact', maximumFractionDigits: 1 });

/** "270M" / "611.1K" / "1,234" -> 270000000 / 611100 / 1234 (0 if unreadable). */
function parseViews(text) {
  const m = /([\d.,]+)\s*([KMB]?)/i.exec(String(text ?? ''));
  if (!m) return 0;
  const n = parseFloat(m[1].replace(/,/g, ''));
  return Number.isNaN(n) ? 0 : n * MULT[m[2].toUpperCase()];
}

function Tile({ icon: Icon, label, value, hint, delay }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, margin: '-40px' }}
      transition={{ duration: 0.45, delay }}
      className="rounded-md border border-page-fg/10 bg-page-fg/[0.04] p-4"
    >
      <div className="flex items-center justify-between text-juow-soft/60">
        <span className="text-[0.7rem] font-semibold uppercase tracking-wider">{label}</span>
        <Icon className="size-4" />
      </div>
      <p className="mt-3 font-[family-name:var(--font-anton)] text-3xl tabular-nums text-juow-soft md:text-4xl">{value}</p>
      <p className="mt-1 text-xs text-juow-soft/55">{hint}</p>
    </motion.div>
  );
}

/**
 * Home "at a glance" block, in the spirit of an analytics dashboard: four KPI
 * tiles and a ranked Top Charts table with inline bars. Everything is derived
 * from data the site already has (the built-in songs' view counts plus the
 * live view counter of admin-created songs) - nothing is invented.
 */
export default function HomeInsights({ className }) {
  const adminSongs = usePublicSongsStore((s) => s.songs);
  const adminArtists = usePublicArtistsStore((s) => s.artists);

  const { rows, totalViews, songCount } = useMemo(() => {
    const builtIn = staticSongs.map((s) => ({
      key: `b:${s.title}:${s.artist}`,
      title: s.title,
      artist: s.artist,
      cover: s.imgSrc,
      views: parseViews(s.views),
      to: s.link && s.link.startsWith('/lyrics/') ? s.link : null,
    }));
    const added = adminSongs.map((s) => ({
      key: `a:${s.slug}`,
      title: s.songTitle,
      artist: s.artistName,
      cover: s.coverSrc,
      views: s.rawViews ?? 0,
      to: s.link,
    }));
    const all = [...builtIn, ...added];
    const ranked = [...all].sort((a, b) => b.views - a.views).slice(0, 10);
    return { rows: ranked, totalViews: all.reduce((sum, r) => sum + r.views, 0), songCount: all.length };
  }, [adminSongs]);

  const artistCount = Object.keys(ARTISTS_BY_SLUG).length + adminArtists.filter((a) => !ARTISTS_BY_SLUG[a.slug]).length;
  const countryCount = new Set(Object.values(SONG_COUNTRY_ID)).size;
  const max = rows[0]?.views || 1;

  return (
    <section className={cn('mt-24 md:mt-32', className)} aria-labelledby="insights-heading">
      <h2 id="insights-heading" className="section-heading text-4xl md:text-[3.6em]">
        AT A GLANCE
      </h2>

      <div className="mt-10 grid grid-cols-2 gap-3 md:grid-cols-4 md:gap-4">
        <Tile icon={Disc3} label="Songs" value={songCount} hint="with lyrics & context" delay={0} />
        <Tile icon={Mic2} label="Artists" value={artistCount} hint="profiles and stats" delay={0.07} />
        <Tile icon={Globe2} label="Countries" value={countryCount} hint="on the Explore globe" delay={0.14} />
        <Tile icon={Eye} label="Views tracked" value={compact.format(totalViews)} hint="across the catalogue" delay={0.21} />
      </div>

      <div className="mt-8 overflow-hidden rounded-md border border-page-fg/10">
        <div className="flex items-center gap-2 border-b border-page-fg/10 bg-page-fg/[0.04] px-4 py-3 text-juow-soft">
          <BarChart3 className="size-4 text-juow-accent" />
          <h3 className="text-sm font-semibold uppercase tracking-wider">Top charts</h3>
          <span className="ml-auto text-xs text-juow-soft/55">ranked by views</span>
        </div>
        <ol>
          {rows.map((r, i) => {
            const pct = Math.max(4, Math.round((r.views / max) * 100));
            const body = (
              <>
                <span className="w-6 shrink-0 text-center font-[family-name:var(--font-anton)] text-lg text-juow-soft/50 tabular-nums">{i + 1}</span>
                <img src={r.cover} alt="" loading="lazy" className="size-10 shrink-0 rounded object-cover" onError={handleImageError} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-juow-soft">{r.title}</p>
                  <p className="truncate text-xs text-juow-soft/55">{r.artist}</p>
                </div>
                <div className="hidden w-40 sm:block" aria-hidden>
                  <div className="h-1.5 overflow-hidden rounded-full bg-page-fg/10">
                    <motion.div
                      className="h-full rounded-full bg-juow-accent"
                      initial={{ width: 0 }}
                      whileInView={{ width: `${pct}%` }}
                      viewport={{ once: true }}
                      transition={{ duration: 0.8, delay: 0.05 * i }}
                    />
                  </div>
                </div>
                <span className="w-16 shrink-0 text-right text-sm tabular-nums text-juow-soft">{compact.format(r.views)}</span>
              </>
            );
            return (
              <li key={r.key} className="border-b border-page-fg/10 last:border-b-0">
                {r.to ? (
                  <Link to={r.to} className="flex items-center gap-3 px-4 py-2.5 transition-colors hover:bg-page-fg/[0.05]">
                    {body}
                  </Link>
                ) : (
                  <div className="flex items-center gap-3 px-4 py-2.5">{body}</div>
                )}
              </li>
            );
          })}
        </ol>
      </div>
    </section>
  );
}
