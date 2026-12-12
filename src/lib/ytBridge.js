/**
 * A one-slot mailbox between the global player and the YouTube player that
 * PartyPage mounts for a YouTube song. The global player owns the store and the
 * sync plumbing; the YouTube iframe owns the actual playhead. Whoever needs a
 * position or a seek goes through here, so `syncApi` works the same for both
 * kinds of song.
 */
let controller = null;
let pending = null;

export const ytBridge = {
  attach(c) {
    controller = c;
  },
  detach(c) {
    if (controller === c) controller = null;
  },
  getCurrentTime: () => controller?.getCurrentTime?.() ?? 0,
  /** A seek can arrive before the iframe has loaded the new video (a guest switching
   * songs asks for "seek to where the host is" in the same tick). If the controller
   * cannot apply it yet, it waits here and the player picks it up when it loads. */
  seek(time, videoId) {
    pending = { time, videoId, at: performance.now() };
    if (controller?.seek?.(time)) pending = null;
  },
  takePending(videoId) {
    const p = pending;
    if (p && p.videoId === videoId && performance.now() - p.at < 4000) {
      pending = null;
      return p.time;
    }
    return null;
  },
  unlock: () => controller?.unlock?.(),
};
