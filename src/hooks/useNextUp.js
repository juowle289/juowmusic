import { useEffect, useState } from "react";
import { useReducedMotion } from "motion/react";

export const NEXT_UP_SECONDS = 5; // same window as the engine's crossfade
const SWAP_MS = 480;

/**
 * State of the "Tiếp theo" preview on the player bar.
 *  - waiting: the last 5 s of a song that has a follower (derived, so seeking back, pausing or
 *    changing the queue clears it by itself);
 *  - swapping: that follower has just become the current song; the card moves into its place.
 * Call `handOver()` right before an AUTOMATIC advance only - a manual skip never swaps.
 */
export default function useNextUp({ enabled, current, next, currentTime, duration }) {
  const reduce = useReducedMotion();
  const [swap, setSwap] = useState(null); // { from, to }
  const left = duration - currentTime;
  const waiting = Boolean(enabled && next && duration > 0 && left <= NEXT_UP_SECONDS);
  const swapping = swap && swap.to.slug === current?.slug ? swap : null;

  useEffect(() => {
    if (!swap) return undefined;
    const timer = setTimeout(() => setSwap(null), SWAP_MS);
    return () => clearTimeout(timer);
  }, [swap]);

  return {
    song: swapping ? swapping.to : waiting ? next : null,
    swapping,
    left: Math.min(NEXT_UP_SECONDS, Math.max(0, left)),
    reduce,
    handOver() {
      if (waiting && !reduce) setSwap({ from: current, to: next });
    },
  };
}
