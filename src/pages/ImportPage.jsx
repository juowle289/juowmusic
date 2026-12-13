import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { motion } from 'framer-motion';
import { ArrowLeft } from 'lucide-react';
import SiteFooter from '@/components/SiteFooter';
import YouTubeImportCard from '@/components/import/YouTubeImportCard';
import SpotifyImportCard from '@/components/import/SpotifyImportCard';
import ImportedList from '@/components/import/ImportedList';
import YouTubeStage from '@/components/import/YouTubeStage';
import { completeSpotifyLogin } from '@/lib/integrations/spotify';
import { searchYouTubeForTrack } from '@/lib/integrations/youtube';
import { useImportsStore } from '@/lib/integrations/importsStore';
import { useAuth } from '@/context/AuthContext';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const EASE = [0.22, 1, 0.36, 1];

/**
 * /import - bring songs in from outside the catalogue.
 *   YouTube link  -> metadata (YouTube Data API) + lyrics probe (LRCLIB)
 *   Spotify list  -> your own playlist's track list (Spotify Web API, PKCE)
 *   Play          -> YouTube's embedded player + LRCLIB synced lyrics
 * This page is also Spotify's OAuth redirect target (?code=...).
 */
export default function ImportPage() {
  useDocumentTitle('Juowle | Import music');
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const setUser = useImportsStore((s) => s.setUser);
  const update = useImportsStore((s) => s.update);
  const [stage, setStage] = useState(null);
  const [spotifyKey, setSpotifyKey] = useState(0);
  const [spotifyNotice, setSpotifyNotice] = useState('');
  const handledOAuth = useRef(false);
  // Back to wherever the person came from (e.g. the Profile page); a direct visit has nowhere to go back to.
  const goBack = () => (location.key !== 'default' ? navigate(-1) : navigate('/'));

  useEffect(() => {
    setUser(user?.uid ?? null);
  }, [user, setUser]);

  // Spotify sends the browser back here with ?code=... (or ?error=...).
  useEffect(() => {
    if (handledOAuth.current || !/[?&](code|error)=/.test(location.search)) return;
    handledOAuth.current = true;
    completeSpotifyLogin(location.search)
      .catch((e) => setSpotifyNotice(e.message))
      .finally(() => {
        setSpotifyKey((k) => k + 1);
        navigate('/import', { replace: true }); // drop the one-time code from the address bar
      });
  }, [location.search, navigate]);

  // "Find another version": the playing upload was blocked/removed - take the next best candidate.
  const rematch = async (item) => {
    try {
      const results = await searchYouTubeForTrack({ title: item.title, artist: item.artist, durationSec: item.durationSec });
      const next = results.find((r) => r.videoId !== item.videoId);
      if (!next) return;
      const patch = { videoId: next.videoId, channelTitle: next.channelTitle, matchStatus: 'ready', start: 0 };
      if (useImportsStore.getState().items.some((i) => i.id === item.id)) update(item.id, patch);
      setStage({ ...item, ...patch });
    } catch {
      /* the stage already shows why playback failed */
    }
  };

  return (
    <div className="min-h-screen bg-page text-juow-soft">
      <main className="mx-auto max-w-7xl px-4 pb-32 pt-28 sm:px-8">
        <header>
          <button
            type="button"
            onClick={goBack}
            className="mb-6 inline-flex items-center gap-2 text-sm text-juow-soft/60 transition-colors hover:text-juow-accent"
          >
            <ArrowLeft className="size-4" /> Back
          </button>
          <motion.p initial={{ opacity: 0, y: 10 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.6, ease: EASE }} className="text-xs font-semibold uppercase tracking-[0.3em] text-juow-accent">
            Import
          </motion.p>
          <motion.h1 initial={{ opacity: 0, y: 24 }} animate={{ opacity: 1, y: 0 }} transition={{ duration: 0.8, ease: EASE, delay: 0.05 }} className="mt-3 font-[family-name:var(--font-anton)] text-[clamp(2.75rem,8vw,6.5rem)] uppercase leading-[0.92] tracking-tight">
            Bring your own music
          </motion.h1>
          <p className="mt-4 max-w-2xl text-juow-soft/60">Not in the catalogue? Paste a YouTube link, or pull the list from one of your Spotify playlists. Songs play through YouTube&apos;s own player, with lyrics that follow along.</p>
        </header>

        {stage && (
          <div className="mt-10">
            <YouTubeStage key={`${stage.id}-${stage.videoId}`} item={stage} onClose={() => setStage(null)} onRematch={rematch} />
          </div>
        )}

        <div className="mt-10 grid gap-6 lg:grid-cols-2">
          <YouTubeImportCard onPlay={setStage} />
          <SpotifyImportCard refreshKey={spotifyKey} notice={spotifyNotice} />
        </div>

        <div className="mt-12">
          <ImportedList onPlay={setStage} />
        </div>
      </main>
      <SiteFooter dark />
    </div>
  );
}
