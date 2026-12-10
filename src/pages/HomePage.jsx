import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { AnimatePresence, motion, useReducedMotion, useScroll, useTransform } from 'framer-motion';
import { ArrowLeft, ArrowRight, ArrowUpRight, Play, X } from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import Loader from '@/components/Loader';
import SweepButton from '@/components/SweepButton';
import PlaylistCarousel from '@/components/PlaylistCarousel';
import Select from '@/components/admin/Select';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import emailjs from '@emailjs/browser';
import { EMAILJS_CONTACT_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_SERVICE_ID } from '@/config/emailjs';
import { cn } from '@/lib/utils';
import { getLastPlayedSlug, usePlayerStore } from '@/stores/usePlayerStore';
import useDocumentTitle from '@/hooks/useDocumentTitle';
import { tracksBySlug } from '@/data/playableTracks';
import { handleImageError } from '@/lib/imageFallback';
import { RECOMMENDED_ARTISTS } from '@/data/recommendedArtists';

const BLOB = 'https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com';

// Hero banners: a background video + the song/artist shown over it. The dots under
// the banner switch between them. `artistTo` is the artist page (null = no page yet).
const HERO_BANNERS = [
  {
    id: 'nerves',
    video: `${BLOB}/videos/DPRIAN-Nerves-video.mp4`,
    startAt: 10, // seconds - the clip is cued to its good part
    title: 'Nerves',
    artist: 'DPR IAN',
    artistTo: null,
    listenTo: '/lyrics/nerves',
    blurb: "“Made a lot of bad decisions in my life You know for whatever it's worth I sure it built me to become who I am now. But... honestly, there are times where I regret a lot of my decisions “Nerves” was one of the songs that I had to make to express that”",
  },
  {
    id: 'after-hours',
    video: `${BLOB}/videos/TheWeeknd-AfterHours-video.mp4`,
    startAt: 0,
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

const EASE = [0.22, 1, 0.36, 1];

const CONTACT_SUBJECTS = [
  ['Feedback', 'Feedback on the site'],
  ['Bug report', "Something's broken"],
  ['Feature request', 'Feature request'],
  ['Business inquiry', 'Business / collab inquiry'],
  ['Other', 'Other'],
];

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

function SectionEyebrow({ n, children }) {
  return (
    <Reveal className="flex items-center gap-4 text-xs font-semibold uppercase tracking-[0.3em] text-juow-accent" y={12}>
      <span className="tabular-nums">{n}</span>
      <span className="h-px w-14 bg-juow-accent/60" />
      <span>{children}</span>
    </Reveal>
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
 * a live iframe) at a time across the whole RECOMMENDED TRACKS section - starting
 * another one flips this one back to the poster, which fully unmounts its
 * iframe and actually stops the audio instead of leaving it playing
 * unheard in the background.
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
          className="absolute right-2 top-2 flex size-8 items-center justify-center rounded-full bg-black/70 text-white/90 opacity-0 transition-opacity duration-200 hover:bg-black/90 group-hover:opacity-100 focus-visible:opacity-100"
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
      className="group relative aspect-video w-full max-w-full overflow-hidden border border-juow-accent bg-black"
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
 * Links to the artist's page when there is one. The image can't be dragged or selected
 * (dragging belongs to the carousel); hover + click only. */
function ArtistCard({ artist }) {
  const Comp = artist.to ? Link : 'div';
  return (
    <Comp
      {...(artist.to ? { to: artist.to } : {})}
      draggable={false}
      className={cn(
        'group/card relative block aspect-square w-48 select-none overflow-hidden rounded-[4px] bg-black md:w-64',
        artist.to ? 'cursor-pointer' : 'cursor-default',
      )}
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
    </Comp>
  );
}

export default function HomePage() {
  useDocumentTitle();
  const [submitted, setSubmitted] = useState(false);
  const [contactSubmitting, setContactSubmitting] = useState(false);
  const [contactError, setContactError] = useState('');
  const [subject, setSubject] = useState('');
  const [continueTrack, setContinueTrack] = useState(null);
  const [singerIndex, setSingerIndex] = useState(0);
  const [bannerIndex, setBannerIndex] = useState(0);
  const [trackIndex, setTrackIndex] = useState(0);
  const [activeFavSong, setActiveFavSong] = useState(null);
  const playSong = usePlayerStore((s) => s.playSong);
  const activeSlug = usePlayerStore((s) => s.currentSong?.slug);
  const reduce = useReducedMotion();

  const banner = HERO_BANNERS[bannerIndex];
  const singer = RECOMMENDED_ARTISTS[singerIndex];
  const track = FAV_SONGS[trackIndex];
  const pad = (n) => String(n + 1).padStart(2, '0');

  // Hero parallax: the video drifts and zooms a little, the title lifts and fades.
  const { scrollY } = useScroll();
  const videoY = useTransform(scrollY, [0, 900], [0, reduce ? 0 : 140]);
  const videoScale = useTransform(scrollY, [0, 900], [1, reduce ? 1 : 1.12]);
  const captionY = useTransform(scrollY, [0, 600], [0, reduce ? 0 : -80]);
  const captionOpacity = useTransform(scrollY, [0, 520], [1, 0]);
  const marqueeNames = useMemo(() => RECOMMENDED_ARTISTS.map((a) => a.name), []);

  const stepBanner = (dir) => setBannerIndex((i) => (i + dir + HERO_BANNERS.length) % HERO_BANNERS.length);
  const pickTrack = (i) => {
    setActiveFavSong(null); // stops whatever was playing - the old iframe unmounts
    setTrackIndex(i);
  };

  // "Who is this artist?" slideshow - cycles the portrait + name together.
  useEffect(() => {
    const id = setInterval(() => {
      setSingerIndex((i) => (i + 1) % RECOMMENDED_ARTISTS.length);
    }, 5000);
    return () => clearInterval(id);
  }, []);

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

  const handleContactSubmit = async (e) => {
    e.preventDefault();
    setContactError('');

    if (!subject) {
      setContactError('Please choose what this is about.');
      return;
    }

    const form = e.target;
    const payload = {
      user_name: form.name.value.trim(),
      user_email: form.email.value.trim(),
      subject,
      message: form.message.value.trim(),
    };

    setContactSubmitting(true);
    try {
      // Goes to EMAILJS_CONTACT_TEMPLATE_ID, a separate template from the
      // welcome email (see config/emailjs.js) - that template's own "To
      // Email" setting (configured in the EmailJS dashboard, not here)
      // decides who actually receives this, not anything sent from the
      // client. `subject`/`message`/`user_name`/`user_email` need to
      // match the variable names used inside that template's content.
      await emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_CONTACT_TEMPLATE_ID, payload, { publicKey: EMAILJS_PUBLIC_KEY });
      setSubmitted(true);
      setSubject('');
      form.reset();
    } catch (error) {
      console.error('[juowmusic] Contact form failed to send:', error);
      setContactError('Something went wrong sending this - please try again in a moment.');
    } finally {
      setContactSubmitting(false);
    }
  };

  const underlineField =
    'h-12 rounded-none border-0 border-b border-page-fg/25 bg-transparent px-0 text-base text-juow-soft shadow-none placeholder:text-page-fg/40 focus-visible:border-juow-accent focus-visible:ring-0';

  return (
    <div className="pb-28">
      <Loader minDuration={1600} />

      {/* ---------------------------------------------------------------- HERO */}
      <section className="theme-fixed relative h-[100svh] min-h-[600px] w-full overflow-hidden bg-black text-white [--color-juow-accent:#feec93] [--color-juow-soft:#f5f5fc] [--page-fg:#fff]">
        <motion.div style={{ y: videoY, scale: videoScale }} className="absolute inset-0 will-change-transform">
          <AnimatePresence initial={false}>
            <motion.div
              key={banner.id}
              className="absolute inset-0"
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.9, ease: 'easeInOut' }}
            >
              <video
                src={banner.video}
                autoPlay
                muted
                loop
                playsInline
                className="size-full object-cover"
                onLoadedMetadata={(e) => {
                  if (banner.startAt) e.currentTarget.currentTime = banner.startAt;
                }}
              />
            </motion.div>
          </AnimatePresence>
        </motion.div>
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/90 via-black/25 to-black/45" />
        <div className="pointer-events-none absolute inset-0 bg-gradient-to-r from-black/55 via-transparent to-transparent" />

        {/* Spinning record peeking in from the bottom-right corner. */}
        <motion.div
          initial={{ opacity: 0, x: 80, rotate: -20 }}
          animate={{ opacity: 1, x: 0, rotate: 0 }}
          transition={{ duration: 1.2, ease: EASE, delay: 0.6 }}
          className="absolute -bottom-40 -right-32 hidden lg:block"
        >
          <Vinyl className="size-[30rem]" />
        </motion.div>

        <motion.div
          style={{ y: captionY, opacity: captionOpacity }}
          className="relative z-10 flex h-full flex-col justify-end px-5 pb-28 sm:px-10 md:pb-20 lg:px-16"
        >
          <motion.p
            initial={{ opacity: 0, x: -16 }}
            animate={{ opacity: 1, x: 0 }}
            transition={{ duration: 0.7, ease: EASE, delay: 0.3 }}
            className="mb-4 flex items-center gap-3 text-xs font-semibold uppercase tracking-[0.32em] text-juow-accent"
          >
            <span className="h-px w-10 bg-juow-accent" /> Featured
            <span className="tabular-nums text-white/60">
              {pad(bannerIndex)} / {pad(HERO_BANNERS.length - 1)}
            </span>
          </motion.p>

          <AnimatePresence mode="wait" initial={false}>
            <motion.div
              key={banner.id}
              initial={{ opacity: 0, y: 40 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -24 }}
              transition={{ duration: 0.55, ease: EASE }}
            >
              <h1 className="max-w-[16ch] break-words font-[family-name:var(--font-display)] text-[clamp(3.25rem,12.5vw,11.5rem)] font-bold uppercase leading-[0.86] tracking-tight sm:max-w-none">
                {banner.title}
              </h1>
              <p className="mt-5 flex items-center gap-3 text-xl sm:text-3xl">
                <span className="h-[3px] w-12 bg-juow-accent sm:w-16" />
                {banner.artistTo ? (
                  <Link to={banner.artistTo} className="font-[family-name:var(--font-anton)] tracking-wide transition-colors hover:text-juow-accent">
                    {banner.artist}
                  </Link>
                ) : (
                  <span className="font-[family-name:var(--font-anton)] tracking-wide">{banner.artist}</span>
                )}
              </p>
            </motion.div>
          </AnimatePresence>

          <div className="mt-8 flex flex-wrap items-center gap-5">
            <SweepButton
              as={Link}
              to={banner.listenTo}
              className="inline-flex items-center gap-2 border-2 border-juow-accent bg-black/50 px-5 py-3 font-[family-name:var(--font-anton)] text-xs font-bold uppercase tracking-widest text-white backdrop-blur-sm transition-shadow duration-300 hover:shadow-[0_0_18px_4px_rgba(254,236,147,0.45)]"
            >
              <Play className="size-3.5 fill-current" /> Listen Now
            </SweepButton>

            {/* Numbered pager: prev / 01 02 / next */}
            <div className="flex items-center gap-1" role="tablist" aria-label="Featured banners">
              <button
                type="button"
                onClick={() => stepBanner(-1)}
                aria-label="Previous banner"
                className="grid size-10 place-items-center rounded-full border border-white/30 transition-colors hover:border-juow-accent hover:text-juow-accent"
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
                className="grid size-10 place-items-center rounded-full border border-white/30 transition-colors hover:border-juow-accent hover:text-juow-accent"
              >
                <ArrowRight className="size-4" />
              </button>
            </div>
          </div>
        </motion.div>

        {/* The song's own blurb, as a frosted card. */}
        <motion.aside
          initial={{ opacity: 0, y: 30 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.9, ease: EASE, delay: 0.8 }}
          className="absolute bottom-20 right-10 z-10 hidden w-[23rem] rounded-[4px] border border-white/20 bg-white/10 p-5 text-sm leading-relaxed text-white/90 backdrop-blur-xl md:block lg:right-16 xl:right-[27rem]"
        >
          <AnimatePresence mode="wait" initial={false}>
            <motion.p
              key={banner.id}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              exit={{ opacity: 0 }}
              transition={{ duration: 0.3 }}
              className="line-clamp-[9]"
            >
              {banner.blurb}
            </motion.p>
          </AnimatePresence>
        </motion.aside>

        <div className="pointer-events-none absolute bottom-6 left-1/2 hidden -translate-x-1/2 flex-col items-center gap-2 text-[0.65rem] uppercase tracking-[0.3em] text-white/50 md:flex">
          Scroll
          <span className="relative h-8 w-px overflow-hidden bg-white/20">
            <motion.span
              className="absolute inset-x-0 top-0 h-3 bg-juow-accent"
              animate={reduce ? undefined : { y: [-12, 32] }}
              transition={{ duration: 1.6, ease: 'easeInOut', repeat: Infinity }}
            />
          </span>
        </div>
      </section>

      {/* Blurb on small screens (the frosted card is desktop-only). */}
      <article className="px-6 py-8 text-center text-base leading-relaxed text-juow-soft md:hidden">
        <AnimatePresence mode="wait" initial={false}>
          <motion.p key={banner.id} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={{ duration: 0.3 }}>
            {banner.blurb}
          </motion.p>
        </AnimatePresence>
      </article>

      {/* ------------------------------------------------------------- MARQUEE */}
      <div aria-hidden className="theme-fixed overflow-hidden border-y border-black/20 bg-[#feec93] py-3 text-black">
        <div className="flex w-max animate-[juow-marquee_42s_linear_infinite] whitespace-nowrap font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide hover:[animation-play-state:paused] md:text-3xl">
          {[0, 1, 2, 3].map((copy) => (
            <span key={copy} className="flex shrink-0 items-center">
              {marqueeNames.map((name) => (
                <span key={`${copy}-${name}`} className="flex items-center">
                  <span className="px-6">{name}</span>
                  <span className="text-lg">✦</span>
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
        <div id="featured" className="scroll-mt-24">
          <div className="mt-24 md:mt-36">
            <SectionEyebrow n="01">Artists</SectionEyebrow>
            <SplitHeading
              text="RECOMMENDED ARTISTS"
              className="mt-4 font-[family-name:var(--font-anton)] text-[clamp(2.75rem,9vw,8rem)] uppercase leading-[0.92] tracking-tight text-juow-soft"
            />
          </div>

          {/* Full-bleed wrapper: breaks the carousel out of <main>'s max-w-7xl
              + horizontal padding so the curved ring spans the entire viewport;
              overflow-hidden stops the 3D ring from making the page scroll sideways. */}
          <div className="relative left-1/2 mt-8 w-screen -translate-x-1/2 overflow-hidden">
            <PlaylistCarousel
              items={RECOMMENDED_ARTISTS}
              itemKey={(artist) => artist.name}
              renderItem={(artist) => <ArtistCard artist={artist} />}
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
          <div className="relative grid items-center gap-12 py-16 md:py-28 lg:grid-cols-[1.05fr_1fr] lg:gap-20">
            <Reveal className="relative mx-auto w-full max-w-[30rem]">
              <Vinyl className="absolute -right-10 top-10 size-[78%] sm:-right-24" />
              <div className="relative aspect-[3/4] w-[86%]">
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
                {/* A single gap chases clockwise around the frame, forever. A
                    conic-gradient ring masked down to its outer 2px (plain CSS on
                    the real box, so it always traces the true edges). */}
                <div
                  aria-hidden
                  className="pointer-events-none absolute inset-0 animate-[snake-spin_6s_linear_infinite]"
                  style={{
                    padding: '2px',
                    background: 'conic-gradient(from var(--snake-angle, 0deg), var(--color-juow-accent) 0 92%, transparent 92% 100%)',
                    WebkitMask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
                    WebkitMaskComposite: 'xor',
                    mask: 'linear-gradient(#000 0 0) content-box, linear-gradient(#000 0 0)',
                    maskComposite: 'exclude',
                  }}
                />
              </div>
            </Reveal>

            <Reveal delay={0.1} className="max-w-xl">
              <h2 className="font-[family-name:var(--font-anton)] text-[clamp(2.5rem,6.5vw,5.5rem)] uppercase leading-[0.95] tracking-tight text-juow-soft">
                <AnimatePresence mode="wait">
                  <motion.span
                    key={singer.name}
                    initial={{ opacity: 0, y: 24 }}
                    animate={{ opacity: 1, y: 0 }}
                    exit={{ opacity: 0, y: -24 }}
                    transition={{ duration: 0.5, ease: EASE }}
                    className="inline-block"
                  >
                    &apos; <span className="text-juow-accent">{singer.name}</span> &apos;
                  </motion.span>
                </AnimatePresence>
              </h2>
              <h5 className="mt-3 font-[family-name:var(--font-anton)] text-2xl font-light text-juow-soft/80 md:text-4xl">Who is this artist?</h5>
              <hr className="my-7 border-juow-accent" />

              {singer.to ? (
                <SweepButton
                  as={Link}
                  to={singer.to}
                  className="flex h-auto w-full max-w-md items-center justify-center whitespace-nowrap border-2 border-juow-accent px-6 py-3 text-lg font-bold text-juow-soft transition-shadow duration-300 hover:shadow-[0_0_18px_4px_rgba(254,236,147,0.55)] md:text-2xl"
                >
                  <span className="inline-flex items-center justify-center gap-3">
                    VIEW PROFILE
                    <ArrowRight className="size-5 shrink-0 md:size-7" />
                  </span>
                </SweepButton>
              ) : (
                // This artist has no page yet (see data/recommendedArtists.js).
                <div
                  aria-disabled="true"
                  className="flex h-auto w-full max-w-md cursor-not-allowed items-center justify-center gap-3 whitespace-nowrap border-2 border-page-fg/15 px-6 py-3 text-lg font-bold text-juow-soft/40 md:text-2xl"
                >
                  PROFILE COMING SOON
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

        {/* #songs wraps the heading and the track list (header scroll-spy section). */}
        <div id="songs" className="scroll-mt-24">
          <div className="mt-16 md:mt-28">
            <SectionEyebrow n="02">Tracks</SectionEyebrow>
            <SplitHeading
              text="RECOMMENDED TRACKS"
              className="mt-4 font-[family-name:var(--font-anton)] text-[clamp(2.75rem,9vw,8rem)] uppercase leading-[0.92] tracking-tight text-juow-soft"
            />
          </div>

          <div className="mt-12 grid gap-10 lg:grid-cols-[minmax(0,5fr)_minmax(0,7fr)] lg:gap-16">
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
                        <span className="min-w-0 flex-1 truncate font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide md:text-4xl">{song.title}</span>
                        <ArrowUpRight className={cn('size-5 shrink-0 transition-all duration-300', active ? 'translate-x-0 opacity-100' : '-translate-x-2 opacity-0 group-hover:translate-x-0 group-hover:opacity-70')} />
                      </button>
                      {active && <motion.span layoutId="trackActive" className="absolute inset-x-0 -bottom-px h-[2px] bg-juow-accent" transition={{ type: 'spring', stiffness: 420, damping: 38 }} />}
                    </li>
                  );
                })}
              </ol>
            </Reveal>

            {/* Stage for the selected track */}
            <div className="lg:sticky lg:top-28 lg:self-start">
              <AnimatePresence mode="wait" initial={false}>
                <motion.div
                  key={track.title}
                  initial={{ opacity: 0, y: 24 }}
                  animate={{ opacity: 1, y: 0 }}
                  exit={{ opacity: 0, y: -16 }}
                  transition={{ duration: 0.45, ease: EASE }}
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
                      <h3 className="font-[family-name:var(--font-anton)] text-3xl uppercase tracking-wide text-juow-soft md:text-5xl">{track.title}</h3>
                      <p className="mt-3 max-w-xl text-base leading-relaxed text-page-fg/75 md:text-lg">{track.description}</p>
                    </div>
                    <span className="hidden shrink-0 font-[family-name:var(--font-anton)] text-6xl leading-none text-juow-accent/30 sm:block">{pad(trackIndex)}</span>
                  </div>
                </motion.div>
              </AnimatePresence>
            </div>
          </div>
        </div>

        {/* ------------------------------------------------------------ CONTACT */}
        <div className="mt-24 grid scroll-mt-24 gap-12 pb-16 md:mt-36 lg:grid-cols-[0.8fr_1.2fr] lg:gap-20" id="contact">
          <div>
            <SectionEyebrow n="03">Say hello</SectionEyebrow>
            <SplitHeading
              text="CONTACT"
              className="mt-4 font-[family-name:var(--font-anton)] text-[clamp(3.25rem,10vw,9rem)] uppercase leading-[0.9] tracking-tight text-juow-soft"
            />
            <Reveal delay={0.3} className="mt-6 hidden lg:block">
              <Vinyl className="size-48 opacity-90" />
            </Reveal>
          </div>

          <Reveal delay={0.1}>
            <form onSubmit={handleContactSubmit} className="max-w-3xl space-y-6">
              <div className="grid gap-6 md:grid-cols-2">
                <Input name="name" placeholder="Full name" required className={underlineField} />
                <Input type="email" name="email" placeholder="Email" required className={underlineField} />
              </div>

              <div>
                <Select
                  value={subject}
                  onChange={setSubject}
                  options={CONTACT_SUBJECTS}
                  placeholder="What's this about?"
                  buttonClassName="h-12 rounded-none border-0 border-b border-page-fg/25 px-0 text-base"
                />
              </div>

              <Textarea name="message" placeholder="Tell us more..." required rows={7} className={cn(underlineField, 'h-auto min-h-40 resize-y py-3')} />

              {!submitted ? (
                <SweepButton
                  as="button"
                  type="submit"
                  disabled={contactSubmitting}
                  className="border-2 border-juow-accent bg-black/60 px-8 py-3 text-xs font-bold uppercase tracking-widest text-white transition-shadow duration-300 hover:shadow-[0_0_18px_4px_rgba(254,236,147,0.55)] disabled:opacity-50"
                >
                  {contactSubmitting ? 'Sending…' : 'Submit'}
                </SweepButton>
              ) : (
                <p className="text-juow-accent">Thanks — I got it!</p>
              )}
              {contactError && <p className="text-sm text-red-400">{contactError}</p>}
            </form>
          </Reveal>
        </div>
      </main>

      <SiteFooter />
    </div>
  );
}
