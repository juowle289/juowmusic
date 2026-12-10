/** "Default" theme background: a warm charcoal base with one soft gold glow and a
 * faint white haze - gold + white only, no other hues - behind a frosted-glass UI.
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
          'radial-gradient(62% 56% at 14% 8%, rgba(255, 249, 218, 0.2), transparent 70%), radial-gradient(56% 50% at 88% 92%, rgba(254,236,147,0.08), transparent 70%), radial-gradient(48% 44% at 72% 14%, rgba(255,255,255,0.08), transparent 70%), #1e1c18',
      }}
    />
  );
}
