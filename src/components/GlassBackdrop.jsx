import { usePlayerStore } from '@/stores/usePlayerStore';
import Backdrop from '@/components/party/Backdrop';

/** "Default" theme background: the playing song's cover, blurred, over deep blue
 * light blobs (like a frosted-glass desktop player). With nothing playing it is
 * just the blobs. Sits behind the whole app (-z-10). */
export default function GlassBackdrop() {
  const cover = usePlayerStore((s) => s.currentSong?.coverSrc);
  return (
    <>
      <div
        aria-hidden
        className="pointer-events-none fixed inset-0 -z-20"
        style={{
          background:
            'radial-gradient(60% 55% at 10% 15%, rgba(24,110,200,0.55), transparent 70%), radial-gradient(55% 50% at 90% 88%, rgba(18,150,170,0.42), transparent 70%), radial-gradient(40% 40% at 72% 8%, rgba(86,64,210,0.28), transparent 70%), #04060d',
        }}
      />
      <div className="opacity-70">
        <Backdrop cover={cover} z="-z-10" />
      </div>
    </>
  );
}
