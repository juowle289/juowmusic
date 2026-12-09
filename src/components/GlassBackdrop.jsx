/** "Default" theme background: deep-blue light blobs behind a frosted-glass UI.
 * Sits behind the whole app (-z-20). It deliberately does NOT show the playing
 * song's blurred cover - that is reserved for the /party room (see
 * components/party/Backdrop), so the two don't compete. */
export default function GlassBackdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-20"
      style={{
        background:
          'radial-gradient(60% 55% at 10% 15%, rgba(24,110,200,0.55), transparent 70%), radial-gradient(55% 50% at 90% 88%, rgba(18,150,170,0.42), transparent 70%), radial-gradient(40% 40% at 72% 8%, rgba(86,64,210,0.28), transparent 70%), #04060d',
      }}
    />
  );
}
