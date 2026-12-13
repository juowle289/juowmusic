/** LRCLIB result -> the song's `lyrics` text + one timestamp per sung line (what the lyric page and the
 * sync tool use). A long pause between lines becomes a stanza break. */
export function buildLyrics(data) {
  if (!data?.found || data.instrumental) return {};
  const lines = (data.lines ?? []).filter((l) => l.text);
  if (lines.length) {
    const out = [];
    const stamps = [];
    lines.forEach((l, i) => {
      if (i > 0 && l.t - lines[i - 1].t > 6) out.push('');
      out.push(l.text);
      stamps.push(Math.round(l.t * 100) / 100);
    });
    return { lyrics: out.join('\n'), lineTimestamps: stamps };
  }
  return data.plain ? { lyrics: data.plain.trim() } : {};
}

