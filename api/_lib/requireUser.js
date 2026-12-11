import { createRemoteJWKSet, jwtVerify } from 'jose';

// Same verification as requireAdmin.js, minus the admin check: any Firebase
// account counts, including the silent anonymous ones the app creates for
// guests (src/lib/ensureAuth.js). It exists so the third-party proxies below
// (YouTube, LRCLIB) can't be used as an open relay by strangers.
const PROJECT_ID = process.env.FIREBASE_PROJECT_ID || 'juowmusic';
const JWKS = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);

export async function requireUser(request) {
  const authHeader = request.headers.authorization || request.headers.Authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7) : null;
  if (!token) throw new Error('Missing Authorization header');
  const { payload } = await jwtVerify(token, JWKS, {
    issuer: `https://securetoken.google.com/${PROJECT_ID}`,
    audience: PROJECT_ID,
  });
  return payload;
}
