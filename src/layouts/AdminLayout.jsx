import { useEffect, useState } from 'react';
import { Link, Navigate, NavLink, Outlet, useLocation } from 'react-router-dom';
import {
  LayoutDashboard,
  BarChart3,
  Globe,
  Radio,
  Music4,
  Users,
  UserCog,
  MessageSquareWarning,
  History,
  ShieldAlert,
  Menu,
  X,
  Moon,
  Sun,
} from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import useIsAdmin from '@/hooks/useIsAdmin';
import MusicLoader from '@/components/MusicLoader';
import { useTheme } from '@/components/ThemeProvider';
import { cn } from '@/lib/utils';

const NAV = [
  { to: '/admin', label: 'Dashboard', icon: LayoutDashboard, end: true },
  { to: '/admin/songs', label: 'Songs', icon: Music4 },
  { to: '/admin/artists', label: 'Artists', icon: Users },
  { to: '/admin/countries', label: 'Countries', icon: Globe },
  { to: '/admin/comments', label: 'Comments', icon: MessageSquareWarning },
  { to: '/admin/parties', label: 'Parties', icon: Radio },
  { to: '/admin/users', label: 'Users', icon: UserCog },
  { to: '/admin/reports', label: 'Reports', icon: BarChart3 },
  { to: '/admin/audit-log', label: 'Audit log', icon: History },
];

function ThemeToggle({ className }) {
  const { isDark, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      title={isDark ? 'Switch to light mode' : 'Switch to dark mode'}
      className={cn(
        'grid size-8 shrink-0 place-items-center rounded-full border border-sidebar-border text-sidebar-foreground/60 transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground',
        className,
      )}
    >
      {isDark ? <Sun className="size-4" /> : <Moon className="size-4" />}
    </button>
  );
}

function SidebarNav({ onNavigate }) {
  return (
    <>
      <nav className="flex flex-col gap-1">
        {NAV.map(({ to, label, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            onClick={onNavigate}
            className={({ isActive }) =>
              cn(
                'flex items-center gap-2.5 border-l-2 px-5 py-2.5 text-sm font-medium transition-colors',
                isActive
                  ? 'border-juow-accent bg-sidebar-accent text-[#8a6d00] dark:text-juow-accent'
                  : 'border-transparent text-sidebar-foreground/60 hover:bg-sidebar-accent hover:text-sidebar-foreground',
              )
            }
          >
            <Icon className="size-4 shrink-0" />
            {label}
          </NavLink>
        ))}
      </nav>
      <Link
        to="/"
        onClick={onNavigate}
        className="mt-8 block px-5 text-xs text-sidebar-foreground/40 underline-offset-4 hover:text-sidebar-foreground hover:underline"
      >
        &larr; Back to the site
      </Link>
    </>
  );
}

export default function AdminLayout() {
  const { user, initializing } = useAuth();
  const { isAdmin, loading: adminCheckLoading } = useIsAdmin();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const { pathname } = useLocation();
  const [indexError, setIndexError] = useState('');
  useEffect(() => {
    const onError = (e) => setIndexError(String(e.detail || 'unknown error'));
    window.addEventListener('juow:index-error', onError);
    return () => window.removeEventListener('juow:index-error', onError);
  }, []);
  // Section title for the fixed top bar: the longest nav entry that matches the URL.
  const section = [...NAV].sort((a, b) => b.to.length - a.to.length).find((n) => (n.end ? pathname === n.to : pathname.startsWith(n.to)))?.label ?? 'Admin';

  if (initializing || (user && adminCheckLoading)) {
    return (
      <div className="grid min-h-screen place-items-center bg-background">
        <MusicLoader />
      </div>
    );
  }

  if (!user) return <Navigate to="/login" replace state={{ from: '/admin' }} />;

  if (!isAdmin) {
    return (
      <div className="grid min-h-screen place-items-center bg-background px-6 text-center text-foreground">
        <div>
          <ShieldAlert className="mx-auto mb-4 size-10 text-[#8a6d00] dark:text-juow-accent" />
          <h1 className="mb-2 text-xl font-bold">Not an admin account</h1>
          <p className="mx-auto max-w-sm text-sm text-muted-foreground">
            {user.email} isn&apos;t on the admin allowlist. Ask whoever runs this site to add it.
          </p>
          <Link to="/" className="mt-6 inline-block text-sm text-[#8a6d00] underline-offset-4 hover:underline dark:text-juow-accent">
            Back to the site
          </Link>
        </div>
      </div>
    );
  }

  return (
    <div className="admin-scope min-h-screen bg-background text-foreground">
      {/* The whole site's shared UI kit (Button/Input/Textarea, plus any
          rounded-lg/xl we use directly) is built on one shared --radius
          variable. The public site barely rounds anything - this scopes a
          much sharper radius to just the admin area instead of overriding
          every single rounded-* class by hand. */}
      <style>{`.admin-scope { --radius: 2px; }`}</style>
      {/* Desktop sidebar */}
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-56 overflow-y-auto border-r border-sidebar-border bg-sidebar py-6 sm:block">
        <div className="mb-8 flex items-center justify-between px-5">
          <Link to="/admin" className="font-[family-name:var(--font-anton)] text-lg tracking-wide text-sidebar-foreground">
            Juowle Admin
          </Link>
          <ThemeToggle />
        </div>
        <SidebarNav />
      </aside>

      {/* Desktop top bar - fixed, like the sidebar, so only the page content scrolls. */}
      <header className="fixed left-56 right-0 top-0 z-20 hidden h-14 items-center justify-between gap-4 border-b border-border bg-background/85 px-10 backdrop-blur-md sm:flex">
        <p className="font-[family-name:var(--font-anton)] text-lg uppercase tracking-wide text-foreground">{section}</p>
        <div className="flex items-center gap-3 text-xs text-muted-foreground">
          <span className="max-w-[16rem] truncate">{user.email}</span>
          <Link to="/" className="underline-offset-4 hover:text-foreground hover:underline">
            View site
          </Link>
        </div>
      </header>

      {/* Mobile top bar */}
      <div className="fixed inset-x-0 top-0 z-40 flex items-center justify-between border-b border-sidebar-border bg-sidebar px-4 py-3 sm:hidden">
        <button
          type="button"
          onClick={() => setMobileNavOpen(true)}
          aria-label="Open menu"
          className="grid size-9 place-items-center rounded-full text-sidebar-foreground/70 hover:bg-sidebar-accent"
        >
          <Menu className="size-5" />
        </button>
        <Link to="/admin" className="font-[family-name:var(--font-anton)] text-base tracking-wide text-sidebar-foreground">
          Juowle Admin
        </Link>
        <ThemeToggle />
      </div>

      {/* Mobile nav overlay */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-50 sm:hidden">
          <button
            type="button"
            aria-label="Close menu"
            className="absolute inset-0 bg-black/50"
            onClick={() => setMobileNavOpen(false)}
          />
          <div className="absolute inset-y-0 left-0 w-64 bg-sidebar py-6 shadow-xl">
            <div className="mb-8 flex items-center justify-between px-5">
              <span className="font-[family-name:var(--font-anton)] text-lg tracking-wide text-sidebar-foreground">
                Juowle Admin
              </span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                aria-label="Close menu"
                className="grid size-8 place-items-center rounded-full text-sidebar-foreground/60 hover:bg-sidebar-accent"
              >
                <X className="size-4" />
              </button>
            </div>
            <SidebarNav onNavigate={() => setMobileNavOpen(false)} />
          </div>
        </div>
      )}

      <main className="min-w-0 px-5 py-6 pt-20 sm:ml-56 sm:px-10 sm:pb-10 sm:pt-24">
        {indexError && (
          <div role="alert" className="mb-5 flex items-start justify-between gap-4 rounded-[3px] border border-amber-500/50 bg-amber-500/10 px-4 py-3 text-sm text-foreground">
            <p>
              Saved - but the public <strong>search index could not be updated</strong> ({indexError}), so the new song will not show up in search. Use <em>Rebuild</em> on the Dashboard, and check that the <code>meta/publicIndex</code> rule is published.
            </p>
            <button type="button" onClick={() => setIndexError('')} className="shrink-0 text-xs underline underline-offset-4">
              Dismiss
            </button>
          </div>
        )}
        <Outlet />
      </main>
    </div>
  );
}
