import { Disc2, Drum, Info, MapPin, StarCheck, User } from 'lucide-react';

const ICONS = { User, Drum, MapPin, StarCheck, Disc2, Info };

/** Lucide icon for a bio field, looked up by name (see data/bioFields.js). */
export default function BioIcon({ name, className }) {
  const Icon = ICONS[name] ?? Info;
  return <Icon className={className} aria-hidden="true" />;
}
