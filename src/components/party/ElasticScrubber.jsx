import { useEffect, useRef, useState } from 'react';
import { animate, motion, useMotionValue, useReducedMotion, useTransform } from 'motion/react';
import { cn } from '@/lib/utils';

const HEIGHT = 32;
const BASE_Y = 22; // resting line
const BUMP = 12; // px the curve rises under the pointer
const SIGMA = 22; // Gaussian half-width, px
const STEP = 3; // sampling distance along the path, px
const PAD = 7; // keeps the dot inside the box at both ends
const KEY_STEP = 5; // seconds

const curveY = (x, centre, amp) => BASE_Y - amp * Math.exp(-((x - centre) ** 2) / (2 * SIGMA * SIGMA));

function path(from, to, centre, amp) {
  if (to - from <= 0) return 'M0 0';
  let d = `M${from.toFixed(1)} ${curveY(from, centre, amp).toFixed(2)}`;
  for (let x = from + STEP; x < to; x += STEP) d += `L${x.toFixed(1)} ${curveY(x, centre, amp).toFixed(2)}`;
  return `${d}L${to.toFixed(1)} ${curveY(to, centre, amp).toFixed(2)}`;
}

/**
 * SVG progress bar whose line swells into a Gaussian bump under the mouse / finger.
 * Seeking is committed once, on release; `onPreview(seconds | null)` reports the dragged time.
 * Pointer positions come from getBoundingClientRect on every event, so resizing is safe.
 */
export default function ElasticScrubber({ value, max, disabled, label, onSeek, onPreview }) {
  const rootRef = useRef(null);
  const draggingRef = useRef(false);
  const reduce = useReducedMotion();
  const [preview, setPreview] = useState(null);
  const shown = preview ?? value;
  const fraction = max > 0 ? Math.min(1, Math.max(0, shown / max)) : 0;

  const width = useMotionValue(0);
  const progress = useMotionValue(fraction);
  const centre = useMotionValue(0);
  const amp = useMotionValue(0);

  useEffect(() => {
    progress.set(fraction);
  }, [fraction, progress]);

  useEffect(() => {
    const el = rootRef.current;
    const observer = new ResizeObserver(() => width.set(el.clientWidth));
    observer.observe(el);
    width.set(el.clientWidth);
    return () => observer.disconnect();
  }, [width]);

  const headX = useTransform([progress, width], ([p, w]) => PAD + p * Math.max(0, w - PAD * 2));
  const playedD = useTransform([headX, centre, amp], ([h, c, a]) => path(PAD, h, c, a));
  const restD = useTransform([headX, centre, amp, width], ([h, c, a, w]) => path(h, w - PAD, c, a));
  const headY = useTransform([headX, centre, amp], ([h, c, a]) => curveY(h, c, a));

  const raise = (to) => {
    if (reduce) amp.set(to);
    else animate(amp, to, { type: 'spring', stiffness: 420, damping: 24 });
  };

  const locate = (event) => {
    const rect = rootRef.current.getBoundingClientRect();
    const usable = Math.max(1, rect.width - PAD * 2);
    const f = Math.min(1, Math.max(0, (event.clientX - rect.left - PAD) / usable));
    centre.set(PAD + f * usable);
    return f * max;
  };

  const drag = (event) => {
    const time = locate(event);
    setPreview(time);
    onPreview?.(time);
  };

  const finish = (event, commit) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    if (commit) onSeek(locate(event));
    setPreview(null);
    onPreview?.(null);
    // A resting mouse keeps the bump; a lifted finger (or a cancel) lets it settle.
    if (!commit || event.pointerType !== 'mouse') raise(0);
  };

  const onKeyDown = (event) => {
    const next = { ArrowLeft: value - KEY_STEP, ArrowRight: value + KEY_STEP, Home: 0, End: max }[event.key];
    if (disabled || next === undefined) return;
    event.preventDefault();
    event.stopPropagation(); // the global player's arrow shortcut would seek a second time
    onSeek(Math.min(max, Math.max(0, next)));
  };

  return (
    <div
      ref={rootRef}
      role="slider"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={Math.round(max) || 0}
      aria-valuenow={Math.round(shown) || 0}
      aria-disabled={disabled || undefined}
      tabIndex={disabled ? -1 : 0}
      onKeyDown={onKeyDown}
      onPointerDown={(e) => {
        if (disabled || e.button !== 0) return;
        e.preventDefault();
        e.currentTarget.setPointerCapture(e.pointerId);
        draggingRef.current = true;
        drag(e);
        raise(BUMP);
      }}
      onPointerMove={(e) => {
        if (disabled) return;
        if (draggingRef.current) drag(e);
        else if (e.pointerType === 'mouse') {
          locate(e);
          if (!amp.isAnimating() && amp.get() < BUMP - 0.5) raise(BUMP);
        }
      }}
      onPointerUp={(e) => finish(e, true)}
      onPointerCancel={(e) => finish(e, false)}
      onPointerLeave={() => !draggingRef.current && raise(0)}
      className={cn('relative h-8 w-full touch-none select-none rounded-sm outline-none focus-visible:ring-1 focus-visible:ring-white/60', !disabled && 'cursor-pointer')}
    >
      <svg width="100%" height={HEIGHT} className="block overflow-visible" fill="none" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
        <motion.path d={restD} stroke="rgba(255,255,255,0.28)" strokeWidth={4} />
        {fraction > 0 && <motion.path d={playedD} stroke="#fff" strokeWidth={4} />}
        {!disabled && <motion.circle cx={headX} cy={headY} r={6} fill="#fff" />}
      </svg>
    </div>
  );
}
