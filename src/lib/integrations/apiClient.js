import { ensureFirebaseUser } from '@/lib/ensureAuth';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message || code);
    this.status = status;
    this.code = code;
  }
}

/** Calls one of our own /api functions with the caller's Firebase ID token
 * (a silent anonymous account is fine). Needs `vercel dev` locally - plain
 * `vite` doesn't serve /api. */
export async function callApi(name, params = {}, { signal, timeoutMs = 15000 } = {}) {
  const user = await ensureFirebaseUser();
  if (!user) throw new ApiError(401, 'auth_unavailable', 'Sign-in is unavailable, so this feature cannot run.');
  const token = await user.getIdToken();
  const qs = new URLSearchParams(Object.entries(params).filter(([, v]) => v !== undefined && v !== null && v !== '').map(([k, v]) => [k, String(v)]));

  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  signal?.addEventListener('abort', () => ctrl.abort(), { once: true });
  try {
    const res = await fetch(`/api/${name}?${qs}`, { headers: { Authorization: `Bearer ${token}` }, signal: ctrl.signal });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new ApiError(res.status, body.error || 'request_failed', body.message);
    return body;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    if (error?.name === 'AbortError') throw new ApiError(0, 'timeout', 'The request took too long.');
    throw new ApiError(0, 'network', 'Could not reach the server. (Running locally? Use `vercel dev` so /api works.)');
  } finally {
    clearTimeout(timer);
  }
}
