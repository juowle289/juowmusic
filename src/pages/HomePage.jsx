import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useInView } from 'motion/react';
import { ArrowLeft, ArrowRight, ArrowUpRight, Globe2, Play, Quote, Users, X } from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import Loader from '@/components/Loader';
import SweepButton from '@/components/SweepButton';
import PlaylistCarousel from '@/components/PlaylistCarousel';
import ArtistModal from '@/components/ArtistModal';
import ContactForm from '@/components/ContactForm';
import { cn } from '@/lib/utils';
import { getLastPlayedSlug, usePlayerStore } from '@/stores/usePlayerStore';
import useDocumentTitle from '@/hooks/useDocumentTitle';
import { tracksBySlug } from '@/data/playableTracks';
import { handleImageError } from '@/lib/imageFallback';
import { RECOMMENDED_ARTISTS } from '@/data/recommendedArtists';

// Hero banners: the song/artist shown in the hero, switched by the pager. The artwork
// (blurred backdrop + sharp cover) comes from the song's own cover, so the hero costs
// one small image instead of a looping video. `artistTo` is the artist page (null = no
// page yet).
const HERO_BANNERS = [
  {
    id: 'nerves',
    title: 'Nerves',
    artist: 'DPR IAN',
    artistTo: null,
    listenTo: '/lyrics/nerves',
    blurb: "“Made a lot of bad decisions in my life You know for whatever it's worth I sure it built me to become who I am now. But... honestly, there are times where I regret a lot of my decisions “Nerves” was one of the songs that I had to make to express that”",
  },
  {
    id: 'after-hours',
    title: 'After Hours',
    artist: 'The Weeknd',
    artistTo: '/artist/the-weeknd',
    listenTo: '/lyrics/afterHours',
    // From the song's own "About" text on its lyrics page.
    blurb: "“After Hours” is the title track and the third promotional single for The Weeknd’s fourth studio album After Hours. The song addresses a failed relationship that ended in heartbreak and serves as an apology letter for his past transgressions, as he desires reconciliation.",
  },
];

const FAV_SONGS = [
  {
    title: 'Violet Crazy',
    reverse: false,
    embed: 'https://www.youtube.com/embed/W7IMDIcnAOA?si=ZSOzPH6jLRgaBVD1&start=22',
    description:
      'The song delves into the intricate dynamics of a tumultuous and intense relationship...',
  },
  {
    title: 'Privilege',
    reverse: true,
    embed: 'https://www.youtube.com/embed/JcVDXHeD59c?si=u3UzFGK9cgAGCvN6&start=21',
    description:
      'Appears to be about a toxic relationship that has come to an end, and the singer\'s attempt to move on from it.',
  },
  {
    title: 'Ballroom Extravaganza',
    reverse: false,
    embed: 'https://www.youtube.com/embed/0cRPTCZv32s?si=_VWIIyBu0HnXY4zg&start=28',
    description: 'An emotive song about a relationship that has come to an end.',
  },
  {
    title: 'Chúng ta của tương lai',
    reverse: true,
    embed: 'https://www.youtube.com/embed/zoEtcR5EW08?si=V-qXU5pdy-toUU-f&start=47',
    description: 'Reflects on the nuances of human relationships and the bittersweet nature of love.',
  },
  {
    title: 'Loser',
    reverse: false,
    embed: 'https://www.youtube.com/embed/Sp6BS-rSr98?si=uidAEElsv0qptlr9&start=89',
    description: 'Delves into the aftermath of a failed relationship.',
  },
  {
    title: 'BLUE',
    reverse: true,
    embed: 'https://www.youtube.com/embed/_IjWFq1c5M4?si=ePUmR11K_Ucyn2Qo&start=9',
    description: 'Explores the aftermath of a breakup, with the narrator struggling to move on.',
  },
];

// "Built for listeners" - what the site does, one column each.
const FEATURES = [
  {
    icon: Quote,
    title: 'Lyrics with context',
    text: "Read every line next to the story behind it: the song's About notes, Q&A and comments.",
    to: HERO_BANNERS[0].listenTo,
    cta: 'Read a song',
  },
  {
    icon: Globe2,
    title: 'Explore by country',
    text: 'Browse songs and artists on an interactive globe and see where the music comes from.',
    to: '/explore',
    cta: 'Open Explore',
  },
  {
    icon: Users,
    title: 'Listen together',
    text: 'Join a live listening party and hear the same song in sync with everyone in the room.',
    to: '/explore',
    cta: 'See live parties',
  },
];

const EASE = [0.22, 1, 0.36, 1];

// Shared look for the outlined call-to-action buttons (sweep fill on hover).
const CTA_CLASS =
  'border border-page-fg/30 px-5 py-2.5 text-xs font-semibold uppercase tracking-[0.18em] text-juow-soft transition-colors duration-300 hover:border-juow-accent';

// Shared look for every section heading.
const H2_CLASS =
  'font-[family-name:var(--font-anton)] text-[clamp(2.75rem,6.5vw,5.5rem)] uppercase leading-[1] tracking-tight text-juow-soft';

/** Fade + rise on first scroll into view (plays once - replaying on every
 * pass felt jumpy). */
function Reveal({ className, delay = 0, y = 28, as: Component = motion.div, ...props }) {
  return (
    <Component
      initial={{ opacity: 0, y }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.2 }}
      transition={{ duration: 0.8, ease: EASE, delay }}
      className={className}
      {...props}
    />
  );
}

/** Headline whose words slide up out of a mask, one after another. */
function SplitHeading({ text, as: Tag = 'h2', className, delay = 0, ...props }) {
  return (
    <Tag className={cn('flex flex-wrap gap-x-[0.26em]', className)} aria-label={text} {...props}>
      {text.split(' ').map((word, i) => (
        <span key={`${word}-${i}`} aria-hidden className="inline-block overflow-hidden pb-[0.1em] align-bottom">
          <motion.span
            className="inline-block"
            initial={{ y: '115%' }}
            whileInView={{ y: 0 }}
            viewport={{ once: true, amount: 0.6 }}
            transition={{ duration: 0.85, ease: EASE, delay: delay + i * 0.08 }}
          >
            {word}
          </motion.span>
        </span>
      ))}
    </Tag>
  );
}

/** Heading that sits above a section title ("Artists", "Who is this artist?"): white, large,
 * centered, normal letter spacing. */
function Eyebrow({ children, className }) {
  return (
    <p className={cn('text-center font-[family-name:var(--font-anton)] text-3xl font-normal leading-tight tracking-normal text-juow-soft md:text-5xl', className)}>{children}</p>
  );
}

/** Section opener, same pattern everywhere and centered: eyebrow, big heading, a short
 * paragraph and an optional call-to-action. */
function SectionHead({ eyebrow, title, children, action }) {
  return (
    <div className="mx-auto flex max-w-4xl flex-col items-center text-center">
      <Reveal y={10}>
        <Eyebrow>{eyebrow}</Eyebrow>
      </Reveal>
      <SplitHeading text={title} className={cn('mt-5 justify-center', H2_CLASS)} />
      {(children || action) && (
        <Reveal delay={0.1} className="mt-7 flex max-w-2xl flex-col items-center">
          {children && <p className="text-lg leading-relaxed text-page-fg/65 md:text-xl">{children}</p>}
          {action && <div className={children ? 'mt-8' : ''}>{action}</div>}
        </Reveal>
      )}
    </div>
  );
}

/** Slowly spinning record, used as decoration. */
function Vinyl({ className, label = '#feec93' }) {
  return (
    <div
      aria-hidden
      className={cn('pointer-events-none relative rounded-full', className)}
      style={{
        background: 'repeating-radial-gradient(circle at center, #0a0a0a 0 2px, #171717 2px 4px)',
        boxShadow: '0 24px 70px rgba(0,0,0,0.55), inset 0 0 0 2px rgba(255,255,255,0.05)',
      }}
    >
      <div
        className="absolute inset-0 animate-[spin_22s_linear_infinite] rounded-full"
        style={{
          background:
            'conic-gradient(from 0deg, transparent 0 14%, rgba(255,255,255,0.13) 20%, transparent 27% 64%, rgba(255,255,255,0.13) 70%, transparent 77%)',
        }}
      >
        <span className="absolute inset-[35%] rounded-full" style={{ background: label }} />
        <span className="absolute inset-[48.5%] rounded-full bg-black" />
      </div>
    </div>
  );
}

/** Extracts the video id out of a `/embed/<id>?...` YouTube URL. */
function getYouTubeId(embedUrl) {
  try {
    return new URL(embedUrl).pathname.split('/').filter(Boolean).pop() || '';
  } catch {
    return '';
  }
}

/** Adds/overrides query params on a YouTube embed URL, keeping the rest
 * (like `start=`) untouched. */
function withParams(embedUrl, params) {
  try {
    const url = new URL(embedUrl);
    Object.entries(params).forEach(([key, value]) => url.searchParams.set(key, String(value)));
    return url.toString();
  } catch {
    return embedUrl;
  }
}

/**
 * A "click to play" facade over a YouTube embed, so the RECOMMENDED TRACKS section
 * shows nothing but our own poster + play button until someone actually
 * wants to watch - not YouTube's own pre-play thumbnail card (channel
 * avatar, video title bar, the big red play button, "Watch on YouTube").
 * That whole info card only exists in the *unstarted* iframe state, so
 * swapping it for a plain <img> + custom button removes it entirely; once
 * clicked we mount the real iframe with autoplay so it goes straight into
 * playback instead of showing that card at all. YouTube's small logo in the
 * player controls during actual playback can't be removed (their embed
 * terms require it) - modestbranding/rel/iv_load_policy just keep what's
 * left as minimal as YouTube allows.
 *
 * `isActive`/`onPlay`/`onStop` are lifted up to the parent list rather than
 * kept as local state, so only one of these can be "activated" (i.e. have
 * a live iframe) at a time across the whole RECOMMENDED TRACKS section -
 * starting another one flips this one back to the poster, which fully
 * unmounts its iframe and actually stops the audio instead of leaving it
 * playing unheard in the background.
 */
function YouTubeFacade({ embed, title, isActive, onPlay, onStop }) {
  const videoId = useMemo(() => getYouTubeId(embed), [embed]);
  const [posterSrc, setPosterSrc] = useState(() => `https://img.youtube.com/vi/${videoId}/maxresdefault.jpg`);

  const playSrc = useMemo(
    () => withParams(embed, { autoplay: 1, rel: 0, modestbranding: 1, iv_load_policy: 3, playsinline: 1 }),
    [embed],
  );

  if (isActive) {
    return (
      <div className="group relative aspect-video w-full max-w-full">
        <iframe
          title={title}
          src={playSrc}
          className="size-full border border-juow-accent"
          allow="autoplay; encrypted-media; picture-in-picture"
          allowFullScreen
        />
        {/* YouTube's own pause control is buried in its small control bar -
            this floating button gives an obvious, always-visible way to
            stop this video (fully unmounting the iframe, not just pausing
            visually) without hunting for it. */}
        <button
          type="button"
          onClick={onStop}
          aria-label={`Stop ${title}`}
          className="absolute right-2 top-2 flex size-10 items-center justify-center rounded-full bg-black/70 text-white/90 opacity-0 transition-opacity duration-200 hover:bg-black/90 group-hover:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:opacity-100"
        >
          <X className="size-4" />
        </button>
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onPlay}
      aria-label={`Play ${title}`}
      className="group relative aspect-video w-full max-w-full overflow-hidden border border-page-fg/15 bg-black"
    >
      <img
        src={posterSrc}
        alt=""
        loading="lazy"
        className="size-full object-cover opacity-80 transition-opacity duration-300 group-hover:opacity-100"
        onError={() => {
          // Not every video has a maxresdefault thumbnail (needs a
          // high-res source) - hqdefault always exists, so fall back to it
          // rather than showing a broken image.
          if (posterSrc.includes('maxresdefault')) setPosterSrc(`https://img.youtube.com/vi/${videoId}/hqdefault.jpg`);
        }}
      />
      <span className="absolute inset-0 flex items-center justify-center bg-black/10 transition-colors group-hover:bg-black/0">
        <span className="flex size-14 items-center justify-center rounded-full bg-black/70 ring-2 ring-juow-accent transition-transform duration-300 group-hover:scale-110 md:size-16">
          <Play className="ml-1 size-6 fill-juow-accent text-juow-accent md:size-7" />
        </span>
      </span>
    </button>
  );
}

/** Photo card for the RECOMMENDED ARTISTS carousel - same design as the Albums cards
 * on the artist page: full-bleed photo, black gradient at the foot, name centered over it.
 * Clicking opens the artist popup (ArtistModal); the carousel swallows the click that ends
 * a drag. The image can't be dragged or selected (dragging belongs to the carousel). */
function ArtistCard({ artist, onOpen }) {
  return (
    <button
      type="button"
      onClick={() => onOpen(artist)}
      aria-label={`${artist.name} - about this artist`}
      draggable={false}
      className="group/card relative block aspect-square w-48 cursor-pointer select-none overflow-hidden rounded-[4px] bg-black md:w-64"
    >
      <img
        src={artist.img}
        alt={artist.name}
        draggable={false}
        className="size-full select-none object-cover transition-transform duration-500 [-webkit-user-drag:none] group-hover/card:scale-[1.04]"
        onError={handleImageError}
      />
      <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/85 via-black/15 to-transparent opacity-70 transition-opacity duration-300 group-hover/card:opacity-100" />
      <div className="absolute inset-x-0 bottom-0 p-3 text-center md:p-4">
        <h3 className="truncate font-[family-name:var(--font-anton)] text-xl leading-tight tracking-wide text-white md:text-2xl">
          {artist.name}
        </h3>
      </div>
    </button>
  );
}

export default function HomePage() {
  useDocumentTitle();
  const [continueTrack, setContinueTrack] = useState(null);
  const [singerIndex, setSingerIndex] = useState(0);
  const [bannerIndex, setBannerIndex] = useState(0);
  const [trackIndex, setTrackIndex] = useState(0);
  const [activeFavSong, setActiveFavSong] = useState(null);
  // Artist popup (opened from a carousel card). `modalIndex` is kept after closing so the
  // popup shows the right artist while it fades out.
  const [modalOpen, setModalOpen] = useState(false);
  const [modalIndex, setModalIndex] = useState(0);
  const playSong = usePlayerStore((s) => s.playSong);
  const activeSlug = usePlayerStore((s) => s.currentSong?.slug);

  const spotlightRef = useRef(null);
  const spotlightInView = useInView(spotlightRef, { amount: 0.3 });

  const banner = HERO_BANNERS[bannerIndex];
  const singer = RECOMMENDED_ARTISTS[singerIndex];
  const track = FAV_SONGS[trackIndex];
  const cover = tracksBySlug[banner.listenTo.split('/').pop()]?.coverSrc;
  const pad = (n) => String(n + 1).padStart(2, '0');

  const marqueeNames = useMemo(() => RECOMMENDED_ARTISTS.map((a) => a.name), []);

  const openArtist = (artist) => {
    setModalIndex(Math.max(0, RECOMMENDED_ARTISTS.indexOf(artist)));
    setModalOpen(true);
  };
  const stepArtist = (dir) => setModalIndex((i) => (i + dir + RECOMMENDED_ARTISTS.length) % RECOMMENDED_ARTISTS.length);

  const stepBanner = (dir) => setBannerIndex((i) => (i + dir + HERO_BANNERS.length) % HERO_BANNERS.length);
  const pickTrack = (i) => {
    setActiveFavSong(null); // stops whatever was playing - the old iframe unmounts
    setTrackIndex(i);
  };

  // "Who is this artist?" slideshow - cycles the portrait + name together. Only runs
  // while the block is on screen, and a manual pick restarts the 5s countdown.
  useEffect(() => {
    if (!spotlightInView) return undefined;
    const id = setTimeout(() => {
      setSingerIndex((i) => (i + 1) % RECOMMENDED_ARTISTS.length);
    }, 5000);
    return () => clearTimeout(id);
  }, [spotlightInView, singerIndex]);

  // "Continue Listening": pick up whatever was last played (persisted in
  // localStorage by the player store), skipping it once it's already the
  // song actively loaded in the global player.
  useEffect(() => {
    const slug = getLastPlayedSlug();
    if (slug && slug !== activeSlug && tracksBySlug[slug]) {
      setContinueTrack(tracksBySlug[slug]);
    } else if (!slug || slug === activeSlug) {
      setContinueTrack(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <div className="pb-28">
      <Loader minDuration={1600} />

      {/* ---------------------------------------------------------------- HERO
          No video: a blurred copy of the song's cover is the ambient backdrop and the sharp
          cover sits beside the title. Same image URL twice = one download, no decoder
          running, nothing animating in the background but the (tiny) vinyl. */}
      <section className="theme-fixed relative isolate flex min-h-[100svh] w-full flex-col overflow-hidden bg-black text-white [--color-juow-accent:#feec93] [--color-juow-soft:#f5f5fc] [--page-fg:#fff]">
        <AnimatePresence initial={false}>
          {cover && (
            <motion.div
              key={banner.id}
              aria-hidden
              className="absolute inset-0 -z-10"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.9, ease: 'easeInOut' }}
            >
              <img src={cover} alt="" decoding="async" className="size-full scale-125 object-cover opacity-45 blur-3xl" />
            </motion.div>
          )}
        </AnimatePresence>
        <div className="pointer-events-none absolute inset-0 -z-10 bg-gradient-to-b from-black/60 via-black/15 to-black" />

        <div className="relative z-10 mx-auto flex w-full max-w-7xl flex-1 flex-col justify-center px-5 pb-16 pt-28 sm:px-8">
          <div className="grid items-center gap-10 lg:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)] lg:gap-16">
            {/* Text */}
            <div className="order-2 lg:order-1">
              <motion.div
                initial={{ opacity: 0, x: -16 }}
                animate={{ opacity: 1, x: 0 }}
                transition={{ duration: 0.7, ease: EASE, delay: 0.3 }}
                className="mb-5 flex items-center gap-3"
              >
                <Eyebrow className="text-left text-2xl md:text-3xl">Featured</Eyebrow>
                <span className="text-sm font-semibold tabular-nums tracking-[0.2em] text-white/50">
                  {pad(bannerIndex)} / {pad(HERO_BANNERS.length - 1)}
                </span>
              </motion.div>

              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={banner.id}
                  initial={{ opacity: 0, y: 32 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -20 }}
                  transition={{ duration: 0.55, ease: EASE }}
                >
                  <h1 className="break-words font-[family-name:var(--font-display)] text-[clamp(2.75rem,8vw,7rem)] font-bold uppercase leading-[0.92] tracking-tight">
                    {banner.title}
                  </h1>
                  <p className="mt-4 flex items-center gap-3 text-xl sm:text-2xl">
                    <span aria-hidden className="h-px w-8 bg-juow-accent" />
                    {banner.artistTo ? (
                      <Link
                        to={banner.artistTo}
                        className="font-[family-name:var(--font-anton)] tracking-wide hover:text-juow-accent hover:underline"
                      >
                        {banner.artist}
                      </Link>
                    ) : (
                      <span className="font-[family-name:var(--font-anton)] tracking-wide">{banner.artist}</span>
                    )}
                  </p>
                  <p className="mt-6 line-clamp-5 min-h-[8.125em] max-w-xl text-base leading-relaxed text-white/70 md:text-lg">{banner.blurb}</p>
                </motion.div>
              </AnimatePresence>

              <div className="mt-9 flex flex-wrap items-center gap-x-6 gap-y-4">
                <SweepButton
                  as={Link}
                  to={banner.listenTo}
                  className="border-2 border-juow-accent bg-black/40 px-6 py-3 font-[family-name:var(--font-anton)] text-xs font-bold uppercase tracking-widest text-white transition-shadow duration-300 hover:shadow-[0_0_18px_4px_rgba(254,236,147,0.45)]"
                >
                  Listen Now
                </SweepButton>

                {/* Numbered pager: prev / 01 02 / next */}
                <div className="flex items-center gap-1" role="tablist" aria-label="Featured banners">
                  <button
                    type="button"
                    onClick={() => stepBanner(-1)}
                    aria-label="Previous banner"
                    className="grid size-10 place-items-center rounded-full border border-white/25 transition-colors hover:border-juow-accent hover:text-juow-accent"
                  >
                    <ArrowLeft className="size-4" />
                  </button>
                  {HERO_BANNERS.map((b, i) => (
                    <button
                      key={b.id}
                      type="button"
                      role="tab"
                      aria-selected={i === bannerIndex}
                      aria-label={`Banner ${i + 1}: ${b.title} - ${b.artist}`}
                      onClick={() => setBannerIndex(i)}
                      className={cn('relative px-3 py-2 text-sm font-semibold tabular-nums transition-colors', i === bannerIndex ? 'text-juow-accent' : 'text-white/55 hover:text-white')}
                    >
                      {pad(i)}
                      {i === bannerIndex && <motion.span layoutId="heroPager" className="absolute inset-x-2 bottom-0 h-[2px] bg-juow-accent" />}
                    </button>
                  ))}
                  <button
                    type="button"
                    onClick={() => stepBanner(1)}
                    aria-label="Next banner"
                    className="grid size-10 place-items-center rounded-full border border-white/25 transition-colors hover:border-juow-accent hover:text-juow-accent"
                  >
                    <ArrowRight className="size-4" />
                  </button>
                </div>
              </div>
            </div>

            {/* Artwork: sharp cover with a record sliding out from behind it */}
            {cover && (
              <div className="order-1 lg:order-2">
                <AnimatePresence mode="wait" initial={false}>
                  <motion.div
                    key={banner.id}
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -16 }}
                    transition={{ duration: 0.55, ease: EASE }}
                    className="relative mx-auto w-44 sm:w-60 lg:ml-auto lg:mr-16 lg:w-full lg:max-w-[24rem]"
                  >
                    <Vinyl className="absolute left-[28%] top-[5%] hidden size-[90%] md:block" />
                    <img
                      src={cover}
                      alt={`${banner.title} cover`}
                      fetchPriority="high"
                      onError={handleImageError}
                      className="relative aspect-square w-full rounded-[4px] object-cover shadow-2xl ring-1 ring-white/15"
                    />
                  </motion.div>
                </AnimatePresence>
              </div>
            )}
          </div>
        </div>
      </section>

      {/* ------------------------------------------------------------- MARQUEE
          Quiet artist ticker (the "trusted by" strip on the reference). It continues the hero's
          black so the two read as one block. */}
      <div aria-hidden className="theme-fixed overflow-hidden border-y border-white/10 bg-black py-4 text-white/45">
        <div className="flex w-max animate-[juow-marquee_60s_linear_infinite] whitespace-nowrap font-[family-name:var(--font-anton)] text-xl uppercase tracking-[0.12em] hover:[animation-play-state:paused] md:text-2xl">
          {[0, 1, 2, 3].map((copy) => (
            <span key={copy} className="flex shrink-0 items-center">
              {marqueeNames.map((name) => (
                <span key={`${copy}-${name}`} className="flex items-center">
                  <span className="px-8">{name}</span>
                  <span className="text-xs text-juow-accent/70">✦</span>
                </span>
              ))}
            </span>
          ))}
        </div>
      </div>

      <main className="mx-auto max-w-7xl px-4 sm:px-8">
        {continueTrack && (
          <motion.button
            type="button"
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.5, ease: EASE, delay: 0.2 }}
            onClick={() => playSong(continueTrack)}
            className="group mt-10 flex w-full items-center gap-4 rounded-[4px] border border-page-fg/10 bg-page-fg/5 p-4 text-left transition-colors hover:border-juow-accent md:mt-14"
          >
            <div className="relative shrink-0">
              <img src={continueTrack.coverSrc} alt="" className="size-16 rounded object-cover" onError={handleImageError} />
              <span className="absolute inset-0 flex items-center justify-center rounded bg-black/40 opacity-0 transition-opacity group-hover:opacity-100">
                <Play className="size-6 fill-juow-accent text-juow-accent" />
              </span>
            </div>
            <div className="min-w-0 flex-1">
              <p className="text-xs uppercase tracking-widest text-juow-accent">Continue Listening</p>
              <p className="truncate text-lg">{continueTrack.songTitle}</p>
              <p className="truncate text-sm text-juow-soft/60">{continueTrack.artistName}</p>
            </div>
            <ArrowUpRight className="size-5 shrink-0 text-juow-soft/40 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-juow-accent" />
          </motion.button>
        )}

        {/* #featured wraps the whole "Recommended Artists" part (heading, carousel and
            the "Who is this artist?" slideshow) so the header's scroll-spy treats it
            as one section. */}
        <section id="featured" className="scroll-mt-24 pt-24 md:pt-36">
          <SectionHead
            eyebrow="Artists"
            title="Recommended artists"
            action={
              <SweepButton as={Link} to="/explore" className={CTA_CLASS}>
                Explore more
              </SweepButton>
            }
          >
            A rotating selection of artists we keep coming back to. Spin the ring, then meet whoever catches your eye.
          </SectionHead>

          {/* Full-bleed wrapper: breaks the carousel out of <main>'s max-w-7xl
              + horizontal padding so the curved ring spans the entire viewport;
              overflow-hidden stops the 3D ring from making the page scroll sideways. */}
          <div className="relative left-1/2 mt-10 w-screen -translate-x-1/2 overflow-hidden">
            <PlaylistCarousel
              items={RECOMMENDED_ARTISTS}
              itemKey={(artist) => artist.name}
              renderItem={(artist) => <ArtistCard artist={artist} onOpen={openArtist} />}
              direction="right"
              speed={9}
              autoRotate
              hoverSlow
              draggable
              dragSensitivity={0.35}
              momentum
              mobileDrag
              scrollWheel={false}
              perspective={1700}
              repeatCount={4}
              edgeFade={{ width: '20%', opacity: 0.95 }}
            />
          </div>

          {/* Who is this artist? */}
          <div ref={spotlightRef} className="pb-8 pt-20 md:pt-28">
            <div className="flex flex-col items-center text-center">
              <Reveal y={10}>
                <Eyebrow>Who is this artist?</Eyebrow>
              </Reveal>
              <span className="mt-3 text-sm font-semibold tabular-nums tracking-[0.2em] text-page-fg/40">
                {pad(singerIndex)} / {pad(RECOMMENDED_ARTISTS.length - 1)}
              </span>
            </div>

            <div className="mt-10 grid items-center gap-10 lg:grid-cols-2 lg:gap-20">
            <Reveal className="relative mx-auto w-full max-w-[26rem]">
              <div className="relative aspect-[4/5] w-full overflow-hidden bg-black ring-1 ring-page-fg/15">
                <AnimatePresence>
                  <motion.img
                    key={singer.img}
                    src={singer.img}
                    alt={singer.name}
                    initial={{ opacity: 0, scale: 1.06 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0 }}
                    transition={{ duration: 0.9, ease: 'easeInOut' }}
                    className="absolute inset-0 size-full object-cover"
                    onError={handleImageError}
                  />
                </AnimatePresence>
              </div>
            </Reveal>

            <Reveal delay={0.1} className="mx-auto flex w-full max-w-xl flex-col items-center text-center">
              <h3 className="font-[family-name:var(--font-anton)] text-[clamp(2.5rem,5.5vw,4.75rem)] uppercase leading-[0.98] tracking-tight text-juow-soft">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={singer.name}
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -24 }}
                    transition={{ duration: 0.5, ease: EASE }}
                    className="inline-block"
                  >
                    {singer.name}
                  </motion.span>
                </AnimatePresence>
              </h3>

              <div className="mt-4 flex flex-wrap items-center justify-center gap-3 text-base text-page-fg/65">
                {singer.flag && (
                  <img
                    src={singer.flag}
                    alt=""
                    className="h-4 w-6 object-cover"
                    onError={(e) => {
                      e.currentTarget.style.display = 'none';
                    }}
                  />
                )}
                <span>{singer.genre}</span>
              </div>

              <hr className="my-8 border-page-fg/10" />

              {singer.to ? (
                <SweepButton
                  as={Link}
                  to={singer.to}
                  className="border-2 border-juow-accent px-6 py-3 text-xs font-bold uppercase tracking-[0.2em] text-juow-soft transition-shadow duration-300 hover:shadow-[0_0_18px_4px_rgba(254,236,147,0.45)]"
                >
                  <span className="inline-flex items-center justify-center gap-3">
                    View profile
                    <ArrowRight className="size-4 shrink-0" />
                  </span>
                </SweepButton>
              ) : (
                // This artist has no page yet (see data/recommendedArtists.js).
                <div
                  aria-disabled="true"
                  className="inline-flex cursor-not-allowed items-center border border-page-fg/15 px-6 py-3 text-xs font-bold uppercase tracking-[0.2em] text-juow-soft/40"
                >
                  Profile coming soon
                </div>
              )}

              <div className="mt-8 flex items-center gap-2" role="tablist" aria-label="Recommended artists">
                {RECOMMENDED_ARTISTS.map((a, i) => (
                  <button
                    key={a.name}
                    type="button"
                    role="tab"
                    aria-selected={i === singerIndex}
                    aria-label={a.name}
                    onClick={() => setSingerIndex(i)}
                    className="group py-3"
                  >
                    <span className={cn('block h-[3px] rounded-full transition-all duration-500', i === singerIndex ? 'w-10 bg-juow-accent' : 'w-5 bg-page-fg/25 group-hover:bg-page-fg/50')} />
                  </button>
                ))}
              </div>
            </Reveal>
            </div>
          </div>
        </section>

        {/* #songs wraps the heading and the track list (header scroll-spy section). */}
        <section id="songs" className="scroll-mt-24 pt-24 md:pt-36">
          <SectionHead eyebrow="Tracks" title="Recommended tracks">
            Songs on repeat right now. Pick one from the list and press play without leaving the page.
          </SectionHead>

          <div className="mt-12 grid gap-10 lg:mt-16 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
            {/* Track list */}
            <Reveal>
              <ol className="border-t border-page-fg/15">
                {FAV_SONGS.map((song, i) => {
                  const active = i === trackIndex;
                  return (
                    <li key={song.title} className="relative border-b border-page-fg/15">
                      <button
                        type="button"
                        onClick={() => pickTrack(i)}
                        aria-current={active ? 'true' : undefined}
                        className={cn(
                          'group flex w-full items-center gap-5 py-5 text-left transition-all duration-300 hover:pl-3',
                          active ? 'text-juow-accent' : 'text-juow-soft/70 hover:text-juow-soft',
                        )}
                      >
                        <span className="w-8 shrink-0 text-sm font-semibold tabular-nums opacity-60">{pad(i)}</span>
                        <span className="min-w-0 flex-1 truncate font-[family-name:var(--font-anton)] text-xl uppercase tracking-wide md:text-3xl">{song.title}</span>
                        <ArrowUpRight className={cn('size-5 shrink-0 transition-all duration-300', active ? 'translate-x-0 opacity-100' : '-translate-x-2 opacity-0 group-hover:translate-x-0 group-hover:opacity-70')} />
                      </button>
                      {active && <motion.span layoutId="trackActive" className="absolute inset-x-0 -bottom-px h-[2px] bg-juow-accent" transition={{ type: 'spring', stiffness: 420, damping: 38 }} />}
                    </li>
                  );
                })}
              </ol>
            </Reveal>

            {/* Stage for the selected track. Enter-only fade: an exit animation would empty the
                stage for a moment, shrinking the page and making the scroll position jump on phones. */}
            <div className="lg:sticky lg:top-28 lg:self-start">
              <motion.div
                key={track.title}
                initial={{ opacity: 0, y: 12 }}
                animate={{ opacity: 1, y: 0 }}
                transition={{ duration: 0.4, ease: EASE }}
              >
                  <YouTubeFacade
                    embed={track.embed}
                    title={track.title}
                    isActive={activeFavSong === track.title}
                    onPlay={() => setActiveFavSong(track.title)}
                    onStop={() => setActiveFavSong(null)}
                  />
                  <div className="mt-6 flex items-start justify-between gap-6">
                    <div className="min-w-0">
                      <h3 className="font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide text-juow-soft md:text-4xl">{track.title}</h3>
                      <p className="mt-3 max-w-xl text-base leading-relaxed text-page-fg/65">{track.description}</p>
                    </div>
                    <span className="hidden shrink-0 font-[family-name:var(--font-anton)] text-5xl leading-none text-juow-accent/30 sm:block">{pad(trackIndex)}</span>
                  </div>
              </motion.div>
            </div>
          </div>
        </section>

        {/* ----------------------------------------------------------- FEATURES */}
        <section id="features" className="mt-24 scroll-mt-24 border-t border-page-fg/10 pt-24 md:mt-36 md:pt-32">
          <SectionHead eyebrow="Why Juow" title="Built for listeners">
            More than a lyrics page: context, discovery and shared listening in one place.
          </SectionHead>

          <ul className="mt-14 grid divide-y divide-page-fg/10 border-y border-page-fg/10 md:grid-cols-3 md:divide-x md:divide-y-0">
            {FEATURES.map(({ icon: Icon, title, text, to, cta }, i) => (
              <Reveal as={motion.li} key={title} delay={i * 0.08} y={20} className="group relative">
                <Link to={to} className="flex h-full flex-col gap-5 px-0 py-10 md:px-8 md:py-12">
                  <span className="grid size-11 place-items-center rounded-full border border-page-fg/20 text-juow-accent transition-colors duration-300 group-hover:border-juow-accent">
                    <Icon className="size-5" />
                  </span>
                  <h3 className="font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide text-juow-soft md:text-3xl">{title}</h3>
                  <p className="text-base leading-relaxed text-page-fg/65">{text}</p>
                  <span className="mt-auto inline-flex items-center gap-2 pt-2 text-xs font-semibold uppercase tracking-[0.18em] text-juow-soft transition-colors group-hover:text-juow-accent">
                    {cta}
                    <ArrowUpRight className="size-4 transition-transform duration-300 group-hover:-translate-y-0.5 group-hover:translate-x-0.5" />
                  </span>
                </Link>
                <span aria-hidden className="absolute inset-x-0 -top-px h-[2px] origin-left scale-x-0 bg-juow-accent transition-transform duration-500 group-hover:scale-x-100" />
              </Reveal>
            ))}
          </ul>
        </section>

        {/* ------------------------------------------------------------ CONTACT */}
        <section id="contact" className="mt-24 scroll-mt-24 border-t border-page-fg/10 pb-16 pt-24 md:mt-36 md:pt-32">
          <SectionHead eyebrow="Contact" title="Get in touch">
            Feedback, a bug report or a collaboration idea - send it over and it will reach me.
          </SectionHead>

          <Reveal delay={0.1} className="mx-auto mt-14 max-w-3xl">
            <ContactForm />
          </Reveal>
        </section>
      </main>

      <ArtistModal
        artists={RECOMMENDED_ARTISTS}
        index={modalIndex}
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        onStep={stepArtist}
      />

      <SiteFooter />
    </div>
  );
}
