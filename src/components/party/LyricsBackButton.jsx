import { useEffect, useRef, useState } from 'react';
import { ChevronLeft } from 'lucide-react';
import { cn } from '@/lib/utils';

const HIDE_AFTER_MS = 3000;

/**
 * "Back to room" in the full-screen lyrics: a bare chevron that fades out after 3 s without mouse
 * movement or touch. Hovering it or reaching it with the keyboard keeps it visible (CSS only).
 */
export default function LyricsBackButton({ onClick }) {
  const [visible, setVisible] = useState(true);
  const visibleRef = useRef(true);
  const blindTapRef = useRef(false); // the finger went down while the button could not be seen

  useEffect(() => {
    let timer;
    const set = (next) => {
      visibleRef.current = next;
      setVisible(next);
    };
    const wake = () => {
      set(true);
      clearTimeout(timer);
      timer = setTimeout(() => set(false), HIDE_AFTER_MS);
    };
    const onDown = (e) => {
      blindTapRef.current = e.pointerType !== 'mouse' && !visibleRef.current;
      wake();
    };
    wake();
    window.addEventListener('pointermove', wake, { passive: true });
    window.addEventListener('pointerdown', onDown, true);
    window.addEventListener('touchstart', wake, { passive: true });
    return () => {
      clearTimeout(timer);
      window.removeEventListener('pointermove', wake);
      window.removeEventListener('pointerdown', onDown, true);
      window.removeEventListener('touchstart', wake);
    };
  }, []);

  return (
    <button
      type="button"
      aria-label="Back to room"
      title="Back to room"
      onClick={(e) => {
        // A first tap on the hidden button only reveals it (e.detail 0 = keyboard).
        if (blindTapRef.current && e.detail !== 0) {
          blindTapRef.current = false;
          return;
        }
        onClick();
      }}
      className={cn(
        // Same 9.5rem x 2.5rem hit area as the old labelled button.
        'absolute left-4 top-4 z-20 flex h-10 w-[9.5rem] items-center pl-3 text-white/90 transition-[opacity,color] duration-500 hover:text-juow-accent hover:opacity-100 focus-visible:opacity-100 lg:left-8 lg:top-8',
        visible ? 'opacity-100' : 'opacity-0',
      )}
    >
      <ChevronLeft className="size-6 drop-shadow-[0_1px_4px_rgba(0,0,0,0.8)]" />
    </button>
  );
}
