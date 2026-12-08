/** /robots.txt - generated so it can point at this deployment's own sitemap
 * (a static file can't know the domain). */
export default function handler(request, response) {
  const host = request.headers['x-forwarded-host'] || request.headers.host;
  if (process.env.SITE_NOINDEX === 'true') {
    response.setHeader('Content-Type', 'text/plain; charset=utf-8');
    response.status(200).send('User-agent: *\nDisallow: /\n');
    return;
  }
  const lines = [
    'User-agent: *',
    'Allow: /',
    'Disallow: /admin',
    'Disallow: /tools/',
    'Disallow: /api/',
    'Disallow: /profile',
    '',
    `Sitemap: https://${host}/sitemap.xml`,
    '',
  ];
  response.setHeader('Content-Type', 'text/plain; charset=utf-8');
  response.setHeader('Cache-Control', 'public, s-maxage=86400');
  response.status(200).send(lines.join('\n'));
}
