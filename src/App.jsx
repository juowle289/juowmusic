import { Suspense, lazy, useEffect } from 'react';
import { BrowserRouter, Navigate, Routes, Route, useLocation } from 'react-router-dom';
import AppLayout from '@/layouts/AppLayout';
import HomePage from '@/pages/HomePage';
import LyricPage from '@/pages/LyricPage';
import NotFoundPage from '@/pages/NotFoundPage';
import LegalPage from '@/pages/LegalPage';
import ErrorBoundary from '@/components/ErrorBoundary';
import MusicLoader from '@/components/MusicLoader';
import AuthModal from '@/components/auth/AuthModal';
import TasteOnboarding from '@/components/onboarding/TasteOnboarding';
import { AuthModalProvider, useAuthModal } from '@/context/AuthModalContext';

// Code-split the heaviest pages: ArtistPage (large per-artist JSON payloads)
// and ProfilePage (pulls in recharts, which is a sizeable chart library that
// most visits to the site never touch). Splitting these out of the main
// bundle means the very first load - Home / a lyric page - ships noticeably
// less JS.
const ArtistPage = lazy(() => import('@/pages/ArtistPage'));
const ProfilePage = lazy(() => import('@/pages/ProfilePage'));
const ExplorePage = lazy(() => import('@/pages/ExplorePage'));
const LyricSyncTool = lazy(() => import('@/pages/LyricSyncTool'));
const PartyPage = lazy(() => import('@/pages/PartyPage'));

// Everything under /admin: nobody but a signed-in admin ever hits this, so
// it stays entirely out of the main bundle.
const AdminLayout = lazy(() => import('@/layouts/AdminLayout'));
const AdminDashboard = lazy(() => import('@/pages/admin/AdminDashboard'));
const AdminSongsList = lazy(() => import('@/pages/admin/AdminSongsList'));
const AdminSongForm = lazy(() => import('@/pages/admin/AdminSongForm'));
const AdminArtistsList = lazy(() => import('@/pages/admin/AdminArtistsList'));
const AdminArtistForm = lazy(() => import('@/pages/admin/AdminArtistForm'));
const AdminReports = lazy(() => import('@/pages/admin/AdminReports'));
const AdminParties = lazy(() => import('@/pages/admin/AdminParties'));
const AdminNotFound = lazy(() => import('@/pages/admin/AdminNotFound'));
const AdminCountries = lazy(() => import('@/pages/admin/AdminCountries'));
const AdminUsers = lazy(() => import('@/pages/admin/AdminUsers'));
const AdminComments = lazy(() => import('@/pages/admin/AdminComments'));
const AdminAuditLog = lazy(() => import('@/pages/admin/AdminAuditLog'));

function LazyFallback() {
  return (
    <div className="flex min-h-dvh items-center justify-center bg-black">
      <MusicLoader />
    </div>
  );
}

/** Re-arms the error boundary on every navigation, so one broken page can't
 * leave "Something went wrong" stuck on all the others. */
function RoutedBoundary({ children }) {
  const { pathname } = useLocation();
  return <ErrorBoundary resetKey={pathname}>{children}</ErrorBoundary>;
}

/** /import used to be a page of its own; it is now the Import tab of the Profile page. The old address
 * stays valid because it is also the redirect URI registered with Spotify (the OAuth code in the
 * query string is passed on). */
function ImportRedirect() {
  const { search } = useLocation();
  return <Navigate to={`/profile?tab=import${search ? `&${search.slice(1)}` : ''}`} replace />;
}

/** Log in / Sign up are a popup now, not pages. The old /login and /signup URLs (bookmarks, links
 * from elsewhere in the app) still work: they go to the home page and open the popup. */
function AuthRedirect({ view }) {
  const { openAuth } = useAuthModal();
  useEffect(() => {
    openAuth(view);
  }, [openAuth, view]);
  return <Navigate to="/" replace />;
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthModalProvider>
      <RoutedBoundary>
      <Routes>
        <Route element={<AppLayout />}>
          <Route path="/" element={<HomePage />} />
          <Route
            path="/artist/:slug"
            element={
              <Suspense fallback={<LazyFallback />}>
                <ArtistPage />
              </Suspense>
            }
          />
          <Route path="/lyrics/:slug" element={<LyricPage />} />
          <Route
            path="/explore"
            element={
              <Suspense fallback={<LazyFallback />}>
                <ExplorePage />
              </Suspense>
            }
          />
          <Route path="/import" element={<ImportRedirect />} />
          <Route
            path="/party/:partyId"
            element={
              <Suspense fallback={<LazyFallback />}>
                <PartyPage />
              </Suspense>
            }
          />
          <Route
            path="/profile"
            element={
              <Suspense fallback={<LazyFallback />}>
                <ProfilePage />
              </Suspense>
            }
          />
          <Route path="terms" element={<LegalPage kind="terms" />} />
          <Route path="privacy" element={<LegalPage kind="privacy" />} />
          <Route path="cookies" element={<LegalPage kind="cookies" />} />
          <Route path="*" element={<NotFoundPage />} />
        </Route>

        <Route path="/login" element={<AuthRedirect view="login" />} />
        <Route path="/signup" element={<AuthRedirect view="signup" />} />

        <Route
          path="/tools/lyric-sync/:slug"
          element={
            <Suspense fallback={<LazyFallback />}>
              <LyricSyncTool />
            </Suspense>
          }
        />

        <Route
          path="/admin"
          element={
            <Suspense fallback={<LazyFallback />}>
              <AdminLayout />
            </Suspense>
          }
        >
          <Route index element={<AdminDashboard />} />
          <Route path="songs" element={<AdminSongsList />} />
          <Route path="songs/:id" element={<AdminSongForm />} />
          <Route path="artists" element={<AdminArtistsList />} />
          <Route path="artists/:id" element={<AdminArtistForm />} />
          <Route path="countries" element={<AdminCountries />} />
          <Route path="reports" element={<AdminReports />} />
          <Route path="parties" element={<AdminParties />} />
          <Route path="users" element={<AdminUsers />} />
          <Route path="comments" element={<AdminComments />} />
          <Route path="audit-log" element={<AdminAuditLog />} />
          <Route path="*" element={<AdminNotFound />} />
        </Route>
      </Routes>
      </RoutedBoundary>
      <AuthModal />
      <TasteOnboarding />
      </AuthModalProvider>
    </BrowserRouter>
  );
}
