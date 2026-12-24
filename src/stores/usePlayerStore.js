import { create } from 'zustand';
import { playableTracks, tracksBySlug } from '@/data/playableTracks';

const LAST_PLAYED_KEY = 'juowmusic-last-played';

function saveLastPlayed(slug) {
  try {
    localStorage.setItem(LAST_PLAYED_KEY, slug);
  } catch {
    // localStorage can be unavailable (private mode, etc.) - not worth crashing over.
  }
}

/** Reads back the last-played slug for the HomePage "Continue Listening" card. */
export function getLastPlayedSlug() {
  try {
    return localStorage.getItem(LAST_PLAYED_KEY);
  } catch {
    return null;
  }
}

/**
 * @typedef {Object} Song
 * @property {string} slug
 * @property {string} songTitle
 * @property {string} artistName
 * @property {string} coverSrc
 * @property {string} audioSrc
 * @property {string} [vinylDiskSrc]
 */

export const usePlayerStore = create((set, get) => ({
  currentSong: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  volume: 0.85,
  isMini: false,
  playlist: playableTracks,
  playlistIndex: -1,
  crossfadeEnabled: true,
  // Listening Party host: loop the current song instead of moving on.
  repeatOne: false,
  setRepeatOne: (repeatOne) => set({ repeatOne }),
  // Listening Party guest: the host alone decides the next song (set by PartyPage).
  followingHost: false,
  // true after the browser refused to start audio (no user gesture yet).
  playbackBlocked: false,
  // { time, nonce } | null - a request from outside GlobalAudioPlayer (e.g.
  // clicking a lyric line) to jump the *real* <audio> element to a
  // timestamp. GlobalAudioPlayer owns the actual audio refs, so this is a
  // one-shot mailbox rather than a direct call - it watches this field and
  // clears it once applied. `nonce` makes repeated requests to the exact
  // same timestamp still trigger the effect (identical `time` values
  // wouldn't otherwise look like a change).
  seekRequest: null,
  // Registered by GlobalAudioPlayer: precise position / rate / latency access
  // for Listening Party sync (null until the player has mounted).
  syncApi: null,

  /** @param {Song} song @param {boolean} [autoplay] */
  playSong: (song, autoplay = true) => {
    const { currentSong, playlist } = get();
    const isSameTrack = currentSong?.slug === song.slug;
    let playlistIndex = playlist.findIndex((track) => track.slug === song.slug);
    let nextPlaylist = playlist;
    if (playlistIndex < 0) {
      // `song` isn't part of the current queue (e.g. it's not in the static
      // catalogue at all - an admin-created song). Append it instead of
      // falling back to index 0: that used to silently point the queue
      // panel's "Now playing" row at whatever track was first in the list,
      // a different song than what was actually playing.
      nextPlaylist = [...playlist, song];
      playlistIndex = nextPlaylist.length - 1;
    }

    saveLastPlayed(song.slug);
    set({
      currentSong: song,
      playlist: nextPlaylist,
      isPlaying: autoplay,
      currentTime: isSameTrack ? get().currentTime : 0,
      duration: isSameTrack ? get().duration : 0,
      playlistIndex,
    });
  },

  /** Appends tracks that aren't in the queue yet (keeps the order the person
   * built and whatever is playing). Used to add admin-created songs to the
   * queue once the public index has loaded. */
  mergeIntoPlaylist: (tracks) => {
    const { playlist, currentSong } = get();
    const have = new Set(playlist.map((t) => t.slug));
    const extra = tracks.filter((t) => !have.has(t.slug));
    if (extra.length === 0) return;
    const next = [...playlist, ...extra];
    set({ playlist: next, playlistIndex: currentSong ? next.findIndex((t) => t.slug === currentSong.slug) : -1 });
  },

  setPlaylist: (tracks, startSlug) => {
    const playlistIndex = tracks.findIndex((track) => track.slug === startSlug);
    set({
      playlist: tracks,
      playlistIndex: playlistIndex >= 0 ? playlistIndex : 0,
    });
  },

  /** Jumps straight to a specific position in the current queue (used by the
   * drag-reorderable queue panel - clicking a track plays it immediately). */
  playAt: (index) => {
    const { playlist } = get();
    const song = playlist[index];
    if (!song) return;
    saveLastPlayed(song.slug);
    set({ playlistIndex: index, currentSong: song, currentTime: 0, duration: 0, isPlaying: true });
  },

  /** Moves a track from `fromIndex` to just before `insertBeforeIndex`, both
   * expressed as positions in the CURRENT (pre-move) queue - i.e. dropping
   * on the gap between track 2 and track 3 is `insertBeforeIndex: 3`,
   * regardless of which direction the dragged track is coming from. */
  reorderQueue: (fromIndex, insertBeforeIndex) => {
    const { playlist, currentSong } = get();
    if (fromIndex < 0 || insertBeforeIndex < 0) return;
    if (fromIndex === insertBeforeIndex || fromIndex + 1 === insertBeforeIndex) return; // dropped back in place

    const next = playlist.slice();
    const [moved] = next.splice(fromIndex, 1);
    // Removing `fromIndex` shifts everything after it back by one, so the
    // target position needs the same adjustment before inserting.
    const target = insertBeforeIndex > fromIndex ? insertBeforeIndex - 1 : insertBeforeIndex;
    next.splice(target, 0, moved);

    const playlistIndex = currentSong ? next.findIndex((t) => t.slug === currentSong.slug) : -1;
    set({ playlist: next, playlistIndex });
  },

  // `overrides` lets a crossfade auto-advance (see useAudioEngine's
  // onAutoAdvance) pass in the *real* currentTime/duration of the track
  // that's already been playing quietly in the background for the last few
  // seconds - without it, this always reset both to 0 (correct for the
  // plain "skip" button, where the new track genuinely hasn't loaded yet),
  // which after a crossfade instantly stomped the accurate values right
  // back to 0/0 a tick after they'd been set, freezing the seek bar at 0%
  // and blocking clicks on it (`handleSeekCommit` bails out whenever
  // `duration` is falsy).
  next: (overrides = {}) => {
    const { playlist, playlistIndex } = get();
    if (playlistIndex < 0 || playlistIndex >= playlist.length - 1) return;

    const nextIndex = playlistIndex + 1;
    const nextSong = playlist[nextIndex];
    saveLastPlayed(nextSong.slug);
    set({
      playlistIndex: nextIndex,
      currentSong: nextSong,
      currentTime: overrides.currentTime ?? 0,
      duration: overrides.duration ?? 0,
      isPlaying: true,
    });
  },

  prev: () => {
    const { playlist, playlistIndex, currentTime } = get();

    if (currentTime > 3) {
      set({ currentTime: 0 });
      return;
    }

    if (playlistIndex <= 0) return;

    const prevIndex = playlistIndex - 1;
    const prevSong = playlist[prevIndex];
    saveLastPlayed(prevSong.slug);
    set({
      playlistIndex: prevIndex,
      currentSong: prevSong,
      currentTime: 0,
      duration: 0,
      isPlaying: true,
    });
  },

  playBySlug: (slug, autoplay = true) => {
    const track = tracksBySlug[slug];
    if (track) get().playSong(track, autoplay);
  },

  togglePlay: () => set((state) => ({ isPlaying: !state.isPlaying })),

  pause: () => set({ isPlaying: false }),

  setPlaying: (isPlaying) => set({ isPlaying }),

  setCurrentTime: (currentTime) => set({ currentTime }),

  setDuration: (duration) => set({ duration }),

  seek: (currentTime) => set({ currentTime }),

  /** Asks the real <audio> element (owned by GlobalAudioPlayer) to jump to
   * a timestamp - used by things like lyric-line click-to-seek that don't
   * hold a ref to the audio element themselves. If `song` is given and
   * isn't already playing, switches to it first (autoplaying), so clicking
   * a lyric line works even if a different track is currently loaded. */
  requestSeek: (time, song) => {
    if (song && get().currentSong?.slug !== song.slug) {
      get().playSong(song, true);
    }
    set({ seekRequest: { time, nonce: Date.now() } });
  },

  consumeSeekRequest: () => set({ seekRequest: null }),

  setVolume: (volume) => set({ volume: Math.min(1, Math.max(0, volume)) }),

  toggleCrossfade: () => set((state) => ({ crossfadeEnabled: !state.crossfadeEnabled })),

  toggleMini: () => set((state) => ({ isMini: !state.isMini })),

  clear: () =>
    set({
      currentSong: null,
      isPlaying: false,
      currentTime: 0,
      duration: 0,
      playlistIndex: -1,
    }),
}));

export function formatTime(seconds) {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const m = Math.floor(seconds / 60);
  const s = Math.floor(seconds % 60);
  return `${m}:${s.toString().padStart(2, '0')}`;
}
