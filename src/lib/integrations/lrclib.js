import { callApi } from '@/lib/integrations/apiClient';
import { simplifyForSearch } from '@/lib/integrations/youtube';

/** Parses LRC text: "[mm:ss.xx] words", several stamps per line, and [offset:+/-ms].
 * Returns [{ t: seconds, text }] sorted by time (empty text = instrumental gap). */
export function parseLrc(lrc) {
  if (!lrc) return [];
  const lines = [];
  let offset = 0;
  for (const rawLine of String(lrc).split(/\r?\n/)) {
    const off = /^\[offset:\s*([+-]?\d+)\]/i.exec(rawLine.trim());
    if (off) {
      offset = Number(off[1]) / 1000;
      continue;
    }
    const stamps = [...rawLine.matchAll(/\[(\d{1,3}):(\d{2})(?:[.:](\d{1,3}))?\]/g)];
    if (stamps.length === 0) continue;
    const text = rawLine.replace(/\[[^\]]*\]/g, '').trim();
    for (const m of stamps) {
      const frac = m[3] ? Number(m[3]) / 10 ** m[3].length : 0;
      lines.push({ t: Number(m[1]) * 60 + Number(m[2]) + frac - offset, text });
    }
  }
  return lines.sort((a, b) => a.t - b.t);
}

/** Index of the line being sung at `time` (seconds), or -1 before the first line.
 * Binary search; `lead` lets a line light up slightly early so it reads in time. */
export function findActiveLine(lines, time, lead = 0.15) {
  const t = time + lead;
  let lo = 0;
  let hi = lines.length - 1;
  let ans = -1;
  while (lo <= hi) {
    const mid = (lo + hi) >> 1;
    if (lines[mid].t <= t) {
      ans = mid;
      lo = mid + 1;
    } else hi = mid - 1;
  }
  return ans;
}

// ---- tiny localStorage cache (hits 7 days, misses 1 hour) -------------------

const KEY = 'juow:lyrics:v1:';
const slug = (s) => String(s ?? '').toLowerCase().replace(/\s+/g, ' ').trim();

function readCache(k) {
  try {
    const raw = JSON.parse(localStorage.getItem(KEY + k));
    if (raw && raw.exp > Date.now()) return raw.value;
  } catch {
    // unreadable entry: refetch
  }
  return null;
}
function writeCache(k, value, ttl) {
  try {
    localStorage.setItem(KEY + k, JSON.stringify({ exp: Date.now() + ttl, value }));
  } catch {
    // storage full / disabled: just skip caching
  }
}

/** Lyrics for a song via our /api/lyrics (LRCLIB). Always resolves to
 * { found:false } on a miss; throws ApiError only when the service itself fails. */
export async function fetchLyrics({ title, artist, album, durationSec }) {
  const cleanTitle = simplifyForSearch(title);
  const k = `${slug(cleanTitle)}|${slug(artist)}|${Math.round((durationSec || 0) / 3)}`;
  const cached = readCache(k);
  if (cached) return cached;

  const data = await callApi('lyrics', { title: cleanTitle, artist, album, duration: durationSec ? Math.round(durationSec) : undefined });
  const result = data.found
    ? { ...data, lines: parseLrc(data.synced) }
    : { found: false };
  writeCache(k, result, result.found ? 7 * 86400e3 : 3600e3);
  return result;
}
