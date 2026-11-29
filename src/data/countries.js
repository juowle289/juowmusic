const FLAG_BASE = 'https://c47ipy4nf5mpbbsp.public.blob.vercel-storage.com/images/Flag';

/**
 * Countries that ship with the app (flags already uploaded to Vercel Blob).
 * More can be added from /admin/countries - those live in Firestore and are
 * merged with this list wherever a country is picked. `aliases` only help
 * the type-to-search box find them ("usa" -> United States).
 */
export const BUILTIN_COUNTRIES = [
  { id: 'canada', iso: '124', name: 'Canada', flag: `${FLAG_BASE}/Canada.webp`, aliases: [], builtin: true },
  { id: 'south-korea', iso: '410', name: 'South Korea', flag: `${FLAG_BASE}/SouthKorea.webp`, aliases: ['Korea', 'Republic of Korea', 'Han Quoc'], builtin: true },
  { id: 'united-states', iso: '840', name: 'United States', flag: `${FLAG_BASE}/US.webp`, aliases: ['US', 'USA', 'America', 'My'], builtin: true },
  { id: 'vietnam', iso: '704', name: 'Vietnam', flag: `${FLAG_BASE}/VIETNAM.webp`, aliases: ['Viet Nam', 'VN', 'Viet Nam'], builtin: true },
];

/** Built-in + custom (Firestore) countries, one per name (built-in wins),
 * sorted A-Z. */
export function mergeCountries(custom = []) {
  const seen = new Set(BUILTIN_COUNTRIES.map((c) => c.name.toLowerCase()));
  const extra = custom
    .filter((c) => c.name && !seen.has(c.name.toLowerCase()))
    .map((c) => ({ id: c.id, name: c.name, flag: c.flag || '', aliases: [], builtin: false }));
  return [...BUILTIN_COUNTRIES, ...extra].sort((a, b) => a.name.localeCompare(b.name));
}

/** Case-insensitive exact match on name or alias. */
export function findCountry(list, text) {
  const q = String(text ?? '').trim().toLowerCase();
  if (!q) return null;
  return list.find((c) => c.name.toLowerCase() === q || c.aliases.some((a) => a.toLowerCase() === q)) ?? null;
}
