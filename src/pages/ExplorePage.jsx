import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { AnimatePresence, motion } from 'motion/react';
import { ArrowUpRight, Globe2, Loader2, Pause, Play, Radio, Search, Users, X } from 'lucide-react';
import CountryGlobe from '@/components/CountryGlobe';
import SiteFooter from '@/components/SiteFooter';
import HomeInsights from '@/components/HomeInsights';
import Select from '@/components/admin/Select';
import AddToCollection from '@/components/collections/AddToCollection';
import { playableTracks } from '@/data/playableTracks';
import { ARTISTS_BY_SLUG } from '@/data/artists';
import { ALL_ARTISTS } from '@/data/recommendedArtists';
import { BUILTIN_COUNTRIES, findCountry } from '@/data/countries';
import { SONG_COUNTRY_ID, COUNTRY_NAMES_BY_ID } from '@/data/songCountries';
import { probeSongBySlug, usePublicSongsStore } from '@/lib/publicSongsCache';
import { usePublicArtistsStore } from '@/lib/publicArtistsCache';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { useAuth } from '@/context/AuthContext';
import useActiveParties from '@/hooks/useActiveParties';
import { handleImageError } from '@/lib/imageFallback';
import { cn } from '@/lib/utils';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const EASE = [0.22, 1, 0.36, 1];
const PAGE_SIZE = 12;
const SONG_SORTS = [
  ['featured', 'Featured'],
  ['title', 'Title A–Z'],
  ['artist', 'Artist A–Z'],
];

function useIsDesktop() {
  const query = '(min-width: 1024px)';
  const [match, setMatch] = useState(() => typeof window !== 'undefined' && window.matchMedia(query).matches);
  useEffect(() => {
    const mq = window.matchMedia(query);
    const on = (e) => setMatch(e.matches);
    mq.addEventListener('change', on);
    return () => mq.removeEventListener('change', on);
  }, []);
  return match;
}

function Reveal({ className, delay = 0, ...props }) {
  return (
    <motion.div
      initial={{ opacity: 0, y: 22 }}
      whileInView={{ opacity: 1, y: 0 }}
      viewport={{ once: true, amount: 0.15 }}
      transition={{ duration: 0.7, ease: EASE, delay }}
      className={className}
      {...props}
    />
  );
}

function FilterChip({ children, onClear }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-juow-accent/60 bg-juow-accent/10 py-1 pl-3 pr-1.5 text-xs text-juow-accent">
      {children}
      <button type="button" onClick={onClear} aria-label="Remove filter" className="grid size-4 place-items-center rounded-full hover:bg-juow-accent/20">
        <X className="size-3" />
      </button>
    </span>
  );
}

/** A song: cover with a play button, title/artist, country. The whole card opens
 * the lyrics page; the round button plays it in the global player instead. */
function SongCard({ song, countryName, playing, current, onPlay }) {
  const to = `/lyrics/${song.slug}`;
  return (
    <div className="group">
      <div className="relative aspect-square overflow-hidden rounded-[4px] bg-page-fg/10">
        <Link to={to} className="block size-full" aria-label={`${song.songTitle} lyrics`}>
          <img
            src={song.coverSrc}
            alt=""
            loading="lazy"
            onError={handleImageError}
            className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.05]"
          />
          <div className="pointer-events-none absolute inset-0 bg-gradient-to-t from-black/55 via-transparent to-transparent opacity-0 transition-opacity duration-300 group-hover:opacity-100" />
        </Link>
        {countryName && (
          <span className="pointer-events-none absolute left-2 top-2 rounded-[2px] bg-black/70 px-1.5 py-0.5 text-[0.62rem] font-semibold uppercase tracking-wider text-white backdrop-blur-sm">
            {countryName}
          </span>
        )}
        {song.audioSrc && (
          <div className="absolute right-2 top-2 opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover:opacity-100">
            <AddToCollection songs={[song]} buttonClassName="bg-black/65 text-white backdrop-blur-sm hover:bg-black/80" />
          </div>
        )}
        <button
          type="button"
          onClick={() => onPlay(song)}
          aria-label={playing ? `Pause ${song.songTitle}` : `Play ${song.songTitle}`}
          className={cn(
            'absolute bottom-2.5 right-2.5 grid size-11 place-items-center rounded-full bg-juow-accent text-black shadow-lg transition-all duration-300 hover:scale-105 active:scale-95',
            'translate-y-1 opacity-0 group-hover:translate-y-0 group-hover:opacity-100 focus-visible:translate-y-0 focus-visible:opacity-100',
            current && 'translate-y-0 opacity-100',
          )}
        >
          {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
        </button>
      </div>
      <Link to={to} className="block">
        <p className={cn('mt-2.5 truncate text-sm font-medium', current ? 'text-juow-accent' : 'text-juow-soft')}>{song.songTitle}</p>
        <p className="truncate text-xs text-juow-soft/50">{song.artistName}</p>
      </Link>
    </div>
  );
}

function ArtistTile({ artist, countryName }) {
  const body = (
    <div className="relative aspect-square overflow-hidden rounded-[4px] bg-page-fg/10">
      <img src={artist.img} alt="" loading="lazy" onError={handleImageError} className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.05]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/75 via-black/10 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-3">
        <h3 className="truncate font-[family-name:var(--font-anton)] text-xl tracking-wide text-white">{artist.name}</h3>
        <p className="truncate text-[0.7rem] uppercase tracking-wider text-white/70">{[artist.genre, countryName].filter(Boolean).join(' · ')}</p>
      </div>
      {!artist.to && <span className="absolute right-2 top-2 rounded-[2px] bg-black/70 px-1.5 py-0.5 text-[0.6rem] uppercase tracking-wider text-white/80">Soon</span>}
    </div>
  );
  return artist.to ? (
    <Link to={artist.to} className="group block">
      {body}
    </Link>
  ) : (
    <div className="group block cursor-default">{body}</div>
  );
}

function LiveRoom({ party, onJoin }) {
  return (
    <button
      type="button"
      onClick={() => onJoin(party.id)}
      className="group flex w-72 shrink-0 items-center gap-3 rounded-[4px] border border-page-fg/15 bg-page-fg/[0.04] p-3 text-left transition-colors hover:border-juow-accent"
    >
      <div className="relative shrink-0">
        <img src={party.song?.coverSrc} alt="" onError={handleImageError} className="size-14 rounded-[2px] object-cover" />
        <span className="absolute -right-1 -top-1 size-3 animate-pulse rounded-full bg-juow-accent ring-2 ring-page" />
      </div>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-juow-soft">{party.song?.songTitle}</p>
        <p className="truncate text-xs text-juow-soft/50">{party.song?.artistName}</p>
        <p className="mt-1 flex items-center gap-1 truncate text-[0.68rem] uppercase tracking-wider text-juow-accent">
          <Users className="size-3" /> {party.hostName || 'Host'}&apos;s room
        </p>
      </div>
      <ArrowUpRight className="size-4 shrink-0 text-juow-soft/40 transition-all group-hover:-translate-y-0.5 group-hover:translate-x-0.5 group-hover:text-juow-accent" />
    </button>
  );
}

export default function ExplorePage() {
  useDocumentTitle('Juowle | Explore');
  const navigate = useNavigate();
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const isDesktop = useIsDesktop();
  const searchRef = useRef(null);

  const q = params.get('q') ?? '';
  const countryId = params.get('country');
  const tab = params.get('tab') === 'artists' ? 'artists' : 'songs';
  const [sort, setSort] = useState('featured');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [globeOpen, setGlobeOpen] = useState(false);
  const [starting, setStarting] = useState(false);

  const setParam = (key, value) => {
    setParams(
      (prev) => {
        const next = new URLSearchParams(prev);
        if (value) next.set(key, value);
        else next.delete(key);
        return next;
      },
      { replace: true },
    );
    setVisible(PAGE_SIZE);
  };
  const clearAll = () => {
    setParams(tab === 'artists' ? { tab: 'artists' } : {}, { replace: true });
    setVisible(PAGE_SIZE);
  };

  // "/" jumps to the search box, like most search-first sites.
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== '/' || e.ctrlKey || e.metaKey || e.altKey) return;
      const t = e.target;
      if (t instanceof HTMLElement && (t.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName))) return;
      e.preventDefault();
      searchRef.current?.focus();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  // ---- data: built-in + admin songs / artists --------------------------------
  const adminSongs = usePublicSongsStore((s) => s.songs);
  const adminArtists = usePublicArtistsStore((s) => s.artists);
  const allTracks = useMemo(
    () => [...playableTracks, ...adminSongs.filter((a) => !playableTracks.some((t) => t.slug === a.slug))],
    [adminSongs],
  );

  const songs = useMemo(() => {
    const iso = (name) => (name ? (findCountry(BUILTIN_COUNTRIES, name)?.iso ?? null) : null);
    return allTracks.map((song) => {
      const id =
        SONG_COUNTRY_ID[song.slug] ??
        iso(ARTISTS_BY_SLUG[song.artistSlug]?.countryName ?? adminArtists.find((a) => a.slug === song.artistSlug)?.country);
      return { ...song, countryId: id ?? null };
    });
  }, [allTracks, adminArtists]);

  const artists = useMemo(() => {
    const iso = (name) => (name ? (findCountry(BUILTIN_COUNTRIES, name)?.iso ?? null) : null);
    const merged = [...ALL_ARTISTS];
    adminArtists.forEach((a) => {
      if (!merged.some((m) => m.to === a.to || m.name === a.name)) merged.push(a);
    });
    return merged.map((a) => {
      const slug = a.to?.split('/').pop();
      const countryName = ARTISTS_BY_SLUG[slug]?.countryName ?? a.country ?? '';
      return { ...a, countryId: iso(countryName), countryName };
    });
  }, [adminArtists]);

  // Countries that have anything to show, with how much.
  const countries = useMemo(() => {
    const map = new Map();
    const bump = (id, key) => {
      if (!id) return;
      const row = map.get(id) ?? { id, songs: 0, artists: 0 };
      row[key] += 1;
      map.set(id, row);
    };
    songs.forEach((s) => bump(s.countryId, 'songs'));
    artists.forEach((a) => bump(a.countryId, 'artists'));
    return [...map.values()].sort((a, b) => b.songs + b.artists - (a.songs + a.artists));
  }, [songs, artists]);
  const availableIds = useMemo(() => countries.map((c) => c.id), [countries]);
  const countryName = (id) => COUNTRY_NAMES_BY_ID[id] ?? id;

  // ---- filtering ---------------------------------------------------------------
  const needle = q.trim().toLowerCase();
  const filteredSongs = useMemo(() => {
    let list = songs.filter((s) => {
      if (countryId && s.countryId !== countryId) return false;
      if (!needle) return true;
      const country = s.countryId ? (COUNTRY_NAMES_BY_ID[s.countryId] ?? '') : '';
      return `${s.songTitle} ${s.artistName} ${country}`.toLowerCase().includes(needle);
    });
    if (sort === 'title') list = [...list].sort((a, b) => a.songTitle.localeCompare(b.songTitle));
    if (sort === 'artist') list = [...list].sort((a, b) => a.artistName.localeCompare(b.artistName));
    return list;
  }, [songs, countryId, needle, sort]);
  const filteredArtists = useMemo(
    () =>
      artists.filter((a) => {
        if (countryId && a.countryId !== countryId) return false;
        if (!needle) return true;
        return `${a.name} ${a.genre} ${a.countryName}`.toLowerCase().includes(needle);
      }),
    [artists, countryId, needle],
  );

  // Nothing matched? The index may predate a new song - read it by its slug instead.
  useEffect(() => {
    if (needle.length < 3 || filteredSongs.length > 0) return undefined;
    const timer = setTimeout(() => probeSongBySlug(needle).catch(() => {}), 500);
    return () => clearTimeout(timer);
  }, [needle, filteredSongs.length]);

  // ---- playback + rooms ----------------------------------------------------------
  const currentSlug = usePlayerStore((s) => s.currentSong?.slug);
  const isPlaying = usePlayerStore((s) => s.isPlaying);
  const playSong = usePlayerStore((s) => s.playSong);
  const togglePlay = usePlayerStore((s) => s.togglePlay);
  const onPlay = (song) => (song.slug === currentSlug ? togglePlay() : playSong(song, true));

  const liveParties = useActiveParties();
  const startParty = async () => {
    if (starting) return;
    setStarting(true);
    try {
      const { createParty } = await import('@/lib/party');
      const { currentSong, isPlaying: playing, currentTime } = usePlayerStore.getState();
      const id = await createParty({
        song: currentSong,
        isPlaying: playing,
        position: currentTime,
        hostName: user?.displayName || user?.email || 'Host',
      });
      navigate(`/party/${id}`);
    } catch {
      // Firestore unreachable - stay here; nothing to recover into.
    } finally {
      setStarting(false);
    }
  };

  const hasFilters = Boolean(needle || countryId);
  const list = tab === 'songs' ? filteredSongs : filteredArtists;
  const globeCard = (
    <div className="theme-fixed rounded-[4px] border border-white/10 bg-black p-4 text-white">
      <CountryGlobe availableIds={availableIds} selectedId={countryId} onSelectCountry={(c) => setParam('country', c.id === countryId ? '' : c.id)} />
      <p className="mt-1 flex items-center justify-center gap-2 text-[0.68rem] uppercase tracking-[0.2em] text-white/50">
        <span className={cn('size-1.5 rounded-full', countryId ? 'bg-juow-accent' : 'bg-white/30')} />
        {countryId ? countryName(countryId) : 'Drag to spin · click a lit country'}
      </p>
    </div>
  );

  return (
    <div className="min-h-screen bg-page text-juow-soft">
      <main className="mx-auto max-w-7xl px-4 pb-32 pt-28 sm:px-8">
        {/* ---------------------------------------------------------- header */}
        <header>
          <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="text-xs font-semibold uppercase tracking-[0.3em] text-juow-accent">
            Explore
          </motion.p>
          <motion.h1
            initial={{ opacity: 0, y: 24 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{ duration: 0.8, ease: EASE, delay: 0.05 }}
            className="mt-3 font-[family-name:var(--font-anton)] text-[clamp(2.75rem,8vw,6.5rem)] uppercase leading-[0.92] tracking-tight"
          >
            Find your next song
          </motion.h1>

          <motion.div initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.7, ease: EASE, delay: 0.15 }} className="relative mt-8 max-w-3xl">
            <Search className="pointer-events-none absolute left-5 top-1/2 size-5 -translate-y-1/2 text-juow-soft/40" />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setParam('q', e.target.value)}
              placeholder="Search songs, artists or countries"
              aria-label="Search"
              className="h-14 w-full rounded-[4px] border border-page-fg/20 bg-page-fg/[0.04] pl-14 pr-24 text-lg text-juow-soft outline-none transition-colors placeholder:text-juow-soft/35 focus:border-juow-accent"
            />
            {q ? (
              <button type="button" onClick={() => setParam('q', '')} aria-label="Clear search" className="absolute right-4 top-1/2 -translate-y-1/2 text-juow-soft/50 hover:text-juow-soft">
                <X className="size-5" />
              </button>
            ) : (
              <kbd className="absolute right-4 top-1/2 hidden -translate-y-1/2 rounded-[2px] border border-page-fg/20 px-2 py-0.5 font-mono text-xs text-juow-soft/40 sm:block">/</kbd>
            )}
          </motion.div>
          <p className="mt-3 text-sm text-juow-soft/45">
            Not in the catalogue?{' '}
            <Link to="/import" className="text-juow-accent underline underline-offset-4 hover:no-underline">
              Import a song from YouTube or Spotify
            </Link>
            .
          </p>
        </header>

        {/* ------------------------------------------------------- live rooms */}
        <Reveal className="mt-12">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <h2 className="flex items-center gap-2.5 font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide">
              <span className="relative flex size-2.5">
                <span className={cn('absolute inline-flex size-full rounded-full bg-juow-accent', liveParties.length > 0 && 'animate-ping opacity-60')} />
                <span className="relative inline-flex size-2.5 rounded-full bg-juow-accent" />
              </span>
              Live now
            </h2>
            <button
              type="button"
              onClick={startParty}
              disabled={starting}
              className="inline-flex h-10 items-center gap-2 rounded-[4px] border border-juow-accent px-4 text-xs font-semibold uppercase tracking-wider text-juow-accent transition-colors hover:bg-juow-accent hover:text-black disabled:opacity-50"
            >
              {starting ? <Loader2 className="size-4 animate-spin" /> : <Radio className="size-4" />} Start a listening party
            </button>
          </div>

          {liveParties.length === 0 ? (
            <p className="mt-4 rounded-[4px] border border-dashed border-page-fg/20 px-4 py-5 text-sm text-juow-soft/50">
              No rooms are live right now. Start one and share the link or QR code - everyone hears the same song at the same moment.
            </p>
          ) : (
            <div className="mt-4 flex gap-3 overflow-x-auto pb-2" style={{ scrollbarWidth: 'thin' }}>
              {liveParties.map((p) => (
                <LiveRoom key={p.id} party={p} onJoin={(id) => navigate(`/party/${id}`)} />
              ))}
            </div>
          )}
        </Reveal>

        {/* ------------------------------------------------------- explorer */}
        <div className="mt-14 grid gap-8 lg:grid-cols-[21rem_minmax(0,1fr)] lg:gap-12">
          {/* Left: where in the world */}
          <aside className="lg:sticky lg:top-24 lg:self-start">
            {isDesktop && globeCard}

            <div className="mt-0 lg:mt-5">
              <div className="flex items-center justify-between">
                <h2 className="text-[0.7rem] font-semibold uppercase tracking-[0.22em] text-juow-soft/50">Countries</h2>
                {!isDesktop && (
                  <button type="button" onClick={() => setGlobeOpen((o) => !o)} aria-expanded={globeOpen} className="inline-flex items-center gap-1.5 text-xs text-juow-soft/70 hover:text-juow-accent">
                    <Globe2 className="size-3.5" /> {globeOpen ? 'Hide globe' : 'Spin the globe'}
                  </button>
                )}
              </div>
              {!isDesktop && globeOpen && <div className="mt-3">{globeCard}</div>}

              {/* Chips on small screens, a counted list on desktop. */}
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:max-h-72 lg:flex-col lg:gap-0.5 lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0" style={{ scrollbarWidth: 'thin' }}>
                <button
                  type="button"
                  onClick={() => setParam('country', '')}
                  className={cn(
                    'flex shrink-0 items-center justify-between gap-3 rounded-full border px-3 py-1.5 text-sm transition-colors lg:rounded-[4px] lg:border-transparent lg:py-2',
                    !countryId ? 'border-juow-accent bg-juow-accent/10 text-juow-accent' : 'border-page-fg/15 text-juow-soft/75 hover:text-juow-accent lg:hover:bg-page-fg/5',
                  )}
                >
                  <span>All countries</span>
                  <span className="hidden font-mono text-xs opacity-60 lg:inline">{countries.length}</span>
                </button>
                {countries.map((c) => (
                  <button
                    key={c.id}
                    type="button"
                    onClick={() => setParam('country', c.id === countryId ? '' : c.id)}
                    className={cn(
                      'flex shrink-0 items-center justify-between gap-3 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm transition-colors lg:rounded-[4px] lg:border-transparent lg:py-2',
                      countryId === c.id ? 'border-juow-accent bg-juow-accent/10 text-juow-accent' : 'border-page-fg/15 text-juow-soft/75 hover:text-juow-accent lg:hover:bg-page-fg/5',
                    )}
                  >
                    <span>{countryName(c.id)}</span>
                    <span className="font-mono text-xs opacity-60">{c.songs + c.artists}</span>
                  </button>
                ))}
              </div>
            </div>
          </aside>

          {/* Right: results */}
          <section className="min-w-0">
            <div className="flex flex-wrap items-center justify-between gap-3 border-b border-page-fg/15">
              <div className="flex gap-6" role="tablist" aria-label="Result type">
                {[
                  ['songs', 'Songs', filteredSongs.length],
                  ['artists', 'Artists', filteredArtists.length],
                ].map(([id, label, count]) => (
                  <button
                    key={id}
                    type="button"
                    role="tab"
                    aria-selected={tab === id}
                    onClick={() => setParam('tab', id === 'artists' ? 'artists' : '')}
                    className={cn('relative pb-3 text-sm font-semibold uppercase tracking-wider transition-colors', tab === id ? 'text-juow-accent' : 'text-juow-soft/55 hover:text-juow-soft')}
                  >
                    {label} <span className="ml-1 font-mono text-xs opacity-60">{count}</span>
                    {tab === id && <motion.span layoutId="exploreTab" className="absolute inset-x-0 -bottom-px h-[2px] bg-juow-accent" />}
                  </button>
                ))}
              </div>
              {tab === 'songs' && (
                <div className="mb-2 flex items-center gap-2 text-xs text-juow-soft/50">
                  Sort
                  <Select value={sort} onChange={setSort} options={SONG_SORTS} className="w-36" aria-label="Sort songs" />
                </div>
              )}
            </div>

            {hasFilters && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {countryId && <FilterChip onClear={() => setParam('country', '')}>{countryName(countryId)}</FilterChip>}
                {needle && <FilterChip onClear={() => setParam('q', '')}>&ldquo;{q.trim()}&rdquo;</FilterChip>}
                <button type="button" onClick={clearAll} className="text-xs text-juow-soft/50 underline underline-offset-4 hover:text-juow-accent">
                  Clear all
                </button>
              </div>
            )}

            <AnimatePresence mode="wait" initial={false}>
              <motion.div
                key={`${tab}-${countryId}-${needle}-${sort}`}
                initial={{ opacity: 0, y: 14 }}
                animate={{ opacity: 1, y: 0 }}
                exit={{ opacity: 0 }}
                transition={{ duration: 0.3, ease: EASE }}
                className="mt-6"
              >
                {list.length === 0 ? (
                  <div className="rounded-[4px] border border-dashed border-page-fg/20 px-6 py-14 text-center">
                    <p className="font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide text-juow-soft/70">Nothing on this frequency</p>
                    <p className="mt-2 text-sm text-juow-soft/50">Try another spelling, a different country, or clear the filters.</p>
                    {hasFilters && (
                      <button type="button" onClick={clearAll} className="mt-5 rounded-[4px] border border-juow-accent px-4 py-2 text-xs font-semibold uppercase tracking-wider text-juow-accent hover:bg-juow-accent hover:text-black">
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : tab === 'songs' ? (
                  <div className="grid grid-cols-2 gap-x-4 gap-y-7 sm:grid-cols-3 xl:grid-cols-4">
                    {filteredSongs.slice(0, visible).map((song) => (
                      <SongCard
                        key={song.slug}
                        song={song}
                        countryName={song.countryId ? countryName(song.countryId) : ''}
                        current={song.slug === currentSlug}
                        playing={song.slug === currentSlug && isPlaying}
                        onPlay={onPlay}
                      />
                    ))}
                  </div>
                ) : (
                  <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-4">
                    {filteredArtists.slice(0, visible).map((a) => (
                      <ArtistTile key={a.name} artist={a} countryName={a.countryName} />
                    ))}
                  </div>
                )}
              </motion.div>
            </AnimatePresence>

            {list.length > visible && (
              <div className="mt-8 flex justify-center">
                <button type="button" onClick={() => setVisible((v) => v + PAGE_SIZE)} className="rounded-[4px] border border-page-fg/20 px-5 py-2 text-xs font-semibold uppercase tracking-wider text-juow-soft/75 transition-colors hover:border-juow-accent hover:text-juow-accent">
                  Show more ({list.length - visible})
                </button>
              </div>
            )}
          </section>
        </div>

        <HomeInsights className="mt-20 pb-8" />
      </main>

      <SiteFooter dark />
    </div>
  );
}
