import { useState } from 'react';
import { AlertTriangle, Check, Loader2, Play, Plus, Search } from 'lucide-react';
import { cleanTrackTitle, fetchYouTubeVideo, parseYouTubeInput } from '@/lib/integrations/youtube';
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

/** Paste a YouTube link -> metadata (YouTube Data API) + cleaned title/artist + a lyrics probe (LRCLIB). */
export default function YouTubeImportCard({ onPlay }) {
  const items = useImportsStore((s) => s.items);
  const add = useImportsStore((s) => s.add);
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

  const lookUp = async (e) => {
    e.preventDefault();
    setError('');
    setVideo(null);
    const parsed = parseYouTubeInput(input);
    if (!parsed) {
      setError(/list=/.test(input) && !/v=/.test(input) ? 'That is a playlist link - paste the link of a single video.' : 'That does not look like a YouTube video link.');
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
      <h2 className="font-[family-name:var(--font-anton)] text-2xl uppercase tracking-wide text-juow-soft">From a YouTube link</h2>
      <p className="mt-1 text-sm text-juow-soft/55">Title, cover and length come from YouTube; lyrics from LRCLIB. A <code className="rounded bg-page-fg/10 px-1">?t=90</code> start time in the link is kept.</p>

      <form onSubmit={lookUp} className="mt-4 flex gap-2">
        <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="https://www.youtube.com/watch?v=…" aria-label="YouTube link" className={field} />
        <button type="submit" disabled={busy || !input.trim()} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-[4px] bg-juow-accent px-4 text-xs font-semibold uppercase tracking-wider text-black disabled:opacity-40">
          {busy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Look up
        </button>
      </form>
      {error && <p className="mt-3 text-sm text-red-500">{error}</p>}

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
