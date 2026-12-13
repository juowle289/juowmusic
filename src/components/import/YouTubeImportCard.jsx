import { useEffect, useState } from 'react';
import { AlertTriangle, Check, ListPlus, Loader2, Play, Plus, Search } from 'lucide-react';
import { cleanTrackTitle, explainUnsupportedYouTubeLink, fetchYouTubePlaylist, fetchYouTubeVideo, parseYouTubeInput, parseYouTubePlaylist } from '@/lib/integrations/youtube';
import { fetchLyrics } from '@/lib/integrations/lrclib';
import { importFromYouTube } from '@/lib/integrations/adapter';
import { useImportsStore } from '@/lib/integrations/importsStore';
import { handleImageError } from '@/lib/imageFallback';
import { cn } from '@/lib/utils';

const field = 'h-10 w-full rounded-[4px] border border-page-fg/20 bg-transparent px-3 text-sm text-juow-soft outline-none placeholder:text-juow-soft/35 focus:border-juow-accent';
const fmt = (s) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

const LYRICS_CHIP = {
  loading: ['Checking lyrics…', 'text-juow-soft/50'],
  synced: ['Synced lyrics found', 'text-emerald-500'],
  plain: ['Lyrics found (not timed)', 'text-amber-500'],
  none: ['No lyrics found', 'text-juow-soft/50'],
  error: ['Lyrics service unavailable', 'text-juow-soft/50'],
};

/**
 * Shown while a playlist / album is being read. Big ones need several round trips to YouTube
 * (50 videos per page, then their lengths), so the person is told what is going on and roughly how
 * long it can take, with a running clock - a frozen-looking page reads as "broken".
 */
function ImportProgress({ label }) {
  const [seconds, setSeconds] = useState(0);
  useEffect(() => {
    const t0 = Date.now();
    const id = setInterval(() => setSeconds(Math.floor((Date.now() - t0) / 1000)), 500);
    return () => clearInterval(id);
  }, []);
  const message =
    seconds < 4
      ? 'Contacting YouTube…'
      : seconds < 12
        ? `Reading the track list of this ${label}…`
        : seconds < 30
          ? 'Larger lists can take 15–30 seconds. Almost there…'
          : 'Still working - YouTube is slow right now. This can take up to a minute.';
  return (
    <div className="mt-5 rounded-[4px] border border-page-fg/15 p-4" role="status" aria-live="polite">
      <div className="flex items-center justify-between gap-3 text-sm text-juow-soft">
        <span className="flex items-center gap-2">
          <Loader2 className="size-4 animate-spin text-juow-accent" /> {message}
        </span>
        <span className="font-mono text-xs tabular-nums text-juow-soft/50">{seconds}s</span>
      </div>
      <div className="mt-3 h-1 overflow-hidden rounded-full bg-page-fg/10">
        <div className="h-full w-1/3 animate-[import-slide_1.4s_ease-in-out_infinite] rounded-full bg-juow-accent" />
      </div>
      <p className="mt-2 text-xs text-juow-soft/45">Expected 5–30 seconds depending on length. Keep this page open.</p>
    </div>
  );
}

/** Paste a YouTube link -> metadata (YouTube Data API) + cleaned title/artist + a lyrics probe (LRCLIB). */
export default function YouTubeImportCard({ onPlay }) {
  const items = useImportsStore((s) => s.items);
  const add = useImportsStore((s) => s.add);
  const addMany = useImportsStore((s) => s.addMany);
  const [playlist, setPlaylist] = useState(null); // { title, total, truncated, items, picked:Set }
  const [savedCount, setSavedCount] = useState(0);
  const [loadingKind, setLoadingKind] = useState(''); // 'album' | 'playlist' while one is being read
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [video, setVideo] = useState(null);
  const [start, setStart] = useState(0);
  const [title, setTitle] = useState('');
  const [artist, setArtist] = useState('');
  const [lyrics, setLyrics] = useState('loading');

  const probeLyrics = async (t, a, d) => {
    setLyrics('loading');
    try {
      const data = await fetchLyrics({ title: t, artist: a, durationSec: d });
      setLyrics(!data.found ? 'none' : data.lines?.length ? 'synced' : 'plain');
    } catch {
      setLyrics('error');
    }
  };

  const loadPlaylist = async (listId) => {
    setError('');
    setVideo(null);
    setSavedCount(0);
    setBusy(true);
    setLoadingKind(listId.startsWith('OLAK5uy_') ? 'album' : 'playlist');
    try {
      const data = await fetchYouTubePlaylist(listId);
      if (data.items.length === 0) return setError('That playlist has no videos that can be imported.');
      setPlaylist({ ...data, picked: new Set(data.items.filter((v) => v.playable).map((v) => v.videoId)) });
    } catch (err) {
      setError(err.message || 'Could not read that playlist.');
    } finally {
      setBusy(false);
      setLoadingKind('');
    }
  };

  const togglePick = (id) =>
    setPlaylist((pl) => {
      const picked = new Set(pl.picked);
      if (picked.has(id)) picked.delete(id);
      else picked.add(id);
      return { ...pl, picked };
    });

  const savePlaylist = () => {
    const chosen = playlist.items.filter((v) => playlist.picked.has(v.videoId));
    addMany(
      chosen.map((v) => {
        const c = cleanTrackTitle(v.title, v.channelTitle);
        return importFromYouTube(v, { title: c.title || v.title, artist: c.artist || v.channelTitle, album: playlist.kind === 'album' ? playlist.title : '' });
      }),
    );
    setSavedCount(chosen.length);
  };

  const lookUp = async (e) => {
    e.preventDefault();
    setError('');
    setVideo(null);
    setPlaylist(null);
    const parsed = parseYouTubeInput(input);
    const listId = parseYouTubePlaylist(input);
    if (!parsed && listId) return loadPlaylist(listId);
    const unsupported = explainUnsupportedYouTubeLink(input);
    if (unsupported) {
      setError(unsupported);
      return;
    }
    if (!parsed) {
      setError('That does not look like a YouTube video or playlist link.');
      return;
    }
    setBusy(true);
    try {
      const v = await fetchYouTubeVideo(parsed.videoId);
      const cleaned = cleanTrackTitle(v.title, v.channelTitle);
      setVideo(v);
      setStart(parsed.start);
      setTitle(cleaned.title);
      setArtist(cleaned.artist);
      probeLyrics(cleaned.title, cleaned.artist, v.durationSec);
    } catch (err) {
      setError(err.message || 'Could not look that video up.');
    } finally {
      setBusy(false);
    }
  };

  const item = video ? importFromYouTube(video, { title: title.trim() || video.title, artist: artist.trim(), start }) : null;
  const saved = item && items.some((i) => i.id === item.id);
  const [chipText, chipTone] = LYRICS_CHIP[lyrics];

  return (
    <section className="rounded-[4px] border border-page-fg/15 bg-page-fg/[0.04] p-5">
      <h2 className="font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide text-juow-soft">From YouTube</h2>
      <p className="mt-1 text-sm text-juow-soft/55">Paste a video, a public playlist, or a YouTube Music album / playlist. Title, cover and length come from YouTube; lyrics from LRCLIB. A <code className="rounded bg-page-fg/10 px-1">?t=90</code> start time in a video link is kept.</p>

      <form onSubmit={lookUp} className="mt-4 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="YouTube / YouTube Music: video, album or playlist link" aria-label="YouTube link" className={field} />
        <button type="submit" disabled={busy || !input.trim()} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-[4px] bg-juow-accent px-4 text-xs font-semibold uppercase tracking-wider text-black disabled:opacity-40">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Look up
        </button>
      </form>
      {parseYouTubeInput(input) && parseYouTubePlaylist(input) && (
        <button type="button" onClick={() => loadPlaylist(parseYouTubePlaylist(input))} disabled={busy} className="mt-2 inline-flex items-center gap-1.5 text-xs text-juow-accent underline underline-offset-4 hover:no-underline">
          <ListPlus className="size-3.5" /> This link is inside a playlist - import the whole playlist instead
        </button>
      )}
      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}

      {busy && loadingKind && <ImportProgress label={loadingKind} />}

      {playlist && (
        <div className="mt-5 rounded-[4px] border border-page-fg/15">
          <div className="flex items-center justify-between gap-3 border-b border-page-fg/10 px-3 py-2.5">
            <div className="min-w-0">
              <p className="truncate text-sm font-medium text-juow-soft">
                <span className="mr-2 rounded-[2px] bg-juow-accent/15 px-1.5 py-0.5 text-[0.62rem] font-semibold uppercase tracking-wider text-juow-accent">{playlist.kind === 'album' ? 'Album' : 'Playlist'}</span>
                {playlist.title || (playlist.kind === 'album' ? 'Album' : 'Playlist')}
              </p>
              <p className="text-xs text-juow-soft/50">
                {playlist.items.length} of {playlist.total} videos
                {playlist.truncated ? ` (the first ${playlist.items.length})` : ''}
              </p>
            </div>
            <div className="flex shrink-0 gap-3 text-xs text-juow-soft/60">
              <button type="button" onClick={() => setPlaylist((pl) => ({ ...pl, picked: new Set(pl.items.filter((v) => v.playable).map((v) => v.videoId)) }))} className="hover:text-juow-accent">All</button>
              <button type="button" onClick={() => setPlaylist((pl) => ({ ...pl, picked: new Set() }))} className="hover:text-juow-accent">None</button>
            </div>
          </div>
          <ul className="max-h-80 divide-y divide-page-fg/10 overflow-y-auto">
            {playlist.items.map((v) => (
              <li key={v.videoId} className={cn('flex items-center gap-3 px-3 py-2', !v.playable && 'opacity-50')}>
                <input type="checkbox" checked={playlist.picked.has(v.videoId)} disabled={!v.playable} onChange={() => togglePick(v.videoId)} aria-label={`Select ${v.title}`} className="size-4 accent-[var(--color-juow-accent)]" />
                <img src={v.thumbnail} alt="" onError={handleImageError} className="aspect-video w-16 shrink-0 rounded-[2px] object-cover" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-xs text-juow-soft">{v.title}</p>
                  <p className="truncate text-[0.7rem] text-juow-soft/50">
                    {v.channelTitle} · {fmt(v.durationSec)}
                    {!v.playable && ' · cannot be played here'}
                  </p>
                </div>
              </li>
            ))}
          </ul>
          <div className="flex items-center justify-between gap-3 border-t border-page-fg/10 px-3 py-2.5">
            <p className="text-xs text-emerald-500">{savedCount > 0 ? `Saved ${savedCount} to My imports.` : ''}</p>
            <button type="button" onClick={savePlaylist} disabled={playlist.picked.size === 0} className="inline-flex h-9 items-center gap-2 rounded-[4px] bg-juow-accent px-4 text-xs font-semibold uppercase tracking-wider text-black disabled:opacity-40">
              <Plus className="size-3.5" /> Save {playlist.picked.size} to my imports
            </button>
          </div>
        </div>
      )}

      {video && item && (
        <div className="mt-5 rounded-[4px] border border-page-fg/15 p-3">
          <div className="flex gap-3">
            <img src={video.thumbnail} alt="" onError={handleImageError} className="aspect-video w-32 shrink-0 rounded-[2px] object-cover" />
            <div className="min-w-0 flex-1 text-sm">
              <p className="line-clamp-2 text-juow-soft/80">{video.title}</p>
              <p className="mt-1 truncate text-xs text-juow-soft/50">
                {video.channelTitle} · {fmt(video.durationSec)}
                {start > 0 && ` · starts at ${fmt(start)}`}
              </p>
              <p className={cn('mt-1 text-xs', chipTone)}>{chipText}</p>
            </div>
          </div>

          {!video.playable && (
            <p className="mt-3 flex items-start gap-2 rounded-[4px] border border-amber-500/40 bg-amber-500/10 p-2.5 text-xs text-juow-soft">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0 text-amber-500" />
              {video.regionBlocked
                ? 'This video is blocked in your region.'
                : video.ageRestricted
                  ? 'Age-restricted videos cannot be played outside YouTube.'
                  : 'The owner does not allow this video to be played on other sites.'}{' '}
              You can still save it and match another upload later.
            </p>
          )}

          <div className="mt-4 grid gap-2 sm:grid-cols-2">
            <label className="text-[0.68rem] font-semibold uppercase tracking-wider text-juow-soft/50">
              Title
              <input value={title} onChange={(e) => setTitle(e.target.value)} className={cn(field, 'mt-1 font-normal normal-case tracking-normal')} />
            </label>
            <label className="text-[0.68rem] font-semibold uppercase tracking-wider text-juow-soft/50">
              Artist
              <input value={artist} onChange={(e) => setArtist(e.target.value)} className={cn(field, 'mt-1 font-normal normal-case tracking-normal')} />
            </label>
          </div>
          <p className="mt-1.5 text-[0.7rem] text-juow-soft/45">Cleaned from the video title - fix it if it guessed wrong, then re-check the lyrics.</p>

          <div className="mt-4 flex flex-wrap items-center gap-2">
            <button type="button" disabled={!video.playable} onClick={() => onPlay(item)} className="inline-flex h-9 items-center gap-2 rounded-[4px] bg-juow-accent px-4 text-xs font-semibold uppercase tracking-wider text-black disabled:opacity-40">
              <Play className="size-3.5 fill-current" /> Play
            </button>
            <button type="button" disabled={saved} onClick={() => add(item)} className="inline-flex h-9 items-center gap-2 rounded-[4px] border border-page-fg/25 px-4 text-xs font-semibold uppercase tracking-wider text-juow-soft hover:border-juow-accent disabled:opacity-60">
              {saved ? <Check className="size-3.5" /> : <Plus className="size-3.5" />} {saved ? 'Saved' : 'Save to my imports'}
            </button>
            <button type="button" onClick={() => probeLyrics(title, artist, video.durationSec)} className="text-xs text-juow-soft/55 underline underline-offset-4 hover:text-juow-accent">
              Re-check lyrics
            </button>
          </div>
        </div>
      )}
    </section>
  );
}
