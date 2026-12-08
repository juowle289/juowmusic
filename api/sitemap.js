import fs from 'node:fs';
import path from 'node:path';

const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'juowmusic';

/** Slugs of the hand-written pages (src/data/lyrics/*.json, src/data/artists/*.json). */
function staticSlugs() {
  const root = process.cwd();
  const songs = [];
  const artists = [];
  try {
    for (const f of fs.readdirSync(path.join(root, 'src/data/lyrics'))) {
      if (f.endsWith('.json')) songs.push(f.replace(/\.json$/, ''));
    }
  } catch {
    // data folder not bundled - the sitemap just lists fewer pages
  }
  try {
    for (const f of fs.readdirSync(path.join(root, 'src/data/artists'))) {
      if (!f.endsWith('.json')) continue;
      const slug = JSON.parse(fs.readFileSync(path.join(root, 'src/data/artists', f), 'utf8')).slug;
      if (slug) artists.push(slug);
    }
  } catch {
    // same
  }
  return { songs, artists };
}

/** Admin-created pages, read from the public index doc (readable by anyone
 * under firestore.rules) through Firestore's REST API - no service key needed. */
async function indexedSlugs() {
  try {
    const res = await fetch(
      `https://firestore.googleapis.com/v1/projects/${PROJECT_ID}/databases/(default)/documents/meta/publicIndex`,
    );
    if (!res.ok) return { songs: [], artists: [] };
    const fields = (await res.json()).fields ?? {};
    const ids = (key) =>
      (fields[key]?.arrayValue?.values ?? []).map((v) => v.mapValue?.fields?.id?.stringValue).filter(Boolean);
    return { songs: ids('songs'), artists: ids('artists') };
  } catch {
    return { songs: [], artists: [] };
  }
}

const esc = (s) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

export default async function handler(request, response) {
  if (process.env.SITE_NOINDEX === 'true') {
    response.status(404).send('Sitemap disabled');
    return;
  }
  const host = request.headers['x-forwarded-host'] || request.headers.host;
  const base = `https://${host}`;
  const local = staticSlugs();
  const remote = await indexedSlugs();

  const paths = [
    '/',
    '/explore',
    '/terms',
    '/privacy',
    '/cookies',
    ...[...new Set([...local.songs, ...remote.songs])].map((s) => `/lyrics/${encodeURIComponent(s)}`),
    ...[...new Set([...local.artists, ...remote.artists])].map((s) => `/artist/${encodeURIComponent(s)}`),
  ];

  const xml =
    '<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n' +
    paths.map((p) => `  <url><loc>${esc(base + p)}</loc></url>`).join('\n') +
    '\n</urlset>\n';

  response.setHeader('Content-Type', 'application/xml; charset=utf-8');
  response.setHeader('Cache-Control', 'public, s-maxage=3600, stale-while-revalidate=86400');
  response.status(200).send(xml);
}
