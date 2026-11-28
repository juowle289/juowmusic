/**
 * The default "Bio Artist" facts an admin can pick from, each with its own
 * Lucide icon (rendered by components/BioIcon.jsx - `icon` is the Lucide
 * component's name). Any other label typed in gets the generic Info icon.
 */
export const BIO_FIELDS = [
  { label: 'AKA', icon: 'User' },
  { label: 'Genres', icon: 'Drum' },
  { label: 'Birth Place', icon: 'MapPin' },
  { label: 'Active Since', icon: 'StarCheck' },
  { label: 'Studio Albums', icon: 'Disc2' },
];

const DEFAULT_ICON = 'Info';

export function bioIconFor(label) {
  const key = String(label ?? '').trim().toLowerCase();
  return BIO_FIELDS.find((f) => f.label.toLowerCase() === key)?.icon ?? DEFAULT_ICON;
}
