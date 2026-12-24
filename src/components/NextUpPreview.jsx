import { AnimatePresence, motion } from "motion/react";
import { NEXT_UP_SECONDS } from "@/hooks/useNextUp";
import { handleImageError } from "@/lib/imageFallback";

const PARKED = "translate3d(0%, -112%, 0)"; // waiting, just above the current song
const ENTER_FROM = "translate3d(-8%, -112%, 0)";
const IN_PLACE = "translate3d(0%, 0%, 0)"; // exactly over the current song's slot
const EASE = [0.22, 1, 0.36, 1];

/** Same sizes and spacing as the now-playing block, so the hand-over does not jump. */
function SongRow({ song, className = "px-2" }) {
  return (
    <span className={`flex min-w-0 flex-1 items-center gap-1.5 sm:gap-2.5 ${className}`}>
      <img
        src={song.coverSrc}
        alt=""
        draggable={false}
        onError={handleImageError}
        className="size-10 shrink-0 rounded-[2px] object-cover sm:size-11"
      />
      <span className="flex min-w-0 flex-1 flex-col text-left">
        <span className="truncate text-sm font-semibold text-ui-fg sm:text-base">{song.songTitle}</span>
        <span className="truncate text-xs text-ui-fg/60 sm:text-sm">{song.artistName}</span>
      </span>
    </span>
  );
}

/** The song that just ended, sliding out of its slot. */
export function OutgoingSong({ song }) {
  return (
    <motion.div
      aria-hidden
      className="pointer-events-none absolute inset-0 z-10 flex items-center will-change-[transform,opacity]"
      initial={{ opacity: 1, transform: IN_PLACE }}
      animate={{ opacity: 0, transform: "translate3d(-35%, 0%, 0)" }}
      transition={{ duration: 0.28, ease: "easeIn" }}
    >
      <SongRow song={song} />
    </motion.div>
  );
}

/**
 * "Tiếp theo" card. Put it inside a `relative` box the size of the now-playing block.
 * Only transform and opacity are animated; with reduced motion, opacity only.
 */
export default function NextUpCard({ song, swapping, left, reduce }) {
  return (
    <AnimatePresence>
      {song && (
        <motion.div
          key={song.slug}
          className="pointer-events-none absolute inset-0 z-20 flex items-center rounded-[2px] border border-ui-fg/20 bg-ui shadow-[0_8px_24px_rgba(0,0,0,0.25)] will-change-[transform,opacity] [html.glass_&]:border-white/25 [html.glass_&]:bg-neutral-900/95"
          initial={{ opacity: 0, transform: reduce ? PARKED : ENTER_FROM }}
          animate={{ opacity: 1, transform: swapping ? IN_PLACE : PARKED }}
          exit={{ opacity: 0, transition: { duration: 0.2 } }}
          transition={{ duration: 0.4, ease: EASE }}
        >
          {/* 7px + the card's 1px border = the now-playing block's px-2 */}
          <SongRow song={song} className="px-[7px]" />

          <span
            className={`absolute -top-2 left-2 rounded-full bg-juow-accent px-2 text-[0.6rem] font-bold uppercase leading-4 tracking-wide text-black transition-opacity duration-200 ${swapping ? "opacity-0" : "opacity-100"}`}
          >
            Tiếp theo
          </span>

          {/* Countdown: the bar empties over the last seconds. */}
          <span
            aria-hidden
            className={`absolute inset-x-1 bottom-0.5 h-0.5 overflow-hidden rounded-full bg-ui-fg/15 transition-opacity duration-200 ${swapping ? "opacity-0" : "opacity-100"}`}
          >
            <span
              className="block h-full origin-left bg-juow-accent transition-transform duration-300 ease-linear motion-reduce:transition-none"
              style={{ transform: `scaleX(${swapping ? 0 : left / NEXT_UP_SECONDS})` }}
            />
          </span>
        </motion.div>
      )}
    </AnimatePresence>
  );
}
