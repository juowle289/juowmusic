import { useEffect, useMemo, useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Check, Loader2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePublicArtistsStore } from '@/lib/publicArtistsCache';
import { usePublicSongsStore } from '@/lib/publicSongsCache';
import { listPickerArtists, listPickerGenres, saveTaste, shouldPromptTaste } from '@/lib/personalRecs';
import { handleImageError } from '@/lib/imageFallback';
import { cn } from '@/lib/utils';

// Rooms, admin and tools are no place for a popup.
const QUIET_PATHS = ['/party', '/admin', '/tools'];
const MAX_ARTISTS = 18;

const doneKey = (uid) => `juow:taste:${uid}`;
function markDone(uid) {
  try {
    localStorage.setItem(doneKey(uid), '1');
  } catch {
    // private mode: the Firestore flag is the real guard anyway
  }
}
function isMarkedDone(uid) {
  try {
    return Boolean(localStorage.getItem(doneKey(uid)));
  } catch {
    return false;
  }
}

/**
 * Cold-Start popup: shown ONCE to a real (non-anonymous) account that has no `users/{uid}.taste`
 * and no listening history. Picking artists / genres - or Skip - writes `taste` so it never returns,
 * on any device. The recommendation engine reads those picks as its starting point.
 */
export default function TasteOnboarding() {
  const { user } = useAuth();
  const { pathname } = useLocation();
  const uid = user?.uid;
  const [open, setOpen] = useState(false);
  const [artistPick, setArtistPick] = useState([]);
  const [genrePick, setGenrePick] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const adminArtists = usePublicArtistsStore((s) => s.artists);
  const adminSongs = usePublicSongsStore((s) => s.songs);
  const artists = useMemo(() => listPickerArtists(adminArtists).slice(0, MAX_ARTISTS), [adminArtists]);
  const genres = useMemo(() => listPickerGenres(listPickerArtists(adminArtists), adminSongs), [adminArtists, adminSongs]);

  useEffect(() => {
    setOpen(false);
    if (!uid || isMarkedDone(uid)) return undefined;
    let cancelled = false;
    let timer = 0;
    (async () => {
      try {
        if (!(await shouldPromptTaste(uid))) {
          markDone(uid);
          return;
        }
        await Promise.all([usePublicArtistsStore.getState().loadAll(), usePublicSongsStore.getState().loadAll()]);
        // A short beat after sign-in, so it never lands on top of the login popup closing.
        if (!cancelled) timer = setTimeout(() => !cancelled && setOpen(true), 1200);
      } catch {
        // Offline / rules not published: never block the app over an optional question.
      }
    })();
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [uid]);

  const hidden = QUIET_PATHS.some((p) => pathname.startsWith(p));
  const picked = artistPick.length + genrePick.length;

  const finish = async (skipped) => {
    if (busy || !uid) return;
    setBusy(true);
    setError('');
    try {
      await saveTaste(uid, { artists: skipped ? [] : artistPick, genres: skipped ? [] : genrePick, skipped });
      markDone(uid);
      setOpen(false);
    } catch {
      if (skipped) {
        // Could not record it, but they said no - do not nag again on this device.
        markDone(uid);
        setOpen(false);
      } else {
        setError("Couldn't save your picks. Check your connection and try again, or skip for now.");
      }
    } finally {
      setBusy(false);
    }
  };

  useEffect(() => {
    if (!open || hidden) return undefined;
    const onKey = (e) => e.key === 'Escape' && finish(true);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, hidden, busy, uid]);

  if (!open || hidden) return null;

  const toggle = (list, setList, value) => setList(list.includes(value) ? list.filter((v) => v !== value) : [...list, value]);

  return (
    <div className="fixed inset-0 z-[300] grid place-items-center bg-black/60 p-3 backdrop-blur-sm sm:p-6">
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="taste-title"
        className="flex max-h-[min(88dvh,46rem)] w-full max-w-xl flex-col overflow-hidden rounded-[6px] border border-white/25 bg-[#34323a]/90 text-white shadow-2xl backdrop-blur-2xl"
      >
        <div className="shrink-0 px-5 pb-3 pt-5 sm:px-6">
          <h2 id="taste-title" className="font-[family-name:var(--font-anton)] text-3xl leading-tight sm:text-4xl">
            What do you like to listen to?
          </h2>
          <p className="mt-2 text-sm text-white/70">Pick a few artists or genres and we&apos;ll tune your recommendations from the first song. You can skip this.</p>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-5 pb-4 sm:px-6">
          {artists.length > 0 && (
            <section aria-label="Artists">
              <h3 className="mb-3 text-sm font-semibold text-white/85">Artists</h3>
              <div className="grid grid-cols-3 gap-x-3 gap-y-4 sm:grid-cols-4">
                {artists.map((a) => {
                  const on = artistPick.includes(a.key);
                  return (
                    <button key={a.key} type="button" aria-pressed={on} onClick={() => toggle(artistPick, setArtistPick, a.key)} className="group flex min-w-0 flex-col items-center gap-2 text-center">
                      <span className={cn('relative block size-16 overflow-hidden rounded-full ring-2 ring-offset-2 ring-offset-[#34323a] transition sm:size-[4.5rem]', on ? 'ring-white' : 'ring-transparent group-hover:ring-white/40')}>
                        <img src={a.img} alt="" loading="lazy" onError={handleImageError} className="size-full object-cover" />
                        {on && (
                          <span className="absolute inset-0 grid place-items-center bg-black/55">
                            <Check className="size-6" />
                          </span>
                        )}
                      </span>
                      <span className={cn('w-full truncate text-xs sm:text-sm', on ? 'font-semibold text-white' : 'text-white/75')}>{a.name}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {genres.length > 0 && (
            <section aria-label="Genres" className="mt-6">
              <h3 className="mb-3 text-sm font-semibold text-white/85">Genres</h3>
              <div className="flex flex-wrap gap-2">
                {genres.map((g) => {
                  const on = genrePick.includes(g);
                  return (
                    <button
                      key={g}
                      type="button"
                      aria-pressed={on}
                      onClick={() => toggle(genrePick, setGenrePick, g)}
                      className={cn('min-h-9 rounded-full border px-3.5 py-1.5 text-sm transition-colors', on ? 'border-white bg-white text-black' : 'border-white/30 text-white/85 hover:border-white/60 hover:bg-white/10')}
                    >
                      {g}
                    </button>
                  );
                })}
              </div>
            </section>
          )}
        </div>

        <div className="shrink-0 border-t border-white/15 bg-black/20 px-5 pb-[max(1rem,env(safe-area-inset-bottom))] pt-3 sm:px-6">
          {error && <p className="mb-2 text-sm text-red-300">{error}</p>}
          <div className="flex items-center justify-end gap-3">
            <button type="button" onClick={() => finish(true)} disabled={busy} className="h-11 rounded-[4px] border border-white/30 px-5 text-sm font-medium text-white transition-colors hover:bg-white/10 disabled:opacity-50">
              Skip
            </button>
            <button type="button" onClick={() => finish(false)} disabled={busy || picked === 0} className="inline-flex h-11 items-center gap-2 rounded-[4px] bg-white px-5 text-sm font-semibold text-black transition-colors hover:bg-white/85 disabled:cursor-not-allowed disabled:opacity-40">
              {busy && <Loader2 className="size-4 animate-spin" />}
              {picked ? `Continue (${picked})` : 'Continue'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
