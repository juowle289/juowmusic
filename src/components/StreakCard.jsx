import { useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Flame, Info } from 'lucide-react';
import useCountUp from '@/hooks/useCountUp';
import { cn } from '@/lib/utils';

/** Milestones the streak "levels up" at, biggest first - first one the
 * streak meets or exceeds wins. Matches Duolingo/TikTok-style flame
 * escalation: the flame gets hotter-colored and visibly bigger the longer
 * the streak runs, capping out at 500. */
const TIERS = [
  { min: 500, color: '#c084fc', label: 'Legendary', scale: 1.7, glow: true },
  { min: 365, color: '#a78bfa', label: 'Mythic', scale: 1.62, glow: true },
  { min: 300, color: '#818cf8', label: 'Immortal', scale: 1.54, glow: true },
  { min: 200, color: '#60a5fa', label: 'Unstoppable', scale: 1.46, glow: true },
  { min: 100, color: '#38bdf8', label: 'Radiant', scale: 1.38, glow: true },
  { min: 50, color: '#f472b6', label: 'On fire', scale: 1.3, glow: false },
  { min: 30, color: '#fb7185', label: 'Blazing', scale: 1.22, glow: false },
  { min: 25, color: '#f87171', label: 'Red hot', scale: 1.17, glow: false },
  { min: 20, color: '#fb923c', label: 'Heating up', scale: 1.12, glow: false },
  { min: 15, color: '#f97316', label: 'Picking up', scale: 1.08, glow: false },
  { min: 10, color: '#f59e0b', label: 'Building', scale: 1.04, glow: false },
  { min: 7, color: '#fbbf24', label: 'Warming up', scale: 1, glow: false },
  { min: 3, color: '#fde68a', label: 'Getting started', scale: 0.96, glow: false },
  { min: 1, color: '#e5e7eb', label: 'Day one', scale: 0.92, glow: false },
  { min: 0, color: '#52525b', label: 'No streak yet', scale: 0.85, glow: false },
];

function getTier(streakDays) {
  return TIERS.find((t) => streakDays >= t.min) ?? TIERS[TIERS.length - 1];
}

/** This streak never resets - it only ever holds steady or grows, so the
 * nudge is always encouraging, never a "you lost it" message. Returns null
 * when there's nothing useful to say (no history at all). */
function getNudge(streakDays, insights) {
  if (!insights) return null;
  const { hasPlayedToday, favoriteBucketName } = insights;

  if (hasPlayedToday) return { tone: 'good', text: "Today's counted — see you tomorrow." };

  if (streakDays > 0) {
    const when = favoriteBucketName ? ` in the ${favoriteBucketName.toLowerCase()}` : '';
    return { tone: 'nudge', text: `You usually listen${when} — play something today to make it ${streakDays + 1}.` };
  }

  return { tone: 'nudge', text: 'Play a song today to start your streak.' };
}

export default function StreakCard({ streakDays, insights, delay = 0 }) {
  const animated = useCountUp(streakDays);
  const tier = getTier(streakDays);
  const nudge = getNudge(streakDays, insights);
  const [infoOpen, setInfoOpen] = useState(false);
  const wrapRef = useRef(null);

  useEffect(() => {
    if (!infoOpen) return undefined;
    const onOutside = (e) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target)) setInfoOpen(false);
    };
    document.addEventListener('pointerdown', onOutside);
    return () => document.removeEventListener('pointerdown', onOutside);
  }, [infoOpen]);

  return (
    <motion.div
      initial={{ opacity: 0, y: 16 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.4, delay }}
      className={cn(
        'relative rounded-lg border border-page-fg/10 bg-page-fg/5 p-4 sm:p-5',
        // Lifted above the neighbouring cards while the info popover is open (each card is its own stacking context).
        infoOpen && 'z-30',
      )}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="flex items-center gap-2 text-juow-accent">
          <Flame
            className={cnFlame(tier.glow)}
            style={{ color: tier.color, transform: `scale(${tier.scale})`, transformOrigin: 'left center' }}
            fill={streakDays > 0 ? tier.color : 'none'}
          />
          <span className="text-sm text-juow-soft/70">Current streak</span>
        </div>

        {/* No `relative` here: the popover is positioned against the whole card, so it can never
            hang off the left edge of a phone screen (this card is the left column of the grid). */}
        <div ref={wrapRef}>
          <button
            type="button"
            aria-label="About streaks"
            onClick={() => setInfoOpen((v) => !v)}
            // Hover only for a real mouse: on a phone a tap also sends mouseenter, which opened the
            // popover and the click then closed it again.
            onPointerEnter={(e) => e.pointerType === 'mouse' && setInfoOpen(true)}
            onPointerLeave={(e) => e.pointerType === 'mouse' && setInfoOpen(false)}
            className="flex size-10 items-center justify-center rounded-full text-juow-soft/40 transition-colors hover:bg-page-fg/10 hover:text-juow-soft"
          >
            <Info className="size-4" />
          </button>

          {infoOpen && (
            <div className="absolute left-0 top-full z-20 mt-2 w-[min(16rem,calc(100vw-2rem))] rounded-lg border border-page-fg/10 bg-page p-4 text-xs leading-relaxed text-juow-soft/80 shadow-2xl">
              <p className="mb-1.5 font-medium text-juow-soft">How streaks work</p>
              <p>
                Your streak counts every day you&apos;ve listened to at least one song. It never resets - a quiet day
                just holds it steady, and it only grows the next time you listen.
              </p>
              <p className="mt-2">
                The flame levels up as it grows: <span className="text-juow-soft">1 → 3 → 7 → 10 → 15 → 20 → 25 →
                30 → 50 → 100 → 200 → 300 → 365 → 500</span> days (max).
              </p>
            </div>
          )}
        </div>
      </div>

      <p className="mt-2 font-[family-name:var(--font-anton)] text-2xl tabular-nums sm:text-3xl" style={{ color: tier.color }}>
        {animated} days
      </p>
      <p className="mt-1 text-sm text-juow-soft/50">{tier.label}</p>

      {nudge && (
        <p
          className={cn(
            'mt-3 border-t border-page-fg/10 pt-3 text-xs leading-relaxed',
            nudge.tone === 'good' && 'text-emerald-400/80',
            nudge.tone === 'nudge' && 'text-juow-accent/90',
          )}
        >
          {nudge.text}
        </p>
      )}
    </motion.div>
  );
}

function cnFlame(glow) {
  return glow ? 'size-7 streak-glow' : 'size-7';
}
