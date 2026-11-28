import { GENRES } from '@/data/genres';
import Combobox from '@/components/admin/Combobox';

const OPTIONS = GENRES.map((g) => ({ value: g }));

/**
 * Genre picker: a type-to-search dropdown over the shared taxonomy, which
 * ALSO accepts any genre typed in. Picking from the list is still the best
 * way to keep values consistent (ArtistPage's "Similar Artists" matches on
 * the exact string, so "K-Pop" and "Kpop" would not match each other).
 */
export default function GenreSelect({ value, onChange, className }) {
  return <Combobox value={value} onChange={onChange} options={OPTIONS} placeholder="Select or type a genre…" className={className} />;
}
