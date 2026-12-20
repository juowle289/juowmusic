import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { Navigate, Link, useSearchParams } from "react-router-dom";
import {
  ResponsiveContainer,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  CartesianGrid,
  AreaChart,
  Area,
  PieChart,
  Pie,
  Cell,
} from "recharts";
import { motion } from "motion/react";
import {
  Music4,
  Clock,
  Headphones,
  Eye,
  EyeOff,
  CheckCircle2,
  LayoutDashboard,
  Settings as SettingsIcon,
  Palette,
  ScrollText,
  Bell,
  ShieldCheck,
  User,
  Flame,
  Heart,
  Info,
  Keyboard,
  ChevronLeft,
  Download,
  LogOut,
  Menu,
  X,
} from "lucide-react";
import SearchBox from "@/components/SearchBox";
const ImportPanel = lazy(() => import("@/components/import/ImportPanel"));
import ListeningWeather from "@/components/ListeningWeather";
import LibraryPanel from "@/components/LibraryPanel";
import { AboutTab, ShortcutsTab } from "@/components/ProfileExtraTabs";
import AccountSafetyPanel from "@/components/AccountSafetyPanel";
import MusicLoader from "@/components/MusicLoader";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { cn } from "@/lib/utils";
import { useAuth } from "@/context/AuthContext";
import { useLanguage } from "@/context/LanguageContext";
import { useTheme } from "@/components/ThemeProvider";
import { logActivity } from "@/utils/activityLog";
import { syncCommentAuthorName } from "@/utils/syncCommentAuthorName";
import ActivityLogPanel from "@/components/ActivityLogPanel";
import NotificationsPanel from "@/components/NotificationsPanel";
import { tracksBySlug } from "@/data/playableTracks";
import useResolvedTracks from "@/hooks/useResolvedTracks";
import useListeningHistory from "@/hooks/useListeningHistory";
import useCountUp from "@/hooks/useCountUp";
import StreakCard from "@/components/StreakCard";
import { handleImageError } from "@/lib/imageFallback";
import useDocumentTitle from "@/hooks/useDocumentTitle";
import { useFollowStore, buildFollowNotifications } from "@/stores/useFollowStore";
import { ARTISTS_BY_SLUG } from "@/data/artists";
import useIsAdmin from "@/hooks/useIsAdmin";

const ACCENT = "#feec93";
const TIME_SLOT_COLORS = ["#feec93", "#e0b84d", "#a0783a", "#4b3a2a"];
const DAY_MS = 24 * 60 * 60 * 1000;

function startOfDay(timestamp) {
  const d = new Date(timestamp);
  d.setHours(0, 0, 0, 0);
  return d.getTime();
}

function timeOfDayBucket(hour) {
  if (hour >= 5 && hour < 12) return "Morning";
  if (hour >= 12 && hour < 17) return "Afternoon";
  if (hour >= 17 && hour < 21) return "Evening";
  return "Night";
}

/** Turns the real listening history (see listeningHistory.js /
 * useListeningTracker, synced from Firestore by useListeningHistory) into
 * everything the Overview tab shows. A brand new account with no plays yet
 * gets honest zeroes, not filler numbers. */
function buildRealStats(history, firestoreTracksBySlug) {
  const plays = history.filter((e) => e.type === "play");
  const listens = history.filter((e) => e.type === "listen");

  const topSongs = (() => {
    const countBySlug = new Map();
    for (const p of plays)
      countBySlug.set(p.slug, (countBySlug.get(p.slug) ?? 0) + 1);
    return [...countBySlug.entries()]
      .map(([slug, count]) => {
        // Falls back to an admin-created (Firestore) song when it's not in
        // the static catalogue - otherwise a play of one of those was
        // recorded fine but silently vanished from "Top songs" here because
        // there was nowhere to get its title/cover art from.
        const track = tracksBySlug[slug] ?? firestoreTracksBySlug[slug];
        return track ? { ...track, plays: count } : null;
      })
      .filter(Boolean)
      .sort((a, b) => b.plays - a.plays)
      .slice(0, 5);
  })();

  const days = Array.from({ length: 14 }, (_, i) => {
    const dayStart = startOfDay(Date.now()) - (13 - i) * DAY_MS;
    const dayEnd = dayStart + DAY_MS;
    const minutes = Math.round(
      listens
        .filter((e) => e.timestamp >= dayStart && e.timestamp < dayEnd)
        .reduce((sum, e) => sum + e.seconds, 0) / 60,
    );
    return {
      label: new Date(dayStart).toLocaleDateString("en-US", {
        weekday: "short",
      }),
      minutes,
    };
  });

  const timeOfDayCounts = { Morning: 0, Afternoon: 0, Evening: 0, Night: 0 };
  for (const p of plays)
    timeOfDayCounts[timeOfDayBucket(new Date(p.timestamp).getHours())]++;
  const timeOfDay = Object.entries(timeOfDayCounts).map(([name, value]) => ({
    name,
    value,
  }));

  const totalPlays = plays.length;
  const totalMinutes = Math.round(
    listens.reduce((sum, e) => sum + e.seconds, 0) / 60,
  );

  const artistCounts = new Map();
  for (const p of plays) {
    if (!p.artistName) continue;
    artistCounts.set(p.artistName, (artistCounts.get(p.artistName) ?? 0) + 1);
  }
  let favoriteArtist = "—";
  let bestCount = 0;
  for (const [artist, count] of artistCounts) {
    if (count > bestCount) {
      bestCount = count;
      favoriteArtist = artist;
    }
  }

  // Total distinct days with at least one play, ever - never goes down.
  // Whichever day you listen, that day counts toward it; a day with no
  // listening just leaves it exactly where it was (frozen), and it only
  // moves up the next time a *new* day gets a play. No "miss a day and
  // lose it all" reset like a classic consecutive-day streak.
  const activeDays = new Set(plays.map((p) => startOfDay(p.timestamp)));
  const streakDays = activeDays.size;

  const streakInsights = buildStreakInsights(activeDays, timeOfDay);

  return {
    topSongs,
    days,
    timeOfDay,
    totalPlays,
    totalMinutes,
    streakDays,
    favoriteArtist,
    streakInsights,
  };
}

/** No-punishment streak framing: whether today's still open to play (streak
 * isn't actually broken until the day fully passes), and - if a streak
 * genuinely did lapse - the best one they've ever had, so a broken streak
 * reads as "here's what you've done before", not just a reset to zero. */
function buildStreakInsights(activeDays, timeOfDay) {
  const today = startOfDay(Date.now());
  const hasPlayedToday = activeDays.has(today);

  const favoriteBucket = [...timeOfDay].sort((a, b) => b.value - a.value)[0];
  const favoriteBucketName =
    favoriteBucket && favoriteBucket.value > 0 ? favoriteBucket.name : null;

  return { hasPlayedToday, favoriteBucketName };
}

function StatCard({
  icon: Icon,
  label,
  countTo,
  formatValue,
  staticValue,
  sub,
  delay = 0,
}) {
  const animated = useCountUp(countTo ?? 0);
  const display =
    staticValue ??
    (formatValue ? formatValue(animated) : animated.toLocaleString());

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className="rounded-lg border border-page-fg/10 bg-page-fg/5 p-4 sm:p-5"
    >
      <div className="flex items-center gap-2 text-juow-accent">
        <Icon className="size-5 shrink-0" />
        <span className="text-sm text-juow-soft/70">{label}</span>
      </div>
      <p className="mt-2 break-words font-[family-name:var(--font-anton)] text-2xl tabular-nums sm:text-3xl">
        {display}
      </p>
      {sub && <p className="mt-1 text-sm text-juow-soft/50">{sub}</p>}
    </motion.div>
  );
}

function ChartCard({ title, children }) {
  return (
    <div className="rounded-lg border border-page-fg/10 bg-page-fg/5 p-4 sm:p-5">
      <h3 className="mb-4 font-[family-name:var(--font-anton)] text-lg text-juow-soft">
        {title}
      </h3>
      {children}
    </div>
  );
}

function SidebarTabButton({ active, onClick, icon: Icon, children }) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-current={active ? "page" : undefined}
      className={cn(
        "flex w-full items-center gap-2.5 rounded-[4px] px-3 py-2 text-left text-sm font-medium whitespace-nowrap transition-colors",
        active
          ? "bg-page-fg/10 text-page-fg"
          : "text-juow-soft/60 hover:bg-page-fg/5 hover:text-juow-soft",
      )}
    >
      <Icon className="size-4 shrink-0" />
      {children}
    </button>
  );
}

function SidebarGroup({ label, children }) {
  return (
    <div className="mt-5 first:mt-0">
      <p className="mb-1.5 px-3 text-[0.68rem] font-semibold uppercase tracking-[0.16em] text-juow-soft/40">{label}</p>
      <div className="flex flex-col gap-0.5">{children}</div>
    </div>
  );
}

export default function ProfilePage() {
  useDocumentTitle("Juowle | Profile");
  const { user, initializing, updateUserProfile, reauthenticate, logout } = useAuth();
  const { t, lang, setLang } = useLanguage();
  const { theme, setTheme } = useTheme();
  const [searchParams, setSearchParams] = useSearchParams();
  const tabParam = searchParams.get("tab");
  const tab =
    tabParam === "settings"
      ? "settings"
      : tabParam === "activity"
        ? "activity"
        : tabParam === "notifications"
          ? "notifications"
          : tabParam === "library"
            ? "library"
            : tabParam === "about"
              ? "about"
              : tabParam === "import"
                ? "import"
                : tabParam === "shortcuts"
                ? "shortcuts"
                : "overview";
  const [settingsTab, setSettingsTab] = useState("account"); // 'account' | 'appearance'
  const [navOpen, setNavOpen] = useState(false); // mobile sidebar drawer
  const displayName = user?.displayName || user?.email || "juowle";
  const { history, loading: historyLoading } = useListeningHistory(user?.uid);
  // Subscribing (rather than reading getState() once) means stats recompute
  // if this loads in just after the page does, instead of needing a refresh.
  const playedSlugs = useMemo(
    () => [...new Set(history.filter((e) => e.type === "play").map((e) => e.slug))],
    [history],
  );
  const resolvedTracks = useResolvedTracks(playedSlugs);
  const stats = useMemo(() => buildRealStats(history, resolvedTracks), [history, resolvedTracks]);

  const { isAdmin } = useIsAdmin();
  const followedSlugs = useFollowStore((s) => s.followedSlugs);
  const followSeen = useFollowStore((s) => s.seen);
  const unreadNotifications = useMemo(
    () => buildFollowNotifications(followedSlugs, followSeen, ARTISTS_BY_SLUG).filter((n) => n.unread).length,
    [followedSlugs, followSeen],
  );

  // Mobile sidebar drawer open: freeze the page behind it (iOS otherwise scrolls it under the finger).
  useEffect(() => {
    if (!navOpen) return undefined;
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previous;
    };
  }, [navOpen]);

  const [username, setUsername] = useState(user?.displayName ?? "");
  const [email, setEmail] = useState(user?.email ?? "");
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState(null); // { type: 'success'|'error', message }

  // Firebase restores the session from IndexedDB on load, which takes a
  // beat - bailing out to /login before that resolves would boot someone
  // who's actually still logged in straight back out. Wait for it first.
  if (initializing) {
    return (
      <div className="flex min-h-dvh items-center justify-center bg-page">
        <MusicLoader />
      </div>
    );
  }
  if (!user) return <Navigate to="/login" replace />;

  const handleSubmit = async (e) => {
    e.preventDefault();
    setStatus(null);

    if (!currentPassword) {
      setStatus({
        type: "error",
        message: "Enter your current password to confirm changes.",
      });
      return;
    }

    setSaving(true);
    try {
      await reauthenticate(currentPassword);
      const usernameChanged =
        username.trim() && username.trim() !== (user.displayName ?? "");
      await updateUserProfile({
        username,
        email,
        newPassword: newPassword || undefined,
      });
      if (usernameChanged) {
        // Fire-and-forget: don't block the "saved" confirmation on this -
        // worst case it finishes a beat later and old comments catch up
        // to the new name shortly after the success message shows.
        syncCommentAuthorName(user.uid, username.trim()).catch((error) => {
          console.error(
            "[juowmusic] Failed to sync new display name onto past comments:",
            error,
          );
        });
      }
      logActivity(user.uid, {
        type: "profile_update",
        detail: { username, email, passwordChanged: !!newPassword },
      });
      setCurrentPassword("");
      setNewPassword("");
      setStatus({ type: "success", message: "Profile updated!" });
    } catch (err) {
      setStatus({ type: "error", message: err.message });
    } finally {
      setSaving(false);
    }
  };

  const goTab = (next, sub) => {
    setSearchParams(next ? { tab: next } : {}, { replace: true });
    if (sub) setSettingsTab(sub);
    setNavOpen(false);
  };
  const pageTitle =
    tab === "overview"
      ? `Hi, ${displayName}`
      : tab === "settings"
        ? settingsTab === "appearance"
          ? t("settings.tab.appearance")
          : t("settings.tab.account")
        : tab === "library"
          ? "Library"
          : tab === "activity"
            ? t("settings.tab.activity")
            : tab === "notifications"
              ? t("profile.tab.notifications")
              : tab === "about"
                ? "About"
                : tab === "import"
                  ? "Import music"
                  : "Shortcuts";
  const pageHint =
    tab === "import"
      ? "Bring in songs from YouTube, YouTube Music or Spotify."
      : tab === "overview"
      ? "Manage your account and see how you've been listening."
      : tab === "settings"
        ? settingsTab === "appearance"
          ? "Personalize how it looks and behaves for you."
          : "Update your name, email and password."
        : null;

  return (
    <div className="min-h-dvh">
      {navOpen && <div className="fixed inset-0 z-[110] bg-black/50 md:hidden" onClick={() => setNavOpen(false)} aria-hidden />}

      {/* Fixed full-height sidebar */}
      <aside
        className={cn(
          "fixed inset-y-0 left-0 flex w-64 flex-col overscroll-contain border-r border-page-fg/10 bg-[color-mix(in_srgb,var(--page-fg)_4%,var(--page))] transition-transform duration-200 md:translate-x-0",
          "[html.glass_&]:border-white/15 [html.glass_&]:bg-white/[0.1] [html.glass_&]:backdrop-blur-2xl",
          navOpen ? "z-[120] translate-x-0" : "z-40 -translate-x-full",
        )}
        aria-label="Account navigation"
      >
        <div className="flex h-[calc(4rem+env(safe-area-inset-top))] shrink-0 items-center justify-between px-4 pt-[env(safe-area-inset-top)]">
          <Link to="/" className="flex items-center gap-1.5 text-sm text-juow-soft/70 transition-colors hover:text-juow-soft">
            <ChevronLeft className="size-4" /> Back to app
          </Link>
          <button type="button" onClick={() => setNavOpen(false)} aria-label="Close menu" className="grid size-10 place-items-center rounded-[2px] text-juow-soft/60 hover:text-juow-soft md:hidden">
            <X className="size-5" />
          </button>
        </div>

        <nav className="flex-1 overflow-y-auto px-3 pb-4 pt-2">
          <SidebarGroup label="Account">
            <SidebarTabButton active={tab === "overview"} onClick={() => goTab(null)} icon={LayoutDashboard}>
              {t("profile.tab.overview")}
            </SidebarTabButton>
            <SidebarTabButton active={tab === "library"} onClick={() => goTab("library")} icon={Heart}>
              Library
            </SidebarTabButton>
            <SidebarTabButton active={tab === "import"} onClick={() => goTab("import")} icon={Download}>
              Import music
            </SidebarTabButton>
            <SidebarTabButton active={tab === "activity"} onClick={() => goTab("activity")} icon={ScrollText}>
              {t("settings.tab.activity")}
            </SidebarTabButton>
            <SidebarTabButton active={tab === "notifications"} onClick={() => goTab("notifications")} icon={Bell}>
              <span className="flex flex-1 items-center justify-between gap-2">
                {t("profile.tab.notifications")}
                {unreadNotifications > 0 && (
                  <span className="grid size-4 shrink-0 place-items-center rounded-full bg-juow-accent text-[0.6rem] font-bold text-black">
                    {unreadNotifications}
                  </span>
                )}
              </span>
            </SidebarTabButton>
          </SidebarGroup>

          <SidebarGroup label="Settings">
            <SidebarTabButton active={tab === "settings" && settingsTab === "account"} onClick={() => goTab("settings", "account")} icon={SettingsIcon}>
              {t("settings.tab.account")}
            </SidebarTabButton>
            <SidebarTabButton active={tab === "settings" && settingsTab === "appearance"} onClick={() => goTab("settings", "appearance")} icon={Palette}>
              {t("settings.tab.appearance")}
            </SidebarTabButton>
          </SidebarGroup>

          <SidebarGroup label="Support">
            <SidebarTabButton active={tab === "about"} onClick={() => goTab("about")} icon={Info}>
              About
            </SidebarTabButton>
            <SidebarTabButton active={tab === "shortcuts"} onClick={() => goTab("shortcuts")} icon={Keyboard}>
              Shortcuts
            </SidebarTabButton>
            {isAdmin && (
              <Link
                to="/admin"
                className="flex w-full items-center gap-2.5 rounded-[4px] px-3 py-2 text-left text-sm font-medium whitespace-nowrap text-juow-accent/80 transition-colors hover:bg-page-fg/5 hover:text-juow-accent"
              >
                <ShieldCheck className="size-4 shrink-0" />
                Admin dashboard
              </Link>
            )}
          </SidebarGroup>
        </nav>

        <div className="flex shrink-0 items-center gap-3 border-t border-page-fg/10 p-3 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
          <span className="grid size-9 shrink-0 place-items-center rounded-full bg-juow-soft text-[color:var(--juow-on-soft,#000)]">
            <User className="size-4" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-medium text-page-fg">{displayName}</p>
            {user.email && user.email !== displayName && <p className="truncate text-xs text-juow-soft/50">{user.email}</p>}
          </div>
          <button
            type="button"
            onClick={() => logout()}
            aria-label="Log out"
            title="Log out"
            className="grid size-10 place-items-center rounded-[4px] text-juow-soft/60 transition-colors hover:bg-red-500/10 hover:text-red-500"
          >
            <LogOut className="size-4" />
          </button>
        </div>
      </aside>

      {/* Right: header + main */}
      <div className="md:pl-64">
        <header className="fixed inset-x-0 top-0 z-30 flex h-[calc(4rem+env(safe-area-inset-top))] items-center gap-3 border-b border-page-fg/10 bg-page/80 px-4 pt-[env(safe-area-inset-top)] backdrop-blur-md sm:px-8 md:left-64 [html.glass_&]:border-white/15 [html.glass_&]:bg-white/[0.1] [html.glass_&]:backdrop-blur-2xl">
          <button type="button" onClick={() => setNavOpen(true)} aria-label="Open menu" className="grid size-10 place-items-center rounded-[2px] text-juow-soft hover:text-juow-accent md:hidden">
            <Menu className="size-5" />
          </button>
          <div className="min-w-0 flex-1">
            <h1 className="truncate font-[family-name:var(--font-anton)] text-xl leading-tight tracking-wide sm:text-2xl">{pageTitle}</h1>
            {pageHint && <p className="hidden truncate text-xs text-juow-soft/60 sm:block">{pageHint}</p>}
          </div>
          {!historyLoading && (
            <div className="hidden items-center gap-5 pr-1 sm:flex">
              <p className="flex items-center gap-1.5 text-sm font-bold text-page-fg" title="Total plays">
                <Headphones className="size-4 text-juow-accent" /> {stats.totalPlays}
                <span className="text-xs font-normal text-juow-soft/50">plays</span>
              </p>
              <p className="flex items-center gap-1.5 text-sm font-bold text-page-fg" title="Day streak">
                <Flame className="size-4 text-juow-accent" /> {stats.streakDays}
                <span className="text-xs font-normal text-juow-soft/50">day streak</span>
              </p>
            </div>
          )}
          <SearchBox fixedLook={false} />
        </header>

        <main className="w-full px-4 pb-32 pt-[calc(6rem+env(safe-area-inset-top))] sm:px-8">
          <div className="mx-auto max-w-6xl">
          <div className="min-w-0">
            {tab === "overview" && (
              <motion.section
                key="overview"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
              >
                <h2 className="section-heading text-left text-3xl md:text-[2.4em]">
                  Listening Stats
                </h2>

                {historyLoading ? (
                  <div className="mt-10 flex justify-center">
                    <MusicLoader />
                  </div>
                ) : (
                  <>
                    <div className="mt-6 grid gap-4 lg:grid-cols-[1fr_1fr] lg:items-start">
                      <div className="grid grid-cols-2 gap-4">
                        <StatCard
                          icon={Headphones}
                          label="Total plays"
                          countTo={stats.totalPlays}
                          sub="all time"
                        />
                        <StatCard
                          icon={Clock}
                          label="Time listened"
                          countTo={Math.round(stats.totalMinutes / 60)}
                          formatValue={(v) => `${v}h`}
                          sub={`${stats.totalMinutes} min`}
                          delay={0.08}
                        />
                        <StreakCard
                          streakDays={stats.streakDays}
                          insights={stats.streakInsights}
                          delay={0.16}
                        />
                        <StatCard
                          icon={Music4}
                          label="Favorite artist"
                          staticValue={stats.favoriteArtist}
                          delay={0.24}
                        />
                      </div>

                      <ListeningWeather topSongs={stats.topSongs} />
                    </div>

                    <div className="mt-6 grid gap-6 lg:grid-cols-2">
                      <ChartCard title="Top 5 most played songs">
                        <ResponsiveContainer width="100%" height={260}>
                          <BarChart
                            data={stats.topSongs}
                            layout="vertical"
                            margin={{ left: 8, right: 16 }}
                          >
                            <CartesianGrid
                              strokeDasharray="3 3"
                              stroke="currentColor" strokeOpacity={0.1}
                              horizontal={false}
                            />
                            <XAxis type="number" hide />
                            <YAxis
                              type="category"
                              dataKey="songTitle"
                              width={112}
                              tick={{ fill: "#f5f5fc", fontSize: 12 }}
                              tickLine={false}
                              axisLine={false}
                            />
                            <Tooltip
                              cursor={{ fill: "rgba(254,236,147,0.08)" }}
                              contentStyle={{
                                background: "var(--page)",
                                border: "1px solid color-mix(in srgb, var(--page-fg) 12%, transparent)",
                                borderRadius: 8,
                              }}
                              labelStyle={{ color: ACCENT }}
                            />
                            <Bar
                              dataKey="plays"
                              fill={ACCENT}
                              radius={[0, 4, 4, 0]}
                            />
                          </BarChart>
                        </ResponsiveContainer>
                      </ChartCard>

                      <ChartCard title="Listening activity (last 14 days)">
                        <ResponsiveContainer width="100%" height={260}>
                          <AreaChart
                            data={stats.days}
                            margin={{ left: -20, right: 8 }}
                          >
                            <defs>
                              <linearGradient
                                id="minutesFill"
                                x1="0"
                                y1="0"
                                x2="0"
                                y2="1"
                              >
                                <stop
                                  offset="0%"
                                  stopColor={ACCENT}
                                  stopOpacity={0.5}
                                />
                                <stop
                                  offset="100%"
                                  stopColor={ACCENT}
                                  stopOpacity={0}
                                />
                              </linearGradient>
                            </defs>
                            <CartesianGrid
                              strokeDasharray="3 3"
                              stroke="currentColor" strokeOpacity={0.1}
                              vertical={false}
                            />
                            <XAxis
                              dataKey="label"
                              tick={{ fill: "#f5f5fc", fontSize: 12 }}
                              tickLine={false}
                              axisLine={false}
                            />
                            <YAxis
                              tick={{ fill: "#f5f5fc", fontSize: 12 }}
                              tickLine={false}
                              axisLine={false}
                              width={30}
                            />
                            <Tooltip
                              contentStyle={{
                                background: "var(--page)",
                                border: "1px solid color-mix(in srgb, var(--page-fg) 12%, transparent)",
                                borderRadius: 8,
                              }}
                              labelStyle={{ color: ACCENT }}
                              formatter={(value) => [
                                `${value} min`,
                                "Listened",
                              ]}
                            />
                            <Area
                              type="monotone"
                              dataKey="minutes"
                              stroke={ACCENT}
                              strokeWidth={2}
                              fill="url(#minutesFill)"
                            />
                          </AreaChart>
                        </ResponsiveContainer>
                      </ChartCard>

                      <ChartCard title="When you listen most">
                        <div className="flex items-center gap-6">
                          <ResponsiveContainer width="60%" height={220}>
                            <PieChart>
                              <Pie
                                data={stats.timeOfDay}
                                dataKey="value"
                                nameKey="name"
                                innerRadius={55}
                                outerRadius={85}
                                paddingAngle={3}
                                stroke="none"
                              >
                                {stats.timeOfDay.map((entry, i) => (
                                  <Cell
                                    key={entry.name}
                                    fill={
                                      TIME_SLOT_COLORS[
                                        i % TIME_SLOT_COLORS.length
                                      ]
                                    }
                                  />
                                ))}
                              </Pie>
                              <Tooltip
                                contentStyle={{
                                  background: "var(--page)",
                                  border: "1px solid color-mix(in srgb, var(--page-fg) 12%, transparent)",
                                  borderRadius: 8,
                                }}
                              />
                            </PieChart>
                          </ResponsiveContainer>
                          <ul className="space-y-2 text-sm">
                            {stats.timeOfDay.map((slot, i) => (
                              <li
                                key={slot.name}
                                className="flex items-center gap-2"
                              >
                                <span
                                  className="size-2.5 rounded-full"
                                  style={{
                                    background:
                                      TIME_SLOT_COLORS[
                                        i % TIME_SLOT_COLORS.length
                                      ],
                                  }}
                                />
                                <span className="text-juow-soft/80">
                                  {slot.name}
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      </ChartCard>

                      <ChartCard title="Recently played">
                        <ul className="divide-y divide-page-fg/10">
                          {stats.topSongs.slice(0, 4).map((song) => (
                            <li key={song.slug}>
                              <Link
                                to={`/lyrics/${song.slug}`}
                                className="flex items-center gap-3 py-2.5 transition-colors hover:text-juow-accent"
                              >
                                <img
                                  src={song.coverSrc}
                                  alt=""
                                  className="size-10 shrink-0 rounded object-cover"
                                  onError={handleImageError}
                                />
                                <div className="min-w-0">
                                  <p className="truncate">{song.songTitle}</p>
                                  <p className="truncate text-sm text-juow-soft/50">
                                    {song.artistName}
                                  </p>
                                </div>
                                <span className="ml-auto shrink-0 text-sm text-juow-soft/50">
                                  {song.plays} plays
                                </span>
                              </Link>
                            </li>
                          ))}
                        </ul>
                      </ChartCard>
                    </div>
                  </>
                )}
              </motion.section>
            )}

            {tab === "settings" && (
              <motion.section
                key="settings"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
              >
                {settingsTab === "account" && (
                  <>
                    <h2 className="section-heading mt-6 text-left text-3xl md:text-[2.4em]">
                      Account Settings
                    </h2>

                    <form
                      onSubmit={handleSubmit}
                      className="mt-6 max-w-lg space-y-4"
                    >
                      <div className="space-y-2">
                        <label
                          htmlFor="pf-username"
                          className="text-sm font-medium text-juow-soft/80"
                        >
                          Username
                        </label>
                        <Input
                          id="pf-username"
                          value={username}
                          onChange={(e) => setUsername(e.target.value)}
                          required
                          className="h-11 rounded-none border-page-fg/20 bg-page-fg/5 text-juow-soft"
                        />
                      </div>

                      <div className="space-y-2">
                        <label
                          htmlFor="pf-email"
                          className="text-sm font-medium text-juow-soft/80"
                        >
                          Email
                        </label>
                        <Input
                          id="pf-email"
                          type="email"
                          value={email}
                          onChange={(e) => setEmail(e.target.value)}
                          className="h-11 rounded-none border-page-fg/20 bg-page-fg/5 text-juow-soft"
                        />
                      </div>

                      <div className="space-y-2">
                        <label
                          htmlFor="pf-current-password"
                          className="text-sm font-medium text-juow-soft/80"
                        >
                          Current password
                          <span className="text-red-400"> *</span>
                        </label>
                        <div className="relative">
                          <Input
                            id="pf-current-password"
                            type={showPassword ? "text" : "password"}
                            value={currentPassword}
                            onChange={(e) => setCurrentPassword(e.target.value)}
                            required
                            placeholder="Needed to confirm any change"
                            className="h-11 rounded-none border-page-fg/20 bg-page-fg/5 pr-10 text-juow-soft"
                          />
                          <button
                            type="button"
                            onClick={() => setShowPassword((v) => !v)}
                            className="absolute right-3 top-1/2 -translate-y-1/2 text-juow-soft/50 hover:text-juow-soft"
                            aria-label={
                              showPassword ? "Hide password" : "Show password"
                            }
                          >
                            {showPassword ? (
                              <EyeOff className="size-4" />
                            ) : (
                              <Eye className="size-4" />
                            )}
                          </button>
                        </div>
                      </div>

                      <div className="space-y-2">
                        <label
                          htmlFor="pf-new-password"
                          className="text-sm font-medium text-juow-soft/80"
                        >
                          New password{" "}
                          <span className="text-juow-soft/40">(optional)</span>
                        </label>
                        <Input
                          id="pf-new-password"
                          type={showPassword ? "text" : "password"}
                          value={newPassword}
                          onChange={(e) => setNewPassword(e.target.value)}
                          placeholder="Leave blank to keep your current password"
                          className="h-11 rounded-none border-page-fg/20 bg-page-fg/5 text-juow-soft"
                        />
                      </div>

                      {status && (
                        <p
                          className={cn(
                            "flex items-center gap-2 text-sm",
                            status.type === "success"
                              ? "text-green-400"
                              : "text-red-400",
                          )}
                        >
                          {status.type === "success" && (
                            <CheckCircle2 className="size-4" />
                          )}
                          {status.message}
                        </p>
                      )}

                      <Button
                        type="submit"
                        disabled={saving}
                        className="h-11 rounded-none bg-juow-accent text-black hover:bg-juow-accent/90 disabled:opacity-60"
                      >
                        {saving ? "Saving…" : "Save changes"}
                      </Button>
                    </form>

                    <AccountSafetyPanel />
                  </>
                )}

                {settingsTab === "appearance" && (
                  <div className="mt-6 max-w-lg">
                    <h2 className="section-heading text-left text-3xl md:text-[2.4em]">
                      {t("settings.appearance.heading")}
                    </h2>

                    <div className="mt-6 space-y-6">
                      <div>
                        <p className="text-sm font-medium text-juow-soft/80">
                          {t("settings.appearance.language")}
                        </p>
                        <div className="mt-2 inline-flex overflow-hidden rounded-lg border border-page-fg/15">
                          <button
                            type="button"
                            onClick={() => setLang("en")}
                            className={cn(
                              "px-4 py-2 text-sm font-medium transition-colors",
                              lang === "en"
                                ? "bg-juow-accent text-black"
                                : "text-juow-soft/60 hover:text-juow-soft",
                            )}
                          >
                            English
                          </button>
                          <button
                            type="button"
                            onClick={() => setLang("vi")}
                            className={cn(
                              "px-4 py-2 text-sm font-medium transition-colors",
                              lang === "vi"
                                ? "bg-juow-accent text-black"
                                : "text-juow-soft/60 hover:text-juow-soft",
                            )}
                          >
                            Tiếng Việt
                          </button>
                        </div>
                      </div>

                      <div>
                        <p className="text-sm font-medium text-juow-soft/80">
                          {t("settings.appearance.theme")}
                        </p>
                        <div className="mt-2 inline-flex overflow-hidden rounded-lg border border-page-fg/15">
                          <button
                            type="button"
                            onClick={() => setTheme("light")}
                            className={cn(
                              "px-4 py-2 text-sm font-medium transition-colors",
                              theme === "light"
                                ? "bg-juow-accent text-black"
                                : "text-juow-soft/60 hover:text-juow-soft",
                            )}
                          >
                            {t("settings.appearance.theme.light")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setTheme("dark")}
                            className={cn(
                              "px-4 py-2 text-sm font-medium transition-colors",
                              theme === "dark"
                                ? "bg-juow-accent text-black"
                                : "text-juow-soft/60 hover:text-juow-soft",
                            )}
                          >
                            {t("settings.appearance.theme.dark")}
                          </button>
                          <button
                            type="button"
                            onClick={() => setTheme("default")}
                            title="Frosted glass over a blurred cover"
                            className={cn(
                              "px-4 py-2 text-sm font-medium transition-colors",
                              theme === "default"
                                ? "bg-juow-accent text-black"
                                : "text-juow-soft/60 hover:text-juow-soft",
                            )}
                          >
                            Default
                          </button>
                        </div>
                      </div>

                      <p className="text-xs text-juow-soft/40">
                        {t("settings.appearance.scopeNote")}
                      </p>
                    </div>
                  </div>
                )}
              </motion.section>
            )}

            {tab === "activity" && (
              <motion.section
                key="activity"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
              >
                <ActivityLogPanel user={user} reauthenticate={reauthenticate} />
              </motion.section>
            )}

            {tab === "import" && (
              <motion.section key="import" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
                <Suspense fallback={<p className="text-sm text-juow-soft/50">Loading…</p>}>
                  <ImportPanel />
                </Suspense>
              </motion.section>
            )}
            {tab === "about" && (
              <motion.section key="about" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
                <AboutTab />
              </motion.section>
            )}
            {tab === "shortcuts" && (
              <motion.section key="shortcuts" initial={{ opacity: 0 }} animate={{ opacity: 1 }} transition={{ duration: 0.3 }}>
                <ShortcutsTab />
              </motion.section>
            )}
            {tab === "library" && (
              <motion.section
                key="library"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
              >
                <LibraryPanel />
              </motion.section>
            )}
            {tab === "notifications" && (
              <motion.section
                key="notifications"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.3 }}
              >
                <NotificationsPanel />
              </motion.section>
            )}
          </div>
          </div>
        </main>
      </div>
    </div>
  );
}
