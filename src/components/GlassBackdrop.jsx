/** "Default" theme background: a neutral light-gray base with soft white glows, behind a
 * frosted-glass UI (white text, translucent white surfaces). No yellow/gold. Sits behind the
 * whole app (-z-20). It deliberately does NOT show the playing song's blurred cover - that is
 * reserved for the /party room (see components/party/Backdrop), so the two don't compete. */
export default function GlassBackdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-20"
      style={{
        background:
          'radial-gradient(64% 56% at 14% 8%, rgba(255,255,255,0.2), transparent 70%), radial-gradient(56% 50% at 88% 92%, rgba(255,255,255,0.14), transparent 70%), radial-gradient(48% 44% at 72% 14%, rgba(255,255,255,0.1), transparent 70%), linear-gradient(160deg, #75737b 0%, #66646c 55%, #57555d 100%)',
      }}
    />
  );
}
