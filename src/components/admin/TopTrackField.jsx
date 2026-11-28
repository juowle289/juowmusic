import { Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Button } from '@/components/ui/button';
import Field from '@/components/admin/Field';
import FileUploadField from '@/components/admin/FileUploadField';

const EMPTY_TRACK = { title: '', img: '', aboutText: '', achievements: [] };

// One-click starters for the stats shown to the right of the cover.
const PRESETS = [
  { number: '#1', label: 'Billboard Hot 100' },
  { number: '', label: 'Streams on Spotify' },
  { number: '', label: 'Views on YouTube' },
  { number: '', label: 'Weeks at #1' },
];

/**
 * The artist page's "Top Tracks" card: one highlighted song with its cover on
 * the left, a short write-up underneath, and achievement stats on the right
 * (a big number over a label, e.g. "1.2B" / "Streams"). With no achievements
 * the right-hand column is hidden on the public page.
 *
 * `songs` are the songs already linked to this artist - "Fill from a song"
 * copies the title and cover from one of them.
 */
export default function TopTrackField({ value, onChange, songs = [] }) {
  const track = value ?? EMPTY_TRACK;
  const achievements = track.achievements ?? [];

  function set(field, val) {
    onChange({ ...track, [field]: val });
  }
  function patch(fields) {
    onChange({ ...track, ...fields });
  }
  function updateAchievement(index, field, val) {
    set(
      'achievements',
      achievements.map((a, i) => (i === index ? { ...a, [field]: val } : a)),
    );
  }
  function removeAchievement(index) {
    set('achievements', achievements.filter((_, i) => i !== index));
  }
  function addAchievement(preset = { number: '', label: '' }) {
    set('achievements', [...achievements, { ...preset }]);
  }
  function fillFromSong(id) {
    const song = songs.find((s) => s.id === id);
    if (song) patch({ title: song.songTitle || track.title, img: song.coverSrc || track.img });
  }

  return (
    <div className="space-y-5">
      {songs.length > 0 && (
        <Field label="Fill from one of this artist's songs" hint="Copies the song's title and cover art - you can still edit them.">
          <select
            value=""
            onChange={(e) => fillFromSong(e.target.value)}
            className="h-8 w-full rounded-[2px] border border-input bg-transparent px-2.5 text-sm text-foreground outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50"
          >
            <option value="">Choose a song…</option>
            {songs.map((s) => (
              <option key={s.id} value={s.id}>
                {s.songTitle || s.id}
              </option>
            ))}
          </select>
        </Field>
      )}

      <Field label="Track title">
        <Input value={track.title} onChange={(e) => set('title', e.target.value)} placeholder="Birds of a Feather" />
      </Field>
      <FileUploadField label="Cover art (left of the card)" kind="image" value={track.img} onChange={(v) => set('img', v)} folder="artists/top-track" />
      <Field label="About the track" hint="Shown under the card. One paragraph per line.">
        <Textarea value={track.aboutText} onChange={(e) => set('aboutText', e.target.value)} rows={4} placeholder="A short write-up about the track" />
      </Field>

      <div className="rounded-[2px] border border-border bg-muted/20 p-3">
        <p className="mb-1 text-sm font-medium text-foreground">Achievements (right of the cover)</p>
        <p className="mb-3 text-xs text-muted-foreground">
          Each row is a big number over a small label, e.g. <code>#1</code> / <code>Vietnam Top YouTube Music Trending</code> or{' '}
          <code>~41,000,000</code> / <code>Views</code>.
        </p>

        <div className="space-y-2">
          {achievements.map((a, i) => (
            <div key={i} className="flex items-center gap-2">
              <Input value={a.number} onChange={(e) => updateAchievement(i, 'number', e.target.value)} placeholder="#1" className="w-32" />
              <Input value={a.label} onChange={(e) => updateAchievement(i, 'label', e.target.value)} placeholder="Label" />
              <Button type="button" variant="ghost" size="icon" onClick={() => removeAchievement(i)} className="shrink-0 hover:text-destructive" aria-label="Remove">
                <Trash2 className="size-4" />
              </Button>
            </div>
          ))}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="button" variant="outline" onClick={() => addAchievement()} className="gap-1.5">
            <Plus className="size-4" /> Add achievement
          </Button>
          <span className="text-xs text-muted-foreground">or start from:</span>
          {PRESETS.map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() => addAchievement(p)}
              className="rounded-[2px] border border-border px-2 py-1 text-xs text-muted-foreground hover:border-juow-accent hover:text-foreground"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
