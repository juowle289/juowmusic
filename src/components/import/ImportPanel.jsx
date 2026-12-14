import { useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import YouTubeImportCard from '@/components/import/YouTubeImportCard';
import SpotifyImportCard from '@/components/import/SpotifyImportCard';
import ImportedList from '@/components/import/ImportedList';
import YouTubeStage from '@/components/import/YouTubeStage';
import { completeSpotifyLogin } from '@/lib/integrations/spotify';
import { searchYouTubeForTrack } from '@/lib/integrations/youtube';
import { useImportsStore } from '@/lib/integrations/importsStore';
import { useAuth } from '@/context/AuthContext';

/**
 * Import music - lives inside the Profile page (the "Import music" tab):
 *   YouTube / YouTube Music link (video, album, playlist)  -> metadata + lyrics probe
 *   Spotify                                                  -> your own playlist's track list
 *   Play                                                     -> YouTube's player + synced lyrics
 * Spotify sends the browser back to /import?code=..., which forwards here with the code intact;
 * this panel finishes the sign-in and then cleans the address bar.
 */
export default function ImportPanel() {
  const { user } = useAuth();
  const location = useLocation();
  const navigate = useNavigate();
  const setUser = useImportsStore((s) => s.setUser);
  const update = useImportsStore((s) => s.update);
  const [stage, setStage] = useState(null);
  const [spotifyKey, setSpotifyKey] = useState(0);
  const [spotifyNotice, setSpotifyNotice] = useState('');
  const handledOAuth = useRef(false);
  const stageRef = useRef(null);

  // Pressing play far down My imports brings the player into view.
  useEffect(() => {
    if (stage) stageRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [stage?.id, stage?.videoId]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    setUser(user?.uid ?? null);
  }, [user, setUser]);

  useEffect(() => {
    if (handledOAuth.current || !/[?&](code|error)=/.test(location.search)) return;
    handledOAuth.current = true;
    completeSpotifyLogin(location.search)
      .catch((e) => setSpotifyNotice(e.message))
      .finally(() => {
        setSpotifyKey((k) => k + 1);
        navigate('/profile?tab=import', { replace: true }); // drop the one-time code from the address bar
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
    <div>
      <p className="max-w-2xl text-sm text-juow-soft/60">
        Not in the catalogue? Paste a YouTube or YouTube Music link, or pull the list from one of your Spotify playlists. Songs play through YouTube&apos;s own player, with lyrics that follow along.
      </p>

      {stage && (
        <div ref={stageRef} className="mt-8 scroll-mt-24">
          <YouTubeStage key={`${stage.id}-${stage.videoId}`} item={stage} onClose={() => setStage(null)} onRematch={rematch} />
        </div>
      )}

      <div className="mt-8 grid gap-6 xl:grid-cols-2">
        <YouTubeImportCard onPlay={setStage} />
        <SpotifyImportCard refreshKey={spotifyKey} notice={spotifyNotice} />
      </div>

      <div className="mt-10">
        <ImportedList onPlay={setStage} />
      </div>
    </div>
  );
}
