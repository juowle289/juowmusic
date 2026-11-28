import { Plus, Trash2 } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';
import Combobox from '@/components/admin/Combobox';
import BioIcon from '@/components/BioIcon';
import { BIO_FIELDS, bioIconFor } from '@/data/bioFields';

const OPTIONS = BIO_FIELDS.map((f) => ({ value: f.label, leading: <BioIcon name={f.icon} className="size-4 text-muted-foreground" /> }));

/**
 * Repeater of {label, value, icon} rows for the Bio Artist card. The label
 * is a dropdown of the default facts (AKA, Genres, Birth Place, Active
 * Since, Studio Albums) - each comes with its own Lucide icon - and a custom label
 * can still be typed. The icon is saved with the row and shown next to it.
 */
export default function BioRowsField({ value, onChange }) {
  const items = value ?? [];

  function updateLabel(index, label) {
    onChange(items.map((it, i) => (i === index ? { ...it, label, icon: bioIconFor(label) } : it)));
  }
  function updateValue(index, val) {
    onChange(items.map((it, i) => (i === index ? { ...it, value: val } : it)));
  }
  function remove(index) {
    onChange(items.filter((_, i) => i !== index));
  }
  function add() {
    // Offer the next default fact that isn't already in the list.
    const used = new Set(items.map((it) => it.label.trim().toLowerCase()));
    const next = BIO_FIELDS.find((f) => !used.has(f.label.toLowerCase()));
    onChange([...items, { label: next?.label ?? '', value: '', icon: next?.icon ?? bioIconFor('') }]);
  }

  return (
    <div>
      <p className="mb-2 text-xs font-medium text-muted-foreground">
        Bio facts - pick a field (each has its own icon) or type your own label. Shown as a short list on the artist page.
      </p>

      <div className="space-y-2">
        {items.map((item, i) => (
          <div key={i} className="flex items-center gap-2">
            <Combobox
              value={item.label}
              onChange={(label) => updateLabel(i, label)}
              options={OPTIONS}
              placeholder="Field"
              className="w-48 shrink-0"
              leading={<BioIcon name={bioIconFor(item.label)} className="size-4 text-muted-foreground" />}
            />
            <Input value={item.value} onChange={(e) => updateValue(i, e.target.value)} placeholder="Value" />
            <Button type="button" variant="ghost" size="icon" onClick={() => remove(i)} className="shrink-0 hover:text-destructive" aria-label="Remove">
              <Trash2 className="size-4" />
            </Button>
          </div>
        ))}
      </div>

      <Button type="button" variant="outline" onClick={add} className="mt-3 gap-1.5">
        <Plus className="size-4" /> Add fact
      </Button>
    </div>
  );
}
