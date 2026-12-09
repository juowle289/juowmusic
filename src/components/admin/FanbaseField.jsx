import { Plus, Trash2 } from 'lucide-react';
import Select from '@/components/admin/Select';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import { FANBASE_PLATFORMS } from '@/data/socialPlatforms';

/**
 * Manual fanbase numbers, platform by platform - see the note in
 * AdminArtistForm.jsx for why this is admin-entered rather than fetched
 * live: there's no single, free, CORS-friendly API that covers Spotify/
 * Instagram/TikTok/etc follower counts from the browser.
 */
export default function FanbaseField({ value, onChange }) {
  const items = value ?? [];
  const usedPlatforms = new Set(items.map((it) => it.platform));
  const availablePlatforms = FANBASE_PLATFORMS.filter((p) => !usedPlatforms.has(p.platform));

  function update(index, field, val) {
    onChange(items.map((it, i) => (i === index ? { ...it, [field]: val } : it)));
  }
  function remove(index) {
    onChange(items.filter((_, i) => i !== index));
  }
  function add() {
    const next = availablePlatforms[0];
    if (!next) return;
    onChange([...items, { platform: next.platform, number: '', label: next.defaultLabel }]);
  }

  return (
    <div>
      <p className="mb-2 text-xs font-medium text-muted-foreground">
        Fanbase (manual - e.g. "86.6M" for Spotify monthly listeners)
      </p>

      <div className="space-y-2">
        {items.map((item, i) => (
          <div key={i} className="flex items-center gap-2">
            <Select
              value={item.platform}
              onChange={(v) => {
                const preset = FANBASE_PLATFORMS.find((p) => p.platform === v);
                update(i, 'platform', v);
                if (preset && !item.label) update(i, 'label', preset.defaultLabel);
              }}
              className="w-36 shrink-0"
              options={[item.platform, ...availablePlatforms.map((p) => p.platform)].filter((v, k, arr) => arr.indexOf(v) === k).map((v) => [v, v])}
            />
            <Input value={item.number} onChange={(e) => update(i, 'number', e.target.value)} placeholder="86.6M" className="w-28" />
            <Input value={item.label} onChange={(e) => update(i, 'label', e.target.value)} placeholder="Monthly Listeners" />
            <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} className="shrink-0 hover:text-destructive" aria-label="Remove">
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      </div>

      {availablePlatforms.length > 0 && (
        <Button type="button" variant="outline" onClick={add} className="mt-3 gap-1.5">
          <Plus className="size-4" /> Add platform
        </Button>
      )}
    </div>
  );
}
