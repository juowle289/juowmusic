import { songsAdmin, artistsAdmin } from '@/lib/adminData';
import { slugify, validateSlug, validateOptionalUrl } from '@/lib/slug';
import { findCountry } from '@/data/countries';

/* ----------------------------------------------------------------------------
 * CSV helpers
 * ------------------------------------------------------------------------- */

/** RFC-4180 style parser: quoted fields, "" escapes, line breaks inside quotes,
 * BOM, comma OR semicolon separated (Excel in many locales saves ";"). Returns
 * an array of objects keyed by the header row. */
export function parseCsv(input) {
  const text = String(input ?? '').replace(/^\uFEFF/, '');
  const firstLine = text.split(/\r?\n/, 1)[0] ?? '';
  const sep = (firstLine.match(/;/g) ?? []).length > (firstLine.match(/,/g) ?? []).length ? ';' : ',';

  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (quoted) {
      if (c === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else quoted = false;
      } else field += c;
    } else if (c === '"') quoted = true;
    else if (c === sep) {
      row.push(field);
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i += 1;
      row.push(field);
      field = '';
      if (row.some((v) => v.trim() !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  row.push(field);
  if (row.some((v) => v.trim() !== '')) rows.push(row);

  if (rows.length === 0) return [];
  const header = rows[0].map((h) => h.trim());
  return rows.slice(1).map((r) => Object.fromEntries(header.map((h, i) => [h, (r[i] ?? '').trim()])));
}

/** Rows (array of objects) -> CSV text with a BOM so Excel opens UTF-8 correctly. */
export function toCsv(rows, columns) {
  const q = (v) => {
    const s = String(v ?? '');
    return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  return `\uFEFF${[columns.join(','), ...rows.map((r) => columns.map((c) => q(r[c])).join(','))].join('\r\n')}`;
}

export function downloadFile(filename, content, type) {
  const url = URL.createObjectURL(new Blob([content], { type }));
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

/* ----------------------------------------------------------------------------
 * Column definitions (CSV) + aliases accepted on import
 * ------------------------------------------------------------------------- */

export const SONG_COLUMNS = ['slug', 'songTitle', 'artistName', 'artistSlug', 'genre', 'status', 'releaseDate', 'coverSrc', 'audioSrc', 'producers', 'description', 'lyrics'];
export const ARTIST_COLUMNS = ['slug', 'displayName', 'genre', 'country', 'status', 'avatarImg', 'coverImg', 'bio', 'links', 'fanbase'];

const ALIASES = {
  slug: ['slug', 'id'],
  songTitle: ['songtitle', 'title', 'song', 'name'],
  artistName: ['artistname', 'artist'],
  artistSlug: ['artistslug'],
  displayName: ['displayname', 'name', 'artist'],
  genre: ['genre', 'genres'],
  status: ['status'],
  releaseDate: ['releasedate', 'released', 'date'],
  coverSrc: ['coversrc', 'cover', 'coverurl', 'image'],
  audioSrc: ['audiosrc', 'audio', 'audiourl'],
  producers: ['producers', 'producer'],
  description: ['description', 'about'],
  lyrics: ['lyrics', 'lyric'],
  country: ['country'],
  avatarImg: ['avatarimg', 'avatar', 'avatarurl', 'photo'],
  coverImg: ['coverimg', 'coverimage'],
  bio: ['bio'],
  links: ['links'],
  fanbase: ['fanbase'],
};

const normKey = (k) => String(k).toLowerCase().replace(/[\s_-]/g, '');

/** First non-empty value among a row's aliased columns (JSON or CSV row). */
function pick(row, field) {
  const wanted = ALIASES[field] ?? [normKey(field)];
  for (const [k, v] of Object.entries(row)) {
    if (wanted.includes(normKey(k)) && v !== undefined && v !== null && String(v).trim() !== '') return v;
  }
  return undefined;
}

const str = (v) => (v === undefined || v === null ? undefined : String(v).trim());

/* ----------------------------------------------------------------------------
 * CSV mini-formats for nested artist fields
 *   bio     "AKA: Billie | Genres: Pop"
 *   links   "instagram|https://...; spotify|https://..."
 *   fanbase "Spotify|90M|Monthly Listeners; Instagram|120M|Followers"
 * ------------------------------------------------------------------------- */

const parseBio = (v) =>
  String(v)
    .split('|')
    .map((part) => {
      const i = part.indexOf(':');
      return i > 0 ? { label: part.slice(0, i).trim(), value: part.slice(i + 1).trim() } : null;
    })
    .filter((r) => r && r.label && r.value);

const splitItems = (v) => String(v).split(/;|\n/).map((x) => x.trim()).filter(Boolean);
const parseLinks = (v) =>
  splitItems(v)
    .map((it) => {
      const [platform, ...rest] = it.split('|');
      return { platform: (platform || '').trim().toLowerCase(), url: rest.join('|').trim() };
    })
    .filter((l) => l.platform && l.url);
const parseFanbase = (v) =>
  splitItems(v)
    .map((it) => {
      const [platform, number, label] = it.split('|').map((x) => x?.trim() ?? '');
      return { platform, number, label };
    })
    .filter((f) => f.platform && f.number);

const stringifyBio = (arr) => (arr ?? []).map((r) => `${r.label}: ${r.value}`).join(' | ');
const stringifyLinks = (arr) => (arr ?? []).map((l) => `${l.platform}|${l.url}`).join('; ');
const stringifyFanbase = (arr) => (arr ?? []).map((f) => `${f.platform}|${f.number}|${f.label ?? ''}`).join('; ');

/* ----------------------------------------------------------------------------
 * Export
 * ------------------------------------------------------------------------- */

const cleanDoc = (d) => JSON.parse(JSON.stringify(d, (_k, v) => (v && typeof v.toDate === 'function' ? v.toDate().toISOString() : v)));

/** All docs of a kind as plain, JSON-ready objects (with `slug` = doc id). */
export async function exportDocs(kind) {
  const list = await (kind === 'songs' ? songsAdmin : artistsAdmin).list();
  return list.map((d) => ({ slug: d.id, ...cleanDoc({ ...d, id: undefined }) }));
}

export function docsToCsv(kind, docs) {
  if (kind === 'songs') return toCsv(docs, SONG_COLUMNS);
  return toCsv(
    docs.map((d) => ({ ...d, bio: stringifyBio(d.bio), links: stringifyLinks(d.links), fanbase: stringifyFanbase(d.fanbase) })),
    ARTIST_COLUMNS,
  );
}

export function csvTemplate(kind) {
  const sample =
    kind === 'songs'
      ? [{ slug: 'my-new-song', songTitle: 'My New Song', artistName: 'Some Artist', artistSlug: '', genre: 'Pop', status: 'draft', releaseDate: 'Jan. 1, 2026', coverSrc: 'https://.../cover.webp', audioSrc: 'https://.../song.mp3', producers: 'Producer A, Producer B', description: 'A short description.', lyrics: '[Verse 1]\nFirst line\nSecond line\n\n[Chorus]\nHook line' }]
      : [{ slug: 'some-artist', displayName: 'Some Artist', genre: 'Pop', country: 'Vietnam', status: 'draft', avatarImg: 'https://.../avatar.webp', coverImg: '', bio: 'AKA: Nickname | Active Since: 2015', links: 'instagram|https://instagram.com/...; spotify|https://open.spotify.com/...', fanbase: 'Spotify|12M|Monthly Listeners; Instagram|3.4M|Followers' }];
  return kind === 'songs' ? toCsv(sample, SONG_COLUMNS) : toCsv(sample, ARTIST_COLUMNS);
}

/* ----------------------------------------------------------------------------
 * Parse a file into raw rows
 * ------------------------------------------------------------------------- */

export const MAX_IMPORT_ROWS = 5000;

/** .csv -> rows; .json -> an array, or a backup object ({songs:[...], artists:[...]}). */
export function readRows(kind, filename, text) {
  if (/\.json$/i.test(filename)) {
    const parsed = JSON.parse(text);
    const rows = Array.isArray(parsed) ? parsed : parsed?.[kind];
    if (!Array.isArray(rows)) throw new Error(`This JSON has no "${kind}" array.`);
    return rows;
  }
  return parseCsv(text);
}

/* ----------------------------------------------------------------------------
 * Plan = validate every row and decide create / update / skip / error
 * ------------------------------------------------------------------------- */

const STATUS = new Set(['published', 'draft']);

/**
 * @param {'songs'|'artists'} kind
 * @param {object[]} rows raw rows
 * @param {{existing:Set<string>, artists: {slug:string,name:string}[], countries: object[], onConflict:'update'|'skip', forceDraft:boolean}} ctx
 * @returns {{line:number, slug:string, title:string, action:'create'|'update'|'skip'|'error', errors:string[], warnings:string[], data:object}[]}
 */
export function planImport(kind, rows, ctx) {
  const seen = new Set();
  const isSong = kind === 'songs';
  const artistsByName = new Map(ctx.artists.map((a) => [a.name.toLowerCase(), a.slug]));
  const artistSlugs = new Set(ctx.artists.map((a) => a.slug));

  return rows.map((row, idx) => {
    const errors = [];
    const warnings = [];
    const title = str(pick(row, isSong ? 'songTitle' : 'displayName')) ?? '';
    let slug = str(pick(row, 'slug')) || slugify(title);
    slug = slugify(slug);

    if (!title) errors.push(isSong ? 'Missing song title.' : 'Missing artist name.');
    const slugError = validateSlug(slug, isSong ? 'song' : 'artist');
    if (slugError) errors.push(slugError);
    if (slug && seen.has(slug)) errors.push('Duplicate slug in this file.');
    if (slug) seen.add(slug);

    const data = {};
    const put = (field, value) => {
      if (value !== undefined && value !== '') data[field] = value;
    };

    let status = str(pick(row, 'status'))?.toLowerCase();
    if (status && !STATUS.has(status)) {
      warnings.push(`Unknown status "${status}" - using draft.`);
      status = 'draft';
    }
    if (ctx.forceDraft) status = 'draft';
    put('status', status);

    if (isSong) {
      put('songTitle', title);
      const artistName = str(pick(row, 'artistName'));
      if (!artistName) errors.push('Missing artist name.');
      put('artistName', artistName);
      let artistSlug = slugify(str(pick(row, 'artistSlug')) ?? '');
      if (!artistSlug && artistName) artistSlug = artistsByName.get(artistName.toLowerCase()) ?? '';
      if (artistSlug && !artistSlugs.has(artistSlug)) {
        warnings.push(`Artist page "${artistSlug}" doesn't exist - not linked.`);
        artistSlug = '';
      }
      if (!artistSlug && artistName) warnings.push('Not linked to an artist page.');
      put('artistSlug', artistSlug);
      ['genre', 'releaseDate', 'producers', 'description'].forEach((f) => put(f, str(pick(row, f))));
      put('lyrics', pick(row, 'lyrics') !== undefined ? String(pick(row, 'lyrics')).replace(/\r\n?/g, '\n').trim() : undefined);
      ['coverSrc', 'audioSrc'].forEach((f) => {
        const url = str(pick(row, f));
        const err = validateOptionalUrl(url, f === 'coverSrc' ? 'Cover URL' : 'Audio URL');
        if (err) errors.push(err);
        else put(f, url);
      });
      if (Array.isArray(row.qa)) put('qa', row.qa.filter((q) => q?.question).map((q) => ({ question: String(q.question), answer: String(q.answer ?? '') })));
      if (Array.isArray(row.lineTimestamps) && row.lineTimestamps.every((n) => typeof n === 'number')) put('lineTimestamps', row.lineTimestamps);
    } else {
      put('displayName', title);
      put('genre', str(pick(row, 'genre')));
      const country = str(pick(row, 'country'));
      if (country) {
        const match = findCountry(ctx.countries, country);
        put('country', match ? match.name : country);
        if (match?.flag) put('countryFlag', match.flag);
        else warnings.push(`Country "${country}" isn't in the catalogue - no flag.`);
      }
      ['avatarImg', 'coverImg'].forEach((f) => {
        const url = str(pick(row, f));
        const err = validateOptionalUrl(url, f === 'avatarImg' ? 'Avatar URL' : 'Cover URL');
        if (err) errors.push(err);
        else put(f, url);
      });
      const nested = (field, parse) => {
        const v = pick(row, field);
        if (v === undefined) return;
        put(field, Array.isArray(v) ? v : parse(v));
      };
      nested('bio', parseBio);
      nested('links', parseLinks);
      nested('fanbase', parseFanbase);
      ['albums', 'faq'].forEach((f) => Array.isArray(row[f]) && put(f, row[f]));
      if (row.topTrack && typeof row.topTrack === 'object') put('topTrack', row.topTrack);
    }

    const exists = slug ? ctx.existing.has(slug) : false;
    let action = exists ? 'update' : 'create';
    if (errors.length > 0) action = 'error';
    else if (exists && ctx.onConflict === 'skip') action = 'skip';
    // A brand-new doc needs a status; imported content defaults to draft.
    if (action === 'create' && !data.status) data.status = 'draft';

    return { line: idx + 2, slug, title, action, errors, warnings, data };
  });
}
