/** "Default" theme background: luminous blue / teal / violet light blobs behind a
 * frosted-glass UI. Sits behind the whole app (-z-20). It deliberately does NOT
 * show the playing song's blurred cover - that is reserved for the /party room
 * (see components/party/Backdrop), so the two don't compete. */
export default function GlassBackdrop() {
  return (
    <div
      aria-hidden
      className="pointer-events-none fixed inset-0 -z-20"
      style={{
        background:
          'radial-gradient(70% 62% at 12% 10%, rgba(104,176,255,0.78), transparent 70%), radial-gradient(60% 56% at 90% 86%, rgba(64,216,214,0.62), transparent 70%), radial-gradient(46% 46% at 76% 8%, rgba(176,136,255,0.5), transparent 70%), radial-gradient(52% 50% at 26% 92%, rgba(255,176,128,0.34), transparent 70%), #1a3a66',
      }}
    />
  );
}
