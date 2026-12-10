import { useEffect, useRef } from 'react';
import { Headphones } from 'lucide-react';
import { handleImageError } from '@/lib/imageFallback';

/**
 * Shown to a guest who opened an invite without being signed in and has no
 * nickname yet: names the room, asks for a nickname, and - because joining is a
 * click - also satisfies the browser's "audio needs a user gesture" rule so the
 * room's music can start right away. "Just listen" skips the name.
 */
export default function JoinGate({ hostName, song, value, onChange, onJoin, onSkip }) {
  const ref = useRef(null);
  useEffect(() => {
    ref.current?.focus();
  }, []);

  return (
    <div className="fixed inset-0 z-[300] grid place-items-center bg-black/70 p-4 backdrop-blur-md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onJoin();
        }}
        className="w-full max-w-sm rounded-[4px] border border-white/20 bg-[#0b0b0c] p-6 text-center text-white shadow-2xl"
      >
        {song?.coverSrc ? (
          <img src={song.coverSrc} alt="" onError={handleImageError} className="mx-auto size-24 rounded-[4px] object-cover shadow-lg" />
        ) : (
          <span className="mx-auto grid size-24 place-items-center rounded-[4px] border border-dashed border-white/25 text-white/30">
            <Headphones className="size-9" />
          </span>
        )}
        <p className="mt-5 text-[0.68rem] font-semibold uppercase tracking-[0.24em] text-juow-accent">You&apos;re invited</p>
        <h2 className="mt-1 font-[family-name:var(--font-anton)] text-3xl leading-tight">{hostName || 'Host'}&apos;s room</h2>
        {song && (
          <p className="mt-1 truncate text-sm text-white/60">
            Playing {song.songTitle} · {song.artistName}
          </p>
        )}

        <input
          ref={ref}
          value={value}
          onChange={(e) => onChange(e.target.value)}
          maxLength={24}
          placeholder="Your nickname"
          aria-label="Nickname"
          className="mt-6 h-11 w-full rounded-[4px] border border-white/20 bg-black/40 px-3 text-center text-sm text-white placeholder:text-white/35 focus:border-juow-accent focus:outline-none"
        />
        <button type="submit" disabled={!value.trim()} className="mt-3 h-11 w-full rounded-[4px] bg-juow-accent text-sm font-semibold text-black hover:bg-juow-accent/90 disabled:opacity-40">
          Join the room
        </button>
        <button type="button" onClick={onSkip} className="mt-3 text-xs text-white/50 underline underline-offset-4 hover:text-white">
          Just listen
        </button>
      </form>
    </div>
  );
}
