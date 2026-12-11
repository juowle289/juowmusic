/** Ranking for "which YouTube video is the song?" - pure functions so they can be
 * unit-tested without calling YouTube. Higher score = better match. */

const BAD_VERSIONS = /\b(live|cover|remix|karaoke|instrumental|sped\s*up|slowed|reverb|8d|nightcore|reaction|tutorial|piano\s*version|acoustic\s*version)\b/i;

export const norm = (s) =>
  String(s ?? '')
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9 ]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export function isoDurationToSeconds(iso) {
  const m = /^P(?:(\d+)D)?(?:T(?:(\d+)H)?(?:(\d+)M)?(?:(\d+)S)?)?$/.exec(iso || '');
  if (!m) return 0;
  const [d, h, mi, s] = [m[1], m[2], m[3], m[4]].map((x) => Number(x || 0));
  return d * 86400 + h * 3600 + mi * 60 + s;
}

/** candidate: { title, channelTitle, durationSec }  target: { title, artist, durationSec } */
export function scoreCandidate(candidate, target) {
  let score = 0;
  const title = norm(candidate.title);
  const channel = norm(candidate.channelTitle);
  const wantTitle = norm(target.title);
  const wantArtist = norm(target.artist);

  if (target.durationSec && candidate.durationSec) {
    const diff = Math.abs(candidate.durationSec - target.durationSec);
    if (diff <= 3) score += 50;
    else if (diff <= 8) score += 30;
    else if (diff <= 20) score += 8;
    else score -= 25; // extended cut, 10-hour loop, podcast...
    if (candidate.durationSec > target.durationSec * 2) score -= 40; // loops / mixes
  } else if (candidate.durationSec > 900) {
    score -= 30; // no target length to compare: anything past 15 min is almost never one song
  }
  if (wantTitle && title.includes(wantTitle)) score += 25;
  if (wantArtist && (title.includes(wantArtist) || channel.includes(wantArtist))) score += 15;
  if (/ topic$/.test(String(candidate.channelTitle ?? '').toLowerCase()) || channel.endsWith(' topic')) score += 25; // auto-generated "Artist - Topic" uploads are the studio audio
  if (/vevo$/.test(channel)) score += 10;
  if (/official\s*(audio|music video|mv|lyric)/i.test(candidate.title)) score += 8;
  if (BAD_VERSIONS.test(candidate.title) && !BAD_VERSIONS.test(`${target.title} ${target.artist}`)) score -= 30;
  return score;
}

export function rankCandidates(candidates, target) {
  return candidates
    .map((c) => ({ ...c, score: scoreCandidate(c, target) }))
    .sort((a, b) => b.score - a.score);
}
