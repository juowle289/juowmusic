import { useEffect, useRef, useState } from "react";
import { Link, useLocation, useMatch } from "react-router-dom";
import { AnimatePresence, motion } from "motion/react";
import { Droplet, Keyboard, LogOut, Menu, Moon, Settings, Sun, User, X } from "lucide-react";
import { SHOW_SHORTCUTS_EVENT } from "@/lib/shortcuts";
import SearchBox from "@/components/SearchBox";
import { cn } from "@/lib/utils";
import {
  useEffHeader,
  useHeroPassed,
  useScrollSpy,
} from "@/hooks/useHeaderScroll";
import { HOME_NAV } from "@/config/navigation";
import { useAuth } from "@/context/AuthContext";
import { useAuthModal } from "@/context/AuthModalContext";
import { useTheme } from "@/components/ThemeProvider";
import { handleImageError } from '@/lib/imageFallback';
import { useHeaderThemeStore } from "@/stores/useHeaderThemeStore";

/**
 * @param {'home' | 'section'} variant
 * @param {{ href: string, label: string, id: string }[]} [menuItems]
 * @param {string} [heroId] - id of the page's hero block. While it is on screen the
 *   header shows the home-style menu; once it has scrolled away it shows `menuItems`.
 * @param {boolean} [homeMenu] - always show the home-style menu (pages with no sections).
 */
/** True once the page has been scrolled more than `px` pixels. */
function useScrolledPast(px) {
  const [past, setPast] = useState(false);
  useEffect(() => {
    const onScroll = () => setPast(window.scrollY > px);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, [px]);
  return past;
}

const THEME_OPTIONS = [
  ["light", "Light", Sun],
  ["dark", "Dark", Moon],
  ["default", "Default", Droplet],
];

/** Light / Dark / Default (frosted glass) picker - Ctrl+M cycles through them. */
function ThemeSwitch({ theme, onChange }) {
  return (
    <div className="px-3 py-2.5">
      <p className="mb-1.5 flex items-center justify-between text-[0.65rem] font-semibold uppercase tracking-[0.14em] text-juow-soft/60">
        Theme <span className="normal-case tracking-normal">Ctrl + M</span>
      </p>
      <div role="radiogroup" aria-label="Theme" className="grid grid-cols-3 gap-1">
        {THEME_OPTIONS.map(([id, label, Icon]) => (
          <button
            key={id}
            type="button"
            role="radio"
            aria-checked={theme === id}
            onClick={() => onChange(id)}
            className={cn(
              "flex flex-col items-center gap-0.5 rounded-[2px] border px-1 py-1.5 text-[0.68rem] font-medium transition-colors",
              theme === id
                ? "border-juow-accent bg-juow-accent text-black"
                : "border-juow-soft/20 text-juow-soft hover:border-juow-accent hover:text-juow-accent",
            )}
          >
            <Icon className="size-4" />
            {label}
          </button>
        ))}
      </div>
    </div>
  );
}

export default function AppHeader({ variant = "home", menuItems = [], heroId = null, homeMenu = false }) {
  const [mobileOpen, setMobileOpen] = useState(false);
  const [accountOpen, setAccountOpen] = useState(false);
  const accountRef = useRef(null);
  const scrolled = useEffHeader();
  const pastAvatar = useScrolledPast(160);
  const sectionIds = menuItems.map((item) => item.id);
  const sectionActive = useScrollSpy(sectionIds);
  const { user, logout } = useAuth();
  const { openAuth } = useAuthModal();
  const displayName = user?.displayName || user?.email;
  const exploreActive = useMatch('/explore');
  const lyricMatch = useMatch('/lyrics/:slug');
  const artistMatch = useMatch('/artist/:slug');
  const profileMatch = useMatch('/profile');
  const { theme, setTheme } = useTheme();
  const glass = theme === "default";
  const { pathname } = useLocation();

  useEffect(() => {
    if (!accountOpen) return undefined;
    const onPointerDown = (event) => {
      if (accountRef.current && !accountRef.current.contains(event.target))
        setAccountOpen(false);
    };
    document.addEventListener("pointerdown", onPointerDown);
    return () => document.removeEventListener("pointerdown", onPointerDown);
  }, [accountOpen]);

  // Drawer open: freeze the page behind it (iOS otherwise scrolls the page under the finger),
  // and shut it whenever the route changes.
  useEffect(() => {
    if (!mobileOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [mobileOpen]);
  useEffect(() => {
    setMobileOpen(false);
  }, [pathname]);

  const isHome = variant === "home";
  const isLyric = Boolean(lyricMatch);
  const isArtist = Boolean(artistMatch);
  // Lyric + artist pages: the header starts out with the home-page menu, then
  // swaps to the page's own sections (no Explore) once the hero has scrolled
  // out of view, and swaps back when it's visible again.
  const hasHeroMenu = Boolean(heroId);
  const heroPassed = useHeroPassed(heroId, hasHeroMenu, pathname);
  const showSectionMenu = hasHeroMenu && heroPassed;
  const showExplore = !showSectionMenu;
  // Showing the home-style menu on a page other than "/": no scroll-spy highlight.
  const homeStyleMenu = homeMenu || (hasHeroMenu && !heroPassed);
  const activeId = homeStyleMenu ? null : sectionActive;

  let navItems;
  if (isHome) navItems = HOME_NAV;
  else if (homeStyleMenu)
    // Those sections live on the home page, so link there (the in-page
    // #anchors only exist on "/").
    navItems = HOME_NAV.map((item) => ({ ...item, href: `/${item.href}`, route: true }));
  else navItems = menuItems;
  const menuKey = showSectionMenu ? "sections" : "default";

  // Lyric page: flat dominant-color background (published by LyricPage) with
  // black/white text picked from its brightness. The two CSS variables re-point
  // the site's soft/accent tokens for everything inside the header, so links,
  // underline, search bar etc. follow without touching each class. Panels that
  // keep their own black background re-set the tokens (see HEADER_PANEL_TOKENS).
  const headerTheme = useHeaderThemeStore((s) => s.theme);
  // Default (glass) mode ignores the song/artist color: the header is frosted glass everywhere.
  const themed = !glass && (isLyric || isArtist) && headerTheme ? headerTheme : null;

  // Light/dark mode only re-skins Home, Explore and Profile. Elsewhere (and
  // over the Home hero photo, before the page is scrolled) the header keeps
  // its dark look, so the dropdowns stay dark too.
  const themedRoute = isHome || Boolean(exploreActive) || Boolean(profileMatch);
  const fixedLook = !themedRoute || (isHome && !scrolled);
  const panelClass = glass
    ? "border-white/25 bg-[#26241f]/70 backdrop-blur-2xl [--color-juow-soft:#f5f5fc] [--color-juow-accent:#feec93] [--page-fg:#fff]"
    : fixedLook
      ? "border-white/10 bg-black [--color-juow-soft:#f5f5fc] [--color-juow-accent:#feec93] [--page-fg:#fff]"
      : "border-page-fg/10 bg-page";
  // /artist: transparent over the hero at first; the avatar color fills the
  // header only after scrolling down to about the avatar. (/lyrics keeps its
  // color from the start - its hero is a flat color of its own.)
  const themedFilled = themed && (!isArtist || pastAvatar);
  const headerStyle = themed
    ? {
        "--color-juow-soft": themed.isLight ? "#111111" : "#f5f5fc",
        "--color-juow-accent": themed.isLight ? "#000000" : "#feec93",
        "--juow-on-soft": themed.bg,
      }
    : undefined;
  const layerStyle = themed ? { backgroundColor: themedFilled ? themed.bg : "transparent" } : undefined;

  return (
    <header
      className={cn(
        "fixed inset-x-0 top-0 z-[102] flex h-[calc(3.5rem+env(safe-area-inset-top))] items-center justify-between pl-[max(1rem,env(safe-area-inset-left))] pr-[max(1rem,env(safe-area-inset-right))] pt-[env(safe-area-inset-top)] text-juow-soft transition-colors duration-300 sm:h-[calc(4.3rem+env(safe-area-inset-top))] sm:pl-[max(1.75rem,env(safe-area-inset-left))] sm:pr-[max(1.75rem,env(safe-area-inset-right))]",
        themedRoute && fixedLook && "theme-fixed",
      )}
      style={headerStyle}
    >
      {/* The background + blur sit on their own layer: backdrop-filter on the header itself would
          make it the containing block of the fixed drawer below, shrinking the drawer to the
          header's height as soon as the page is scrolled. */}
      <div
        aria-hidden
        style={layerStyle}
        className={cn(
          "pointer-events-none absolute inset-0 -z-10 transition-colors duration-300",
          themed
            ? "border-b border-transparent"
            : scrolled
              ? "border-b border-page-fg/10 bg-page/80 backdrop-blur-md [html.glass_&]:border-white/15 [html.glass_&]:bg-white/[0.14] [html.glass_&]:backdrop-blur-2xl"
              : "border-b border-transparent bg-transparent",
        )}
      />
      <div className="flex min-w-0 items-center gap-6 lg:gap-10">
        <Link to="/" className="shrink-0">
          <img
            src="https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com/images/logo-juowmusic.png" width={1254} height={1254}
            alt="Juowle logo"
            className="h-9 w-auto sm:h-12" onError={handleImageError} />
        </Link>

        <AnimatePresence mode="wait" initial={false}>
          <motion.nav
            key={menuKey}
            initial={{ opacity: 0, y: -6 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0, y: 6 }}
            transition={{ duration: 0.18, ease: "easeOut" }}
            className="hidden items-center gap-5 lg:flex"
          >
            {showExplore && (
              <Link
                to="/explore"
                className={cn("nav-link-underline text-base", exploreActive && "active text-juow-accent")}
              >
                Explore
              </Link>
            )}
            {navItems.map((item) => {
              const cls = cn(
                "nav-link-underline text-base",
                activeId === item.id && "active text-juow-accent",
              );
              return item.route ? (
                <Link key={item.href} to={item.href} className={cls}>
                  {item.label}
                </Link>
              ) : (
                <a key={item.href} href={item.href} className={cls}>
                  {item.label}
                </a>
              );
            })}
          </motion.nav>
        </AnimatePresence>
      </div>

      <div className="flex items-center gap-3 sm:gap-4">
        <SearchBox fixedLook={fixedLook} />

        {user ? (
          <div ref={accountRef} className="relative hidden md:block">
            <button
              type="button"
              onClick={() => setAccountOpen((v) => !v)}
              className="inline-flex items-center gap-2 rounded-[2px] py-1 pl-1.5 pr-3 text-sm transition-colors hover:text-juow-accent"
            >
              <span className="grid size-6 place-items-center rounded-full bg-juow-soft text-[color:var(--juow-on-soft,#000)]">
                <User className="size-3.5" />
              </span>
              {displayName}
            </button>

            <AnimatePresence>
              {accountOpen && (
                <motion.div
                  initial={{ opacity: 0, y: -8, scale: 0.97 }}
                  animate={{ opacity: 1, y: 0, scale: 1 }}
                  exit={{ opacity: 0, y: -8, scale: 0.97 }}
                  transition={{ duration: 0.18, ease: "easeOut" }}
                  style={{ transformOrigin: "top right" }}
                  className={cn("absolute right-0 top-[calc(100%+0.6rem)] w-48 overflow-hidden rounded-[2px] border shadow-2xl", panelClass)}
                >
                  <Link
                    to="/profile"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2 px-4 py-3 text-sm text-juow-soft transition-colors hover:bg-juow-accent hover:text-black"
                  >
                    <User className="size-4" /> Profile
                  </Link>
                  <Link
                    to="/profile?tab=settings"
                    onClick={() => setAccountOpen(false)}
                    className="flex items-center gap-2 px-4 py-3 text-sm text-juow-soft transition-colors hover:bg-juow-accent hover:text-black"
                  >
                    <Settings className="size-4" /> Settings
                  </Link>
                  <button
                    type="button"
                    onClick={() => {
                      setAccountOpen(false);
                      window.dispatchEvent(new CustomEvent(SHOW_SHORTCUTS_EVENT));
                    }}
                    className="flex w-full items-center gap-2 px-4 py-3 text-left text-sm text-juow-soft transition-colors hover:bg-juow-accent hover:text-black"
                  >
                    <Keyboard className="size-4" /> Keyboard shortcuts
                  </button>
                  <ThemeSwitch theme={theme} onChange={setTheme} />
                  <button
                    type="button"
                    onClick={async () => {
                      await logout();
                      setAccountOpen(false);
                    }}
                    className="flex w-full items-center gap-2 border-t border-page-fg/10 px-4 py-3 text-left text-sm text-red-500 transition-colors hover:bg-red-500 hover:text-white"
                  >
                    <LogOut className="size-4" /> Log out
                  </button>
                </motion.div>
              )}
            </AnimatePresence>
          </div>
        ) : (
          <>
            <button
              type="button"
              onClick={() => openAuth("signup")}
              className="hidden rounded-[2px] border border-juow-soft px-3 py-1.5 text-sm transition-colors hover:border-juow-accent hover:text-juow-accent md:inline-flex"
            >
              Sign Up
            </button>
            <button
              type="button"
              onClick={() => openAuth("login")}
              className="hidden rounded-[2px] border border-juow-soft bg-juow-soft px-3 py-1.5 text-sm text-[color:var(--juow-on-soft,#000)] transition-opacity hover:opacity-90 md:inline-flex"
            >
              Log In
            </button>
          </>
        )}

        <button
          type="button"
          className="relative z-[102] inline-flex size-11 items-center justify-center rounded-[2px] text-juow-soft lg:hidden"
          onClick={() => setMobileOpen((v) => !v)}
          aria-label={mobileOpen ? "Close menu" : "Open menu"}
        >
          {mobileOpen ? (
            <X className={cn("size-6", mobileOpen && "text-juow-accent")} />
          ) : (
            <Menu className="size-6" />
          )}
        </button>
      </div>

      <div
        inert={!mobileOpen || undefined}
        className={cn(
          "fixed right-0 top-0 z-[101] flex h-dvh w-[80%] max-w-xs flex-col overflow-y-auto overscroll-contain px-6 pb-[max(2rem,env(safe-area-inset-bottom))] pt-[calc(5rem+env(safe-area-inset-top))] shadow-2xl transition-transform duration-300 lg:hidden",
          panelClass,
          mobileOpen ? "translate-x-0" : "translate-x-full",
        )}
      >
        <nav className="flex flex-col gap-4">
          {showExplore && (
            <Link
              to="/explore"
              className={cn("text-lg text-juow-soft hover:text-juow-accent", exploreActive && "text-juow-accent")}
              onClick={() => setMobileOpen(false)}
            >
              Explore
            </Link>
          )}
          {navItems.map((item) => {
            const cls = cn(
              "text-lg text-juow-soft hover:text-juow-accent",
              activeId === item.id && "text-juow-accent",
            );
            return item.route ? (
              <Link key={item.href} to={item.href} className={cls} onClick={() => setMobileOpen(false)}>
                {item.label}
              </Link>
            ) : (
              <a key={item.href} href={item.href} className={cls} onClick={() => setMobileOpen(false)}>
                {item.label}
              </a>
            );
          })}
        </nav>

        <div className="mt-8 space-y-4 border-t border-page-fg/10 pt-6">
          {user ? (
            <>
              <Link
                to="/profile"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 text-lg text-juow-soft hover:text-juow-accent"
              >
                <User className="size-4" /> Profile
              </Link>
              <Link
                to="/profile?tab=settings"
                onClick={() => setMobileOpen(false)}
                className="flex items-center gap-2 text-lg text-juow-soft hover:text-juow-accent"
              >
                <Settings className="size-4" /> Settings
              </Link>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  window.dispatchEvent(new CustomEvent(SHOW_SHORTCUTS_EVENT));
                }}
                className="flex items-center gap-2 text-lg text-juow-soft hover:text-juow-accent"
              >
                <Keyboard className="size-4" /> Keyboard shortcuts
              </button>
              <ThemeSwitch theme={theme} onChange={setTheme} />
              <button
                type="button"
                onClick={async () => {
                  await logout();
                  setMobileOpen(false);
                }}
                className="flex items-center gap-2 text-red-500 hover:text-red-400"
              >
                <LogOut className="size-4" /> Log out ({displayName})
              </button>
            </>
          ) : (
            <div className="flex gap-3">
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openAuth("signup");
                }}
                className="rounded-[2px] border border-juow-soft px-3 py-1.5 text-sm text-juow-soft hover:border-juow-accent hover:text-juow-accent"
              >
                Sign Up
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileOpen(false);
                  openAuth("login");
                }}
                className="rounded-[2px] border border-juow-soft bg-juow-soft px-3 py-1.5 text-sm text-black"
              >
                Log In
              </button>
            </div>
          )}
        </div>

        <div className="mt-auto space-y-2 pt-10 text-sm text-page-fg/70">
          <img
            src="https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com/images/logo-juowmusic.png" width={1254} height={1254}
            alt=""
            className="mb-4 h-10 w-auto opacity-80" onError={handleImageError} />
          <p>&copy;{new Date().getFullYear()} Juowle. All Rights Reserved.</p>
          <p><Link to="/terms" className="underline" onClick={() => setMobileOpen(false)}>Terms & conditions</Link></p>
          <p><Link to="/privacy" className="underline" onClick={() => setMobileOpen(false)}>Privacy Policy</Link></p>
          <p><Link to="/cookies" className="underline" onClick={() => setMobileOpen(false)}>Cookie Policy</Link></p>
        </div>
      </div>

      {mobileOpen && (
        <button
          type="button"
          className="fixed inset-x-0 top-0 z-[100] h-dvh bg-black/60 lg:hidden"
          aria-label="Close menu overlay"
          onClick={() => setMobileOpen(false)}
        />
      )}
    </header>
  );
}
