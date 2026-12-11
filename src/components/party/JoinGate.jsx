import { useEffect, useRef } from 'react';
import { Headphones, Volume2 } from 'lucide-react';
import { handleImageError } from '@/lib/imageFallback';

/**
 * Every guest passes through this before the room's audio can start.
 *
 * Browsers will not play sound until the person has clicked or tapped the page,
 * and someone arriving through an invite link has not - the music was silently
 * blocked and only the chat worked. The button here is that first tap: it also
 * "unlocks" the audio element (see engine.unlock) so the room can start playing at
 * once. It reappears if the browser later blocks playback again.
 *
 * Without an account it also asks for a nickname; "Just listen" skips the name.
 */
export default function JoinGate({ hostName, song, needsNickname, value, onChange, onStart, blocked }) {
  const ref = useRef(null);
  useEffect(() => {
    if (needsNickname) ref.current?.focus();
  }, [needsNickname]);

  return (
    <div className="fixed inset-0 z-[300] grid place-items-center bg-black/70 p-4 backdrop-blur-md">
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onStart(true);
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
        <p className="mt-5 text-[0.68rem] font-semibold uppercase tracking-[0.24em] text-juow-accent">{blocked ? 'Sound is off' : "You're invited"}</p>
        <h2 className="mt-1 font-[family-name:var(--font-anton)] text-3xl leading-tight">{hostName || 'Host'}&apos;s room</h2>
        {song && (
          <p className="mt-1 truncate text-sm text-white/60">
            Playing {song.songTitle} · {song.artistName}
          </p>
        )}
        <p className="mt-3 text-xs leading-relaxed text-white/45">
          {blocked ? 'Your browser blocked the audio. Tap below to turn the sound on.' : 'Your browser only plays sound after a tap, so tap below to start listening in sync.'}
        </p>

        {needsNickname && (
          <input
            ref={ref}
            value={value}
            onChange={(e) => onChange(e.target.value)}
            maxLength={24}
            placeholder="Your nickname"
            aria-label="Nickname"
            className="mt-5 h-11 w-full rounded-[4px] border border-white/20 bg-black/40 px-3 text-center text-sm text-white placeholder:text-white/35 focus:border-juow-accent focus:outline-none"
          />
        )}
        <button
          type="submit"
          disabled={needsNickname && !value.trim()}
          className="mt-3 inline-flex h-11 w-full items-center justify-center gap-2 rounded-[4px] bg-juow-accent text-sm font-semibold text-black transition-colors hover:bg-juow-accent/85 disabled:opacity-40"
        >
          <Volume2 className="size-4" /> {needsNickname ? 'Join and listen' : blocked ? 'Turn sound on' : 'Start listening'}
        </button>
        {needsNickname && (
          <button type="button" onClick={() => onStart(false)} className="mt-3 text-xs text-white/50 underline underline-offset-4 hover:text-white">
            Just listen
          </button>
        )}
      </form>
    </div>
  );
}
