import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { ChevronLeft, ChevronRight, Heart, Play, UserCheck } from 'lucide-react';
import { ARTISTS_BY_SLUG } from '@/data/artists';
import useResolvedTracks from '@/hooks/useResolvedTracks';
import { usePublicArtistsStore } from '@/lib/publicArtistsCache';
import { handleImageError } from '@/lib/imageFallback';
import { useLikesStore } from '@/stores/useLikesStore';
import { useFollowStore } from '@/stores/useFollowStore';
import { usePlayerStore } from '@/stores/usePlayerStore';
import LikeButton from '@/components/LikeButton';
import CollectionsSection from '@/components/collections/CollectionsSection';

const SONGS_PER_PAGE = 8;
const ARTISTS_PER_PAGE = 8;

/** Prev / "Page 2 of 5" / Next - only shown when there is more than one page. */
function Pager({ page, pageCount, onChange }) {
  if (pageCount <= 1) return null;
  const btn = 'inline-flex size-10 items-center justify-center border border-page-fg/20 text-juow-soft transition-colors hover:border-juow-accent hover:text-juow-accent disabled:cursor-not-allowed disabled:opacity-30 sm:size-8';
  return (
    <div className="mt-3 flex items-center justify-end gap-3 text-xs text-juow-soft/60">
      <span>
        Page {page} of {pageCount}
      </span>
      <button type="button" className={btn} onClick={() => onChange(page - 1)} disabled={page <= 1} aria-label="Previous page">
        <ChevronLeft className="size-4" />
      </button>
      <button type="button" className={btn} onClick={() => onChange(page + 1)} disabled={page >= pageCount} aria-label="Next page">
        <ChevronRight className="size-4" />
      </button>
    </div>
  );
}

/** Profile "Library" tab: the account's Liked songs playlist (play it as a
 * queue) and the artists they follow. Songs/artists that were deleted since
 * are simply skipped. */
export default function LibraryPanel() {
  const likedSlugs = useLikesStore((s) => s.likedSlugs);
  const followedSlugs = useFollowStore((s) => s.followedSlugs);
  const adminArtists = usePublicArtistsStore((s) => s.artists);
  const playSong = usePlayerStore((s) => s.playSong);
  const setPlaylist = usePlayerStore((s) => s.setPlaylist);

  const resolved = useResolvedTracks(likedSlugs);
  const songs = useMemo(() => likedSlugs.map((slug) => resolved[slug]).filter(Boolean), [likedSlugs, resolved]);

  const artists = useMemo(
    () =>
      followedSlugs
        .map((slug) => {
          const staticArtist = ARTISTS_BY_SLUG[slug];
          if (staticArtist) return { slug, name: staticArtist.displayName, img: staticArtist.avatarImg };
          const a = adminArtists.find((x) => x.slug === slug);
          return a ? { slug, name: a.name, img: a.img } : null;
        })
        .filter(Boolean),
    [followedSlugs, adminArtists],
  );

  const [songPage, setSongPage] = useState(1);
  const [artistPage, setArtistPage] = useState(1);
  const songPages = Math.max(1, Math.ceil(songs.length / SONGS_PER_PAGE));
  const artistPages = Math.max(1, Math.ceil(artists.length / ARTISTS_PER_PAGE));
  // Un-liking the last song on a page (or any shrink) must not strand us past the end.
  useEffect(() => setSongPage((p) => Math.min(p, songPages)), [songPages]);
  useEffect(() => setArtistPage((p) => Math.min(p, artistPages)), [artistPages]);
  const songRows = songs.slice((songPage - 1) * SONGS_PER_PAGE, songPage * SONGS_PER_PAGE);
  const artistRows = artists.slice((artistPage - 1) * ARTISTS_PER_PAGE, artistPage * ARTISTS_PER_PAGE);

  // Only songs that actually have audio can go into the player queue.
  const playLiked = (startSlug) => {
    const queue = songs.filter((s) => s.audioSrc);
    const start = queue.find((s) => s.slug === startSlug) ?? queue[0];
    if (!start) return;
    setPlaylist(queue, start.slug);
    playSong(start, true);
  };

  return (
    <div className="space-y-10">
      <CollectionsSection />

      <section>
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="flex items-center gap-2 font-[family-name:var(--font-anton)] text-2xl">
            <Heart className="size-5 fill-red-500 text-red-500" /> Liked songs
            <span className="text-sm font-normal text-page-fg/50">{songs.length}</span>
          </h2>
          {songs.some((s) => s.audioSrc) && (
            <button
              type="button"
              onClick={() => playLiked()}
              className="inline-flex items-center gap-1.5 rounded-full bg-juow-accent px-4 py-1.5 text-sm font-medium text-black hover:bg-juow-accent/85"
            >
              <Play className="size-4 fill-black" /> Play all
            </button>
          )}
        </div>
        {songs.length === 0 ? (
          <p className="text-sm text-page-fg/60">
            Nothing here yet - tap the heart on a song&apos;s page to add it to this playlist.
          </p>
        ) : (
          <ul className="divide-y divide-page-fg/10 border border-page-fg/10">
            {songRows.map((s) => (
              <li key={s.slug} className="flex items-center gap-3 px-3 py-2.5">
                <img src={s.coverSrc} alt="" className="size-11 shrink-0 object-cover" onError={handleImageError} />
                <Link to={`/lyrics/${s.slug}`} className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium hover:underline">{s.songTitle}</p>
                  <p className="truncate text-xs text-page-fg/60">{s.artistName}</p>
                </Link>
                {s.audioSrc && (
                  <button
                    type="button"
                    onClick={() => playLiked(s.slug)}
                    aria-label={`Play ${s.songTitle}`}
                    className="grid size-10 place-items-center rounded-full text-page-fg/70 hover:bg-page-fg/10 hover:text-juow-accent"
                  >
                    <Play className="size-4" />
                  </button>
                )}
                <LikeButton slug={s.slug} size="size-5" />
              </li>
            ))}
          </ul>
        )}
        <Pager page={songPage} pageCount={songPages} onChange={setSongPage} />
      </section>

      <section>
        <h2 className="mb-4 flex items-center gap-2 font-[family-name:var(--font-anton)] text-2xl">
          <UserCheck className="size-5 text-juow-accent" /> Following
          <span className="text-sm font-normal text-page-fg/50">{artists.length}</span>
        </h2>
        {artists.length === 0 ? (
          <p className="text-sm text-page-fg/60">You&apos;re not following any artists yet - use the Follow button on an artist&apos;s page.</p>
        ) : (
          <ul className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4">
            {artistRows.map((a) => (
              <li key={a.slug}>
                <Link to={`/artist/${a.slug}`} className="flex flex-col items-center gap-2 border border-page-fg/10 p-4 text-center hover:border-juow-accent">
                  <img src={a.img} alt="" className="size-20 rounded-full object-cover" onError={handleImageError} />
                  <span className="text-sm font-medium">{a.name}</span>
                </Link>
              </li>
            ))}
          </ul>
        )}
        <Pager page={artistPage} pageCount={artistPages} onChange={setArtistPage} />
      </section>
    </div>
  );
}
