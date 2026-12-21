import { useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertTriangle, CheckCircle2, ListPlus, Loader2, Search, X } from 'lucide-react';
import { ARTISTS_BY_SLUG } from '@/data/artists';
import { commitImport, readAdminIndex, rebuildPublicIndex } from '@/lib/adminData';
import { usePublicSongsStore } from '@/lib/publicSongsCache';
import { usePublicArtistsStore } from '@/lib/publicArtistsCache';
import { planImport } from '@/lib/adminImport';
import { slugify, STATIC_SONG_SLUGS } from '@/lib/slug';
import {
  cleanTrackTitle,
  explainUnsupportedYouTubeLink,
  fetchYouTubePlaylist,
  fetchYouTubeVideo,
  parseYouTubeInput,
  parseYouTubePlaylist,
} from '@/lib/integrations/youtube';
import { fetchLyrics } from '@/lib/integrations/lrclib';
import { buildLyrics } from '@/lib/lrcToLyrics';
import AdminCheckbox from '@/components/admin/AdminCheckbox';
import Pagination from '@/components/admin/Pagination';
import ImportProgress from '@/components/import/ImportProgress';
import { cn } from '@/lib/utils';

const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, '');
/** "A, B (feat)" / "A & B" -> "A": the page an artist's songs hang under. */
const mainArtist = (name) => String(name ?? '').split(/,|&|\sfeat\.?\s|\sft\.?\s|\sx\s/i)[0].replace(/\(.*?\)/g, '').trim();
const fmt = (s) => (s ? `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}` : '–');
const field = 'h-8 w-full min-w-0 rounded-[3px] border border-input bg-transparent px-2 text-sm text-foreground outline-none placeholder:text-muted-foreground focus:border-juow-accent';

async function pool(items, size, worker) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(size, items.length) }, async () => {
      while (i < items.length) {
        const item = items[i];
        i += 1;
        await worker(item); // eslint-disable-line no-await-in-loop
      }
    }),
  );
}

/**
 * Admin: fill the catalogue from YouTube / YouTube Music instead of typing it.
 * Paste a video, a playlist or an album -> review (and fix) title / artist per track -> it creates the
 * missing ARTISTS and the SONGS as drafts, with the cover link, release date and LRCLIB lyrics (timed
 * line by line when LRCLIB has them). No audio is copied from YouTube: open each draft afterwards and
 * upload the MP3 (and your own cover, if you prefer) before publishing.
 */
export default function YouTubeAdminImport({ onClose, onImported }) {
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const [source, setSource] = useState(null); // { kind, title, total, truncated }
  const [rows, setRows] = useState([]);
  const [index, setIndex] = useState(null);
  const [opts, setOpts] = useState({ lyrics: true, cover: true, createArtists: true, publish: true });
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [progress, setProgress] = useState('');
  const [result, setResult] = useState(null);

  useEffect(() => {
    readAdminIndex().then(setIndex).catch(() => setIndex({ songs: [], artists: [] }));
  }, [result]);

  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && !progress && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  // ---- what already exists ----------------------------------------------------------------
  const known = useMemo(() => {
    const list = [
      ...Object.values(ARTISTS_BY_SLUG).map((a) => ({ slug: a.slug, name: a.displayName })),
      ...(index?.artists ?? []).map((a) => ({ slug: a.id, name: a.displayName })),
    ];
    return list;
  }, [index]);
  const artistByName = useMemo(() => new Map(known.map((a) => [norm(a.name), a.slug])), [known]);
  const songSlugs = useMemo(() => new Set([...STATIC_SONG_SLUGS, ...(index?.songs ?? []).map((s) => s.id)]), [index]);

  /** Per row: the slug it would get, whether that already exists, and whether its artist does. */
  const analysed = useMemo(() => {
    const seen = new Set();
    return rows.map((r) => {
      const main = mainArtist(r.artist);
      let slug = slugify(r.title);
      if (seen.has(slug) || (songSlugs.has(slug) && r.artist)) {
        const withArtist = slugify(`${r.title} ${main}`);
        if (!seen.has(withArtist)) slug = withArtist;
      }
      if (r.picked) seen.add(slug);
      return { slug, exists: songSlugs.has(slug), artistKnown: artistByName.has(norm(main)) };
    });
  }, [rows, songSlugs, artistByName]);

  // ---- reading the link --------------------------------------------------------------------
  const readLink = async (listOverride) => {
    setError('');
    setResult(null);
    const unsupported = explainUnsupportedYouTubeLink(input);
    if (unsupported) return setError(unsupported);
    const vid = parseYouTubeInput(input);
    const list = listOverride ?? (vid ? null : parseYouTubePlaylist(input));
    if (!vid && !list) return setError('That does not look like a YouTube video, album or playlist link.');
    setBusy(true);
    try {
      let videos;
      let src;
      if (list) {
        const d = await fetchYouTubePlaylist(list);
        videos = d.items;
        src = { kind: d.kind, title: d.title, total: d.total, truncated: d.truncated };
      } else {
        videos = [await fetchYouTubeVideo(vid.videoId)];
        src = { kind: 'video', title: '' };
      }
      if (videos.length === 0) return setError('Nothing importable was found there.');
      setSource(src);
      setPage(1);
      setRows(
        videos.map((v) => {
          const c = cleanTrackTitle(v.title, v.channelTitle);
          return { id: v.videoId, thumb: v.thumbnail, durationSec: v.durationSec, publishedAt: v.publishedAt, title: c.title || v.title, artist: c.artist || v.channelTitle, picked: true };
        }),
      );
    } catch (err) {
      setError(err.message || 'Could not read that link.');
    } finally {
      setBusy(false);
    }
  };

  const patchRow = (id, patch) => setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  const pickedCount = rows.filter((r, i) => r.picked && !analysed[i]?.exists).length;
  const pageRows = rows.slice((page - 1) * pageSize, page * pageSize);

  // ---- creating the drafts -----------------------------------------------------------------
  const create = async () => {
    setError('');
    setResult(null);
    const chosen = rows.map((r, i) => ({ ...r, ...analysed[i] })).filter((r) => r.picked && !r.exists && r.title.trim() && r.artist.trim());
    if (chosen.length === 0) return;
    try {
      // 1. lyrics (LRCLIB), three at a time
      const lyricsById = new Map();
      if (opts.lyrics) {
        let done = 0;
        setProgress(`Lyrics 0/${chosen.length}`);
        await pool(chosen, 3, async (r) => {
          try {
            lyricsById.set(r.id, buildLyrics(await fetchLyrics({ title: r.title, artist: mainArtist(r.artist), durationSec: r.durationSec })));
          } catch {
            /* a lyrics miss never blocks the song */
          }
          done += 1;
          setProgress(`Lyrics ${done}/${chosen.length}`);
        });
      }

      // 2. artists that do not exist yet
      const byName = new Map(artistByName);
      const knownSlugs = new Set(known.map((a) => a.slug));
      const newArtists = [];
      if (opts.createArtists) {
        chosen.forEach((r) => {
          const name = mainArtist(r.artist);
          const n = norm(name);
          if (!n || byName.has(n)) return;
          const slug = slugify(name);
          if (!slug) return;
          byName.set(n, slug);
          if (!knownSlugs.has(slug)) newArtists.push({ slug, displayName: name, status: opts.publish ? 'published' : 'draft' });
        });
      }
      const artistSummary = { created: 0, errors: [] };
      if (newArtists.length) {
        setProgress(`Creating ${newArtists.length} artist${newArtists.length === 1 ? '' : 's'}…`);
        const artistPlan = planImport('artists', newArtists, {
          existing: new Set((index?.artists ?? []).map((a) => a.id)),
          artists: known,
          countries: [],
          onConflict: 'skip',
          forceDraft: !opts.publish,
        });
        artistPlan.filter((p) => p.action === 'error').forEach((p) => artistSummary.errors.push(`${p.title}: ${p.errors.join(' ')}`));
        artistSummary.created = (await commitImport('artists', artistPlan)).created;
      }

      // 3. songs
      setProgress(`Creating ${chosen.length} song${chosen.length === 1 ? '' : 's'}…`);
      const songRows = chosen.map((r) => {
        const lyr = lyricsById.get(r.id) ?? {};
        return {
          slug: r.slug,
          songTitle: r.title.trim(),
          artistName: r.artist.trim(),
          artistSlug: byName.get(norm(mainArtist(r.artist))) ?? '',
          status: opts.publish ? 'published' : 'draft',
          releaseDate: (r.publishedAt || '').slice(0, 10),
          ...(opts.cover && r.thumb ? { coverSrc: r.thumb } : {}),
          ...lyr,
        };
      });
      const allArtists = [...known, ...newArtists.map((a) => ({ slug: a.slug, name: a.displayName }))];
      const songPlan = planImport('songs', songRows, { existing: songSlugs, artists: allArtists, countries: [], onConflict: 'skip', forceDraft: !opts.publish });
      // planImport only knows the CSV columns, so the YouTube source is added to each plan's data here
      // (plan i <-> chosen[i]). `sourceType` + `videoId` (+ `durationSec`) are the keys the listening party reads
      // (lib/partySong.js `isYouTubeSong`): with no `audioSrc` the room plays the video. Uploading an MP3 later
      // makes it a normal audio song again - the party ignores these fields once `audioSrc` is set.
      songPlan.forEach((p, i) => {
        if (p.action === 'error') return;
        p.data.sourceType = 'youtube';
        p.data.videoId = chosen[i].id;
        if (chosen[i].durationSec > 0) p.data.durationSec = Math.round(chosen[i].durationSec);
      });
      const committed = await commitImport('songs', songPlan);
      // commitImport() fires one background index rebuild per call (artists, then songs). Two
      // overlapping rebuilds can finish out of order and leave a stale index without the new
      // songs - the header search reads that index. One last awaited rebuild settles it.
      if (opts.publish && (committed.created > 0 || artistSummary.created > 0)) {
        try {
          await rebuildPublicIndex();
          await Promise.all([usePublicSongsStore.getState().refresh(), usePublicArtistsStore.getState().refresh()]);
        } catch (err) {
          artistSummary.errors.push(`Search index rebuild failed (${err.message || err}) - use "Rebuild" on the dashboard.`);
        }
      }
      setResult({
        songs: committed.created,
        published: opts.publish,
        artists: artistSummary.created,
        withLyrics: songRows.filter((r) => r.lyrics).length,
        synced: songRows.filter((r) => r.lineTimestamps).length,
        problems: [...artistSummary.errors, ...songPlan.filter((p) => p.action === 'error').map((p) => `${p.title}: ${p.errors.join(' ')}`)],
      });
      onImported?.();
    } catch (err) {
      setError(err.message || 'Something went wrong while creating the songs.');
    } finally {
      setProgress('');
    }
  };

  const reviewing = rows.length > 0 && !result;

  return createPortal(
    <div className="fixed inset-0 z-[300] overflow-y-auto bg-black/60 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && !progress && onClose()}>
      <div role="dialog" aria-modal="true" aria-label="Import from YouTube" className="mx-auto my-6 w-full max-w-5xl rounded-[4px] border border-border bg-background p-5 text-foreground shadow-2xl">
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="font-[family-name:var(--font-anton)] text-xl font-bold text-foreground">Import from YouTube / YouTube Music</h2>
          <button type="button" onClick={onClose} disabled={Boolean(progress)} aria-label="Close" className="rounded-[2px] p-1 text-muted-foreground hover:text-foreground disabled:opacity-40">
            <X className="size-5" />
          </button>
        </div>

        <p className="mb-4 rounded-[3px] border border-border bg-muted/20 px-3 py-2 text-xs text-muted-foreground">
          Paste a video, a playlist or an <strong>album</strong> (YouTube Music: Share, then paste the link with <code>list=OLAK5uy…</code>). This creates artists and songs with the cover link, release date
          and LRCLIB lyrics - <strong>published</strong> (searchable at once) unless you untick &quot;Publish immediately&quot;. <strong>No audio is copied</strong> - open each song afterwards and upload its MP3.
        </p>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            readLink();
          }}
          className="flex gap-2"
        >
          <input value={input} onChange={(e) => setInput(e.target.value)} placeholder="YouTube / YouTube Music link" aria-label="YouTube link" className={cn(field, 'h-10')} />
          <button type="submit" disabled={busy || !input.trim() || Boolean(progress)} className="inline-flex h-10 shrink-0 items-center gap-2 rounded-[3px] bg-juow-accent px-4 text-xs font-semibold uppercase tracking-wider text-black disabled:opacity-40">
            {busy ? <Loader2 className="size-4 animate-spin" /> : <Search className="size-4" />} Read
          </button>
        </form>
        {parseYouTubeInput(input) && parseYouTubePlaylist(input) && (
          <button type="button" onClick={() => readLink(parseYouTubePlaylist(input))} disabled={busy} className="mt-2 inline-flex items-center gap-1.5 text-xs text-[#8a6d00] underline underline-offset-4 hover:no-underline dark:text-juow-accent">
            <ListPlus className="size-3.5" /> This link is inside a playlist - read the whole playlist instead
          </button>
        )}
        {error && <p className="mt-3 text-sm text-destructive">{error}</p>}
        {busy && <ImportProgress label={parseYouTubePlaylist(input) && !parseYouTubeInput(input) ? 'playlist' : 'link'} />}

        {reviewing && (
          <div className="mt-5">
            <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
              <p className="text-sm">
                <span className="mr-2 rounded-[2px] bg-juow-accent/20 px-1.5 py-0.5 text-[0.65rem] font-semibold uppercase tracking-wider text-[#8a6d00] dark:text-juow-accent">{source?.kind === 'album' ? 'Album' : source?.kind === 'playlist' ? 'Playlist' : 'Video'}</span>
                {source?.title}
                <span className="ml-2 text-xs text-muted-foreground">
                  {rows.length} track{rows.length === 1 ? '' : 's'}
                  {source?.truncated ? ` (first ${rows.length} of ${source.total})` : ''}
                </span>
              </p>
              <div className="flex gap-3 text-xs text-muted-foreground">
                <button type="button" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, picked: true })))} className="hover:text-foreground">Select all</button>
                <button type="button" onClick={() => setRows((rs) => rs.map((r) => ({ ...r, picked: false })))} className="hover:text-foreground">None</button>
              </div>
            </div>

            <ul className="divide-y divide-border rounded-[3px] border border-border">
              {pageRows.map((r) => {
                const a = analysed[rows.indexOf(r)];
                return (
                  <li key={r.id} className={cn('flex flex-wrap items-center gap-3 px-3 py-2', (!r.picked || a?.exists) && 'opacity-55')}>
                    <AdminCheckbox checked={r.picked && !a?.exists} onChange={() => patchRow(r.id, { picked: !r.picked })} label={`Select ${r.title}`} />
                    <img src={r.thumb} alt="" className="aspect-video w-16 shrink-0 rounded-[2px] bg-muted object-cover" />
                    <input value={r.title} onChange={(e) => patchRow(r.id, { title: e.target.value })} aria-label="Song title" className={cn(field, 'min-w-40 flex-1')} />
                    <input value={r.artist} onChange={(e) => patchRow(r.id, { artist: e.target.value })} aria-label="Artist" className={cn(field, 'min-w-32 flex-1')} />
                    <span className="w-10 shrink-0 text-right font-mono text-xs tabular-nums text-muted-foreground">{fmt(r.durationSec)}</span>
                    <span className="w-28 shrink-0 text-[0.68rem]">
                      {a?.exists ? (
                        <span className="text-amber-500">Already exists</span>
                      ) : a?.artistKnown ? (
                        <span className="text-emerald-500">Artist exists</span>
                      ) : (
                        <span className="text-muted-foreground">New artist</span>
                      )}
                    </span>
                  </li>
                );
              })}
            </ul>
            <div className="mt-3">
              <Pagination page={page} pageCount={Math.max(1, Math.ceil(rows.length / pageSize))} onChange={setPage} pageSize={pageSize} total={rows.length} onPageSize={(n) => { setPageSize(n); setPage(1); }} pageSizes={[10, 25, 50]} />
            </div>

            <div className="mt-4 grid gap-2 sm:grid-cols-2">
              {[
                ['lyrics', 'Fetch lyrics from LRCLIB (timed when available)'],
                ['cover', 'Use the YouTube thumbnail as the cover link'],
                ['createArtists', 'Create artists that do not exist yet'],
                ['publish', 'Publish immediately (drafts are hidden from the public site and search)'],
              ].map(([key, label]) => (
                <label key={key} className="flex cursor-pointer items-center gap-2 text-sm">
                  <AdminCheckbox checked={opts[key]} onChange={(e) => setOpts((o) => ({ ...o, [key]: e.target.checked }))} label={label} />
                  {label}
                </label>
              ))}
            </div>
            <p className="mt-2 flex items-start gap-1.5 text-xs text-muted-foreground">
              <AlertTriangle className="mt-0.5 size-3.5 shrink-0" />
              Timed lyrics follow the version LRCLIB has; if your MP3 differs, re-time it with the lyric sync tool. The thumbnail is a link to YouTube&apos;s image - upload your own cover to host it yourself.
            </p>

            <div className="mt-4 flex items-center gap-3">
              <button type="button" onClick={create} disabled={pickedCount === 0 || Boolean(progress)} className="inline-flex h-10 items-center gap-2 rounded-[3px] bg-juow-accent px-5 text-xs font-semibold uppercase tracking-wider text-black hover:bg-juow-accent/85 disabled:opacity-40">
                {progress ? <Loader2 className="size-4 animate-spin" /> : null}
                {progress || `Create ${pickedCount} ${opts.publish ? 'song' : 'draft'}${pickedCount === 1 ? '' : 's'}`}
              </button>
              {pickedCount === 0 && !progress && <span className="text-xs text-muted-foreground">Nothing selected (songs that already exist are skipped).</span>}
            </div>
          </div>
        )}

        {result && (
          <div className="mt-5 rounded-[3px] border border-emerald-500/40 bg-emerald-500/10 p-4 text-sm">
            <p className="flex items-center gap-2 font-semibold text-foreground">
              <CheckCircle2 className="size-4 text-emerald-500" /> Created {result.songs} {result.published ? 'published' : 'draft'} song{result.songs === 1 ? '' : 's'} and {result.artists} artist{result.artists === 1 ? '' : 's'}.
            </p>
            <p className="mt-1 text-xs text-muted-foreground">
              {result.withLyrics} with lyrics ({result.synced} timed line by line). Next: open each song in Songs, upload its MP3 and check the lyrics{result.published ? '' : ', then publish'}.
            </p>
            {result.problems.length > 0 && (
              <ul className="mt-2 list-disc pl-5 text-xs text-destructive">
                {result.problems.map((p) => (
                  <li key={p}>{p}</li>
                ))}
              </ul>
            )}
            <button type="button" onClick={onClose} className="mt-3 text-xs underline underline-offset-4">Close</button>
          </div>
        )}
      </div>
    </div>,
    document.body,
  );
}
