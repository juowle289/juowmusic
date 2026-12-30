import { useEffect } from 'react';
import { Outlet, useLocation, useMatch } from 'react-router-dom';
import AppHeader from '@/components/AppHeader';
import GlobalAudioPlayer from '@/components/GlobalAudioPlayer';
import ScrollToTop from '@/components/ScrollToTop';
import useListeningTracker from '@/hooks/useListeningTracker';
import useHashScroll from '@/hooks/useHashScroll';
import { useAuth } from '@/context/AuthContext';
import { useTheme } from '@/components/ThemeProvider';
import GlassBackdrop from '@/components/GlassBackdrop';
import KeyboardShortcuts from '@/components/KeyboardShortcuts';
import { useFollowStore } from '@/stores/useFollowStore';
import { useLikesStore } from '@/stores/useLikesStore';
import { useCollectionsStore } from '@/lib/collectionsStore';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { getAdminPlayableTracks, usePublicSongsStore } from '@/lib/publicSongsCache';
import { usePublicArtistsStore } from '@/lib/publicArtistsCache';
import { healPublicIndex } from '@/lib/adminData';
import useIsAdmin from '@/hooks/useIsAdmin';
import { ARTIST_NAV, HOME_NAV, LYRIC_NAV } from '@/config/navigation';

function useHeaderConfig() {
  const homeMatch = useMatch('/');
  const lyricMatch = useMatch('/lyrics/:slug');
  const artistMatch = useMatch('/artist/:slug');
  const exploreMatch = useMatch('/explore');
  const importMatch = useMatch('/import');
  const profileMatch = useMatch('/profile');
  const { pathname } = useLocation();

  if (homeMatch) {
    return { variant: 'home', menuItems: HOME_NAV };
  }
  // heroId: the element whose scrolling out of view swaps the header from the
  // home-style menu to this page's own sections (see AppHeader).
  if (lyricMatch) {
    return { variant: 'section', menuItems: LYRIC_NAV, heroId: 'song-hero' };
  }
  if (artistMatch) {
    return { variant: 'section', menuItems: ARTIST_NAV, heroId: 'artist-hero' };
  }
  // Legal pages: same home-style menu as Profile/Explore.
  if (['/terms', '/privacy', '/cookies'].includes(pathname)) {
    return { variant: 'section', menuItems: [], homeMenu: true };
  }
  if (profileMatch) {
    // Profile has its own sidebar + header: no global header here.
    return null;
  }
  if (exploreMatch || importMatch) {
    // Like Profile: no sections of its own, so keep the home-style menu
    // (Artists / Tracks / Contact) next to Explore.
    return { variant: 'section', menuItems: [], homeMenu: true };
  }

  return null;
}

export default function AppLayout() {
  const headerConfig = useHeaderConfig();
  const { theme } = useTheme();
  // The party page has its own controls (host only); the floating player stays
  // mounted (it owns the <audio>) but hidden.
  const inParty = useLocation().pathname.startsWith('/party/');
  // Light/dark mode only re-skins Home, Explore and Profile; /lyrics and
  // /artist keep their own song/artist-colored header and footer.
  // Derived from the header config (Home = 'home' variant; Explore and Profile
  // = the pages with the home-style menu) - no extra route matching needed.
  const onProfile = Boolean(useMatch('/profile'));
  const themedRoute = onProfile || Boolean(headerConfig && (headerConfig.variant === 'home' || headerConfig.homeMenu));
  useListeningTracker();
  useHashScroll();

  // Keeps follows, likes and collections scoped to
  // whichever account is actually signed in right now (and empty while
  // signed out), across every page under this layout.
  const { user } = useAuth();
  const setFollowUser = useFollowStore((s) => s.setUser);
  const setLikesUser = useLikesStore((s) => s.setUser);
  const setCollectionsUser = useCollectionsStore((s) => s.setUser);
  // Once the public index has loaded, add the admin-created songs to the
  // player queue next to the built-in ones.
  const indexedSongs = usePublicSongsStore((s) => s.songs);
  const mergeIntoPlaylist = usePlayerStore((s) => s.mergeIntoPlaylist);
  useEffect(() => {
    // In a party the host's conductor owns the queue - don't append to it.
    if (!window.location.pathname.startsWith('/party/')) mergeIntoPlaylist(getAdminPlayableTracks());
  }, [indexedSongs, mergeIntoPlaylist]);
  useEffect(() => {
    setFollowUser(user?.uid ?? null);
    setLikesUser(user?.uid ?? null);
    setCollectionsUser(user?.uid ?? null);
  }, [user?.uid, setFollowUser, setLikesUser, setCollectionsUser]);

  // Preloads admin-created songs once per session so search can merge them
  // in alongside the static list right away (see src/data/songs.js).
  useEffect(() => {
    usePublicSongsStore.getState().loadAll();
    usePublicArtistsStore.getState().loadAll();
  }, []);

  // An admin opening the site repairs a stale search index (see healPublicIndex).
  const { isAdmin } = useIsAdmin();
  useEffect(() => {
    if (isAdmin) healPublicIndex().catch(() => {});
  }, [isAdmin]);

  return (
    <div className={themedRoute ? 'themed' : undefined}>
      {theme === 'default' && !inParty && <GlassBackdrop />}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:fixed focus:left-3 focus:top-3 focus:z-[300] focus:rounded-[2px] focus:bg-juow-accent focus:px-4 focus:py-2 focus:text-sm focus:font-medium focus:text-black"
      >
        Skip to content
      </a>
      {headerConfig && (
        <AppHeader
          variant={headerConfig.variant}
          menuItems={headerConfig.menuItems}
          heroId={headerConfig.heroId}
          homeMenu={headerConfig.homeMenu}
        />
      )}
      <div id="main-content" tabIndex={-1} className="outline-none">
        <Outlet />
      </div>
      <ScrollToTop />
      <KeyboardShortcuts />
      <div className={inParty ? "hidden" : "contents"}>
        <GlobalAudioPlayer />
      </div>
    </div>
  );
}
