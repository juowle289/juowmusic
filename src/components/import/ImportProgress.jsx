import { useEffect, useState } from 'react';
import { Loader2 } from 'lucide-react';

/**
 * Shown while a playlist / album is being read. Big ones need several round trips to YouTube
 * (50 videos per page, then their lengths), so the person is told what is going on and roughly how
 * long it can take, with a running clock - a frozen-looking page reads as "broken".
 */
export default function ImportProgress({ label }) {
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

