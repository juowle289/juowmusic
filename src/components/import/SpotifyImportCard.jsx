import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, LogOut } from 'lucide-react';
import {
  disconnectSpotify,
  getMyPlaylists,
  getPlaylistTracks,
  isSpotifyConnected,
  spotifyConfigured,
  spotifyRedirectUri,
  startSpotifyLogin,
} from '@/lib/integrations/spotify';
import { importFromSpotify } from '@/lib/integrations/adapter';
import { useImportsStore } from '@/lib/integrations/importsStore';
import { handleImageError } from '@/lib/imageFallback';

/**
 * Optional: bring in the track LIST of one of the user's own Spotify playlists.
 * Only metadata is saved (title, artists, album, length, cover, a link back to
 * Spotify); the audio is matched to YouTube afterwards, per song, on demand.
 * `refreshKey` bumps after the OAuth redirect so the card re-reads the session.
 */
export default function SpotifyImportCard({ refreshKey, notice }) {
  const addMany = useImportsStore((s) => s.addMany);
  const [connected, setConnected] = useState(() => isSpotifyConnected());
  const [playlists, setPlaylists] = useState(null);
  const [busy, setBusy] = useState('');
  const [error, setError] = useState(notice || '');
  const [done, setDone] = useState('');

  useEffect(() => {
    setConnected(isSpotifyConnected());
    setError(notice || '');
  }, [refreshKey, notice]);

  useEffect(() => {
    if (!connected || playlists) return;
    let cancelled = false;
    setBusy('playlists');
    getMyPlaylists()
      .then((p) => !cancelled && setPlaylists(p))
      .catch((e) => {
        if (cancelled) return;
        setError(e.message);
        if (e.code === 'expired') setConnected(false);
      })
      .finally(() => !cancelled && setBusy(''));
    return () => {
      cancelled = true;
    };
  }, [connected, playlists]);

  const importPlaylist = async (p) => {
    setError('');
    setDone('');
    setBusy(p.id);
    try {
      const tracks = await getPlaylistTracks(p.id);
      if (tracks.length === 0) setError('No tracks could be read from that playlist. (Spotify only returns the tracks of playlists you own or collaborate on.)');
      else {
        addMany(tracks.map(importFromSpotify));
        setDone(`Added ${tracks.length} track${tracks.length === 1 ? '' : 's'} from "${p.name}". Match them to YouTube in the list below.`);
      }
    } catch (e) {
      setError(e.message);
    } finally {
      setBusy('');
    }
  };

  const disconnect = () => {
    disconnectSpotify();
    setConnected(false);
    setPlaylists(null);
    setDone('');
  };

  return (
    <section className="rounded-[4px] border border-page-fg/15 bg-page-fg/[0.04] p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <div>
          <h2 className="font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide text-juow-soft">From Spotify</h2>
          <p className="mt-1 text-sm text-juow-soft/55">Import the track list of one of <em>your own</em> playlists. Nothing is written back to Spotify.</p>
        </div>
        {connected && (
          <button type="button" onClick={disconnect} className="inline-flex shrink-0 items-center gap-1.5 text-xs text-juow-soft/55 hover:text-juow-accent">
            <LogOut className="size-3.5" /> Disconnect
          </button>
        )}
      </div>

      {!spotifyConfigured ? (
        <p className="mt-4 rounded-[4px] border border-dashed border-page-fg/25 p-3 text-sm text-juow-soft/55">Spotify import is not enabled on this deployment.</p>
      ) : !connected ? (
        <div className="mt-4">
          <button type="button" onClick={() => startSpotifyLogin().catch((e) => setError(e.message))} className="inline-flex h-10 items-center gap-2 rounded-[4px] bg-[#1db954] px-4 text-xs font-semibold uppercase tracking-wider text-black hover:brightness-110">
            Connect Spotify
          </button>
          <p className="mt-3 text-xs leading-relaxed text-juow-soft/45">
            Read-only access to your playlists. We keep the access token for this tab only and never store your Spotify password or a refresh token. Redirect: <code className="break-all">{spotifyRedirectUri()}</code>
          </p>
        </div>
      ) : (
        <div className="mt-4">
          {busy === 'playlists' && (
            <p className="flex items-center gap-2 text-sm text-juow-soft/55">
              <Loader2 className="size-4 animate-spin" /> Loading your playlists…
            </p>
          )}
          {playlists && playlists.length === 0 && <p className="text-sm text-juow-soft/55">No playlists found on this account.</p>}
          {playlists && playlists.length > 0 && (
            <ul className="max-h-72 divide-y divide-page-fg/10 overflow-y-auto rounded-[4px] border border-page-fg/15" style={{ scrollbarWidth: 'thin' }}>
              {playlists.map((p) => (
                <li key={p.id} className="flex items-center gap-3 px-3 py-2">
                  <img src={p.image} alt="" onError={handleImageError} className="size-10 shrink-0 rounded-[2px] bg-page-fg/10 object-cover" />
                  <div className="min-w-0 flex-1">
                    <p className="truncate text-sm text-juow-soft">{p.name}</p>
                    <a href={p.url} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-[0.7rem] text-juow-soft/45 hover:text-juow-accent">
                      {p.total} tracks · Open in Spotify <ExternalLink className="size-3" />
                    </a>
                  </div>
                  <button type="button" disabled={Boolean(busy)} onClick={() => importPlaylist(p)} className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-[4px] border border-page-fg/25 px-3 text-xs font-semibold uppercase tracking-wider text-juow-soft hover:border-juow-accent disabled:opacity-40 sm:h-8">
                    {busy === p.id ? <Loader2 className="size-3.5 animate-spin" /> : 'Import'}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {done && <p className="mt-3 text-sm text-emerald-500">{done}</p>}
      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}
      <p className="mt-4 text-[0.68rem] text-juow-soft/40">Playlist data courtesy of Spotify. Cover art and metadata link back to Spotify.</p>
    </section>
  );
}
