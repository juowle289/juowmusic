/** Reference clock for the Listening Party (see src/lib/clockSync.js and
 * docs/LISTENING_PARTY.md): returns the server's wall-clock time in ms so each
 * device can estimate its own offset to it. Never cached. */
export default function handler(_request, response) {
  response.setHeader('Cache-Control', 'no-store, max-age=0');
  response.setHeader('Content-Type', 'application/json');
  response.status(200).json({ t: Date.now() });
}
