import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import { motion } from 'motion/react';
import { ArrowUpRight, Loader2, Pause, Play, Radio, Search, Users, X } from 'lucide-react';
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

// Controls that only appear on hover with a mouse must stay visible on touch screens.
const SHOW_ON_HOVER =
  'opacity-0 transition-opacity duration-200 focus-within:opacity-100 group-hover:opacity-100 [@media(hover:none)]:opacity-100';

function FilterChip({ children, onClear }) {
  return (
    <span className="inline-flex items-center gap-1.5 rounded-full border border-page-fg/20 py-1 pl-3 pr-1.5 text-sm text-juow-soft">
      {children}
      <button type="button" onClick={onClear} aria-label="Remove filter" className="grid size-5 place-items-center rounded-full text-juow-soft/60 hover:bg-page-fg/10 hover:text-juow-soft">
        <X className="size-3.5" />
      </button>
    </span>
  );
}

/** A song: cover, title, artist. The card opens the lyrics page; the round button plays it in
 * the global player instead (always visible - touch screens have no hover). */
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
            className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]"
          />
        </Link>
        {song.audioSrc && (
          <div className={cn('absolute left-2 top-2', SHOW_ON_HOVER)}>
            <AddToCollection songs={[song]} buttonClassName="bg-black/65 text-white backdrop-blur-sm hover:bg-black/80" />
          </div>
        )}
        <button
          type="button"
          onClick={() => onPlay(song)}
          aria-label={playing ? `Pause ${song.songTitle}` : `Play ${song.songTitle}`}
          className={cn(
            'absolute bottom-2 right-2 grid size-10 place-items-center rounded-full bg-juow-accent text-black shadow-md transition-transform duration-200 hover:scale-105 active:scale-95',
            current && 'ring-2 ring-white/80',
          )}
        >
          {playing ? <Pause className="size-4 fill-current" /> : <Play className="ml-0.5 size-4 fill-current" />}
        </button>
      </div>
      <Link to={to} className="mt-3 block">
        <p className={cn('truncate text-base font-medium', current ? 'text-juow-accent' : 'text-juow-soft')}>{song.songTitle}</p>
        <p className="truncate text-sm text-juow-soft/55">{[song.artistName, countryName].filter(Boolean).join(' · ')}</p>
      </Link>
    </div>
  );
}

function ArtistTile({ artist, countryName }) {
  const body = (
    <div className="relative aspect-square overflow-hidden rounded-[4px] bg-black">
      <img src={artist.img} alt="" loading="lazy" onError={handleImageError} className="size-full object-cover transition-transform duration-500 group-hover:scale-[1.03]" />
      <div className="absolute inset-0 bg-gradient-to-t from-black/80 via-black/10 to-transparent" />
      <div className="absolute inset-x-0 bottom-0 p-3">
        <h3 className="truncate font-[family-name:var(--font-anton)] text-lg tracking-wide text-white sm:text-xl">{artist.name}</h3>
        <p className="truncate text-xs text-white/70">{[artist.genre, countryName].filter(Boolean).join(' · ')}</p>
      </div>
      {!artist.to && <span className="absolute right-2 top-2 rounded-[2px] bg-black/70 px-1.5 py-0.5 text-[0.65rem] uppercase tracking-wider text-white/80">Soon</span>}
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
      className="group flex w-72 shrink-0 items-center gap-3 rounded-[4px] border border-page-fg/15 p-3 text-left transition-colors hover:border-juow-accent"
    >
      <img src={party.song?.coverSrc} alt="" onError={handleImageError} className="size-14 shrink-0 rounded-[2px] object-cover" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-medium text-juow-soft">{party.song?.songTitle}</p>
        <p className="truncate text-xs text-juow-soft/55">{party.song?.artistName}</p>
        <p className="mt-1 flex items-center gap-1 truncate text-xs text-juow-accent">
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
  const searchRef = useRef(null);

  const q = params.get('q') ?? '';
  const countryId = params.get('country');
  const tab = params.get('tab') === 'artists' ? 'artists' : 'songs';
  const [sort, setSort] = useState('featured');
  const [visible, setVisible] = useState(PAGE_SIZE);
  const [countryView, setCountryView] = useState('list'); // 'list' | 'globe'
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

  const countryRow = (active) =>
    cn(
      'flex shrink-0 items-center justify-between gap-4 whitespace-nowrap rounded-full border px-3.5 py-1.5 text-sm transition-colors lg:rounded-[4px] lg:border-transparent lg:py-2',
      active ? 'border-juow-accent bg-juow-accent/10 text-juow-accent' : 'border-page-fg/15 text-juow-soft/75 hover:text-juow-accent lg:hover:bg-page-fg/5',
    );

  return (
    <div className="min-h-dvh bg-page text-juow-soft">
      <main className="mx-auto max-w-7xl px-4 pb-32 pt-28 sm:px-8">
        {/* ---------------------------------------------------------- header */}
        <header className="flex flex-wrap items-end justify-between gap-x-8 gap-y-5">
          <div>
            <h1 className="font-[family-name:var(--font-anton)] text-[clamp(2.5rem,5vw,4rem)] uppercase leading-none tracking-tight">Explore</h1>
            <p className="mt-3 max-w-xl text-base text-juow-soft/60">Search the catalogue, browse by country, or listen together in a live room.</p>
          </div>
          <button
            type="button"
            onClick={startParty}
            disabled={starting}
            className="inline-flex h-11 items-center gap-2 rounded-[4px] border border-juow-accent px-5 text-sm font-medium text-juow-accent transition-colors hover:bg-juow-accent hover:text-black disabled:opacity-50"
          >
            {starting ? <Loader2 className="size-4 animate-spin" /> : <Radio className="size-4" />} Start a listening party
          </button>
        </header>

        {/* ----------------------------------------------------------- search */}
        <div className="mt-8 max-w-2xl">
          <div className="relative">
            <Search className="pointer-events-none absolute left-4 top-1/2 size-5 -translate-y-1/2 text-juow-soft/40" />
            <input
              ref={searchRef}
              value={q}
              onChange={(e) => setParam('q', e.target.value)}
              placeholder="Search songs, artists or countries"
              aria-label="Search"
              className="h-12 w-full rounded-[4px] border border-page-fg/20 bg-page-fg/[0.04] pl-12 pr-12 text-base text-juow-soft outline-none transition-colors placeholder:text-juow-soft/40 focus:border-juow-accent"
            />
            {q ? (
              <button type="button" onClick={() => setParam('q', '')} aria-label="Clear search" className="absolute right-3 top-1/2 grid size-8 -translate-y-1/2 place-items-center rounded-full text-juow-soft/50 hover:text-juow-soft">
                <X className="size-4" />
              </button>
            ) : (
              <kbd className="absolute right-3 top-1/2 hidden -translate-y-1/2 rounded-[2px] border border-page-fg/20 px-1.5 py-0.5 text-xs text-juow-soft/40 sm:block">/</kbd>
            )}
          </div>
          <p className="mt-3 text-sm text-juow-soft/50">
            Not in the catalogue?{' '}
            <Link to="/import" className="text-juow-accent underline underline-offset-4 hover:no-underline">
              Import a song from YouTube or Spotify
            </Link>
            .
          </p>
        </div>

        {/* ------------------------------------------------------- live rooms
            Only shown while at least one room is live. */}
        {liveParties.length > 0 && (
          <section className="mt-10" aria-label="Live rooms">
            <h2 className="flex items-center gap-2.5 text-base font-semibold">
              <span className="relative flex size-2.5">
                <span className="absolute inline-flex size-full animate-ping rounded-full bg-juow-accent opacity-60" />
                <span className="relative inline-flex size-2.5 rounded-full bg-juow-accent" />
              </span>
              Live now
              <span className="font-normal text-juow-soft/50">
                {liveParties.length} {liveParties.length === 1 ? 'room' : 'rooms'}
              </span>
            </h2>
            <div className="mt-3 flex gap-3 overflow-x-auto pb-2" style={{ scrollbarWidth: 'thin' }}>
              {liveParties.map((p) => (
                <LiveRoom key={p.id} party={p} onJoin={(id) => navigate(`/party/${id}`)} />
              ))}
            </div>
          </section>
        )}

        {/* ------------------------------------------------------- explorer */}
        <div className="mt-12 grid gap-8 lg:grid-cols-[15rem_minmax(0,1fr)] lg:gap-12">
          {/* Filter: country */}
          <aside className="lg:sticky lg:top-24 lg:self-start">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-sm font-semibold text-juow-soft">Country</h2>
              <div role="radiogroup" aria-label="Country view" className="flex rounded-[4px] border border-page-fg/20 p-0.5 text-xs">
                {[
                  ['list', 'List'],
                  ['globe', 'Globe'],
                ].map(([id, label]) => (
                  <button
                    key={id}
                    type="button"
                    role="radio"
                    aria-checked={countryView === id}
                    onClick={() => setCountryView(id)}
                    className={cn('rounded-[2px] px-2.5 py-1 transition-colors', countryView === id ? 'bg-juow-accent text-black' : 'text-juow-soft/70 hover:text-juow-soft')}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {countryView === 'globe' ? (
              // Only mounted when asked for: the globe is the heaviest thing on this page.
              <div className="theme-fixed mt-3 rounded-[4px] border border-white/10 bg-black p-3 text-white">
                <CountryGlobe availableIds={availableIds} selectedId={countryId} onSelectCountry={(c) => setParam('country', c.id === countryId ? '' : c.id)} />
                <p className="mt-1 text-center text-xs text-white/55">{countryId ? countryName(countryId) : 'Drag to spin, click a lit country'}</p>
              </div>
            ) : (
              // Chips in a row on small screens, a counted list on desktop.
              <div className="mt-3 flex gap-2 overflow-x-auto pb-1 lg:max-h-[28rem] lg:flex-col lg:gap-0.5 lg:overflow-y-auto lg:overflow-x-hidden lg:pb-0" style={{ scrollbarWidth: 'thin' }}>
                <button type="button" onClick={() => setParam('country', '')} className={countryRow(!countryId)}>
                  <span>All countries</span>
                  <span className="hidden text-xs tabular-nums opacity-60 lg:inline">{countries.length}</span>
                </button>
                {countries.map((c) => (
                  <button key={c.id} type="button" onClick={() => setParam('country', c.id === countryId ? '' : c.id)} className={countryRow(countryId === c.id)}>
                    <span>{countryName(c.id)}</span>
                    <span className="text-xs tabular-nums opacity-60">{c.songs + c.artists}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>

          {/* Results */}
          <section className="min-w-0">
            {/* Tabs fill the width on a phone (44px touch targets); the sort control drops below them there
                instead of wrapping inside the bordered row and detaching the underline. */}
            <div className="flex items-end justify-between gap-3 border-b border-page-fg/15">
              <div className="flex w-full sm:w-auto sm:gap-6" role="tablist" aria-label="Result type">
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
                    className={cn('relative min-h-11 flex-1 whitespace-nowrap px-2 pb-3 pt-2 text-center text-base font-medium transition-colors sm:flex-none sm:px-0', tab === id ? 'text-juow-accent' : 'text-juow-soft/60 hover:text-juow-soft')}
                  >
                    {label} <span className="ml-1 text-sm tabular-nums opacity-60">{count}</span>
                    {tab === id && <motion.span layoutId="exploreTab" className="absolute inset-x-0 -bottom-px h-[2px] bg-juow-accent" />}
                  </button>
                ))}
              </div>
              {tab === 'songs' && (
                <div className="mb-2 hidden shrink-0 items-center gap-2 text-sm text-juow-soft/55 sm:flex">
                  Sort by
                  <Select value={sort} onChange={setSort} options={SONG_SORTS} className="w-36" aria-label="Sort songs" />
                </div>
              )}
            </div>
            {tab === 'songs' && (
              <div className="mt-3 flex items-center justify-end gap-2 text-sm text-juow-soft/55 sm:hidden">
                Sort by
                <Select value={sort} onChange={setSort} options={SONG_SORTS} className="w-40" aria-label="Sort songs" />
              </div>
            )}

            {hasFilters && (
              <div className="mt-4 flex flex-wrap items-center gap-2">
                {countryId && <FilterChip onClear={() => setParam('country', '')}>{countryName(countryId)}</FilterChip>}
                {needle && <FilterChip onClear={() => setParam('q', '')}>&ldquo;{q.trim()}&rdquo;</FilterChip>}
                <button type="button" onClick={clearAll} className="text-sm text-juow-soft/55 underline underline-offset-4 hover:text-juow-accent">
                  Clear all
                </button>
              </div>
            )}

            {/* Enter-only fade, keyed on tab + country (not on every keystroke): an exit animation
                would empty the list for a moment, collapsing the page height and making the scroll
                position jump. */}
            <motion.div
              key={`${tab}-${countryId}`}
              initial={{ opacity: 0 }}
              animate={{ opacity: 1 }}
              transition={{ duration: 0.2, ease: EASE }}
              className="mt-6"
            >
                {list.length === 0 ? (
                  <div className="rounded-[4px] border border-dashed border-page-fg/20 px-6 py-14 text-center">
                    <p className="text-lg font-medium text-juow-soft">No {tab} found</p>
                    <p className="mt-2 text-sm text-juow-soft/55">Check the spelling, pick another country or clear the filters.</p>
                    {hasFilters && (
                      <button type="button" onClick={clearAll} className="mt-5 rounded-[4px] border border-juow-accent px-4 py-2 text-sm font-medium text-juow-accent hover:bg-juow-accent hover:text-black">
                        Clear filters
                      </button>
                    )}
                  </div>
                ) : tab === 'songs' ? (
                  <div className="grid grid-cols-2 gap-x-3 gap-y-7 sm:grid-cols-3 sm:gap-x-4 sm:gap-y-8 xl:grid-cols-4">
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
                  <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 sm:gap-4 xl:grid-cols-4">
                    {filteredArtists.slice(0, visible).map((a) => (
                      <ArtistTile key={a.name} artist={a} countryName={a.countryName} />
                    ))}
                  </div>
                )}
            </motion.div>

            {list.length > visible && (
              <div className="mt-10 flex flex-col items-center gap-3">
                <p className="text-sm text-juow-soft/55">
                  Showing {visible} of {list.length}
                </p>
                <button type="button" onClick={() => setVisible((v) => v + PAGE_SIZE)} className="rounded-[4px] border border-page-fg/25 px-6 py-2.5 text-sm font-medium text-juow-soft transition-colors hover:border-juow-accent hover:text-juow-accent">
                  Show more
                </button>
              </div>
            )}
          </section>
        </div>

        <HomeInsights className="mt-24 pb-8" />
      </main>

      <SiteFooter dark />
    </div>
  );
}
