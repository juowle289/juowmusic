import { useState } from 'react';
import { BookOpen, Loader2, Sparkles } from 'lucide-react';
import { auth } from '@/firebase';
import { cn } from '@/lib/utils';

/**
 * Auto-fill helpers for the admin artist / song forms.
 * - Wikipedia (vi) REST summary: free, no key, CORS-enabled -> called straight from the browser.
 * - Genius: goes through our own serverless endpoint `api/genius.js` (owned by judo03, key stays
 *   server-side). Flip GENIUS_READY to true once it is deployed.
 *
 * Genius contract the UI expects (adjust here if judo03 returns something else):
 *   GET /api/genius?type=artist&q=<name>
 *     -> { name, avatar, bio, links?: [{ platform, url }] }
 *   GET /api/genius?type=song&q=<title>&artist=<artist name>
 *     -> { title, releaseDate, producers, description, cover }
 * Every field is optional; the forms only ever fill EMPTY fields, never overwrite.
 */
export const GENIUS_READY = true; // api/genius.js needs GENIUS_API_TOKEN on the deployment

const WIKI_SUMMARY = 'https://vi.wikipedia.org/api/rest_v1/page/summary/';

/** vi.wikipedia summary for a title, or null (no page / disambiguation / offline). */
export async function fetchWikipediaSummary(name) {
  const title = String(name ?? '').trim().replace(/\s+/g, '_');
  if (!title) return null;
  const res = await fetch(`${WIKI_SUMMARY}${encodeURIComponent(title)}?redirect=true`, { headers: { Accept: 'application/json' } });
  if (res.status === 404) return null;
  if (!res.ok) throw new Error(`Wikipedia returned ${res.status}.`);
  const data = await res.json();
  if (data.type === 'disambiguation' || !data.extract) return null;
  return {
    title: data.title || name,
    description: data.description || '',
    extract: data.extract,
    image: data.thumbnail?.source || data.originalimage?.source || '',
    url: data.content_urls?.desktop?.page || '',
  };
}

/** Authenticated call to api/genius.js. A miss is a normal `{ found: false }`; real errors throw. */
export async function fetchGenius(params) {
  const user = auth.currentUser;
  if (!user) throw new Error('Bạn cần đăng nhập.');
  const res = await fetch(`/api/genius?${new URLSearchParams(params)}`, {
    headers: { Authorization: `Bearer ${await user.getIdToken()}` },
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    const err = new Error(data.message || data.error || `Genius lookup failed (${res.status}).`);
    err.status = res.status;
    err.code = data.error || '';
    throw err;
  }
  return data;
}

// ---- Fill-empty-only merge rules, shared by the single forms below and the bulk fetch (GeniusBulkFill) ----

const isEmpty = (v) => !String(v ?? '').trim();
// [doc/form key, key in the api/genius.js song response, label]
const SONG_FILL = [
  ['releaseDate', 'releaseDate', 'ngày phát hành'],
  ['producers', 'producers', 'producer'],
  ['description', 'description', 'mô tả'],
  ['coverSrc', 'cover', 'ảnh bìa'],
];

/** Song fields (of a form or a stored doc) that Genius could still fill = the empty ones. */
export const missingSongFields = (form) => SONG_FILL.filter(([key]) => isEmpty(form[key])).map(([key]) => key);

/** Genius song response -> { patch, filled }: ONLY fields that are empty in `form`, never an overwrite. */
export function geniusSongPatch(form, g) {
  const patch = {};
  const filled = [];
  SONG_FILL.forEach(([key, gKey, label]) => {
    if (g[gKey] && isEmpty(form[key])) {
      patch[key] = g[gKey];
      filled.push(label);
    }
  });
  return { patch, filled };
}

const bioQuestion = (name) => `${name} là ai?`;

/** Artist fields that Genius could still fill: avatar, bio (as the "<name> là ai?" FAQ row) and links. */
export function missingArtistFields(form, name) {
  const out = [];
  if (isEmpty(form.avatarImg)) out.push('avatarImg');
  if (!(form.faq ?? []).some((q) => q.question === bioQuestion(name))) out.push('faq');
  if ((form.links ?? []).length === 0) out.push('links');
  return out;
}

/** Genius artist response -> { patch, filled }: ONLY fields that are empty in `form`, never an overwrite. */
export function geniusArtistPatch(form, g, name) {
  const patch = {};
  const filled = [];
  if (g.avatar && isEmpty(form.avatarImg)) {
    patch.avatarImg = g.avatar;
    filled.push('ảnh đại diện');
  }
  if (g.bio && !(form.faq ?? []).some((q) => q.question === bioQuestion(name))) {
    patch.faq = [...(form.faq ?? []), { question: bioQuestion(name), answer: g.bioUrl ? `${g.bio}\n\nNguồn: ${g.bioUrl}` : g.bio }];
    filled.push('tiểu sử');
  }
  if (Array.isArray(g.links) && g.links.length && (form.links ?? []).length === 0) {
    patch.links = g.links;
    filled.push('links');
  }
  return { patch, filled };
}

const btn =
  'inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-border px-3 text-xs font-medium text-foreground transition-colors hover:border-juow-accent disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-border';

/**
 * Artist form: "Wikipedia" (vi) + "Genius" buttons. `onApply(patch)` receives only the fields that
 * were empty in the form - the parent merges them in.
 *
 * @param {{ name: string, form: object, onApply: (patch: object) => void, showWikipedia?: boolean }} props
 */
export function ArtistAutofill({ name, form, onApply }) {
  const [busy, setBusy] = useState('');
  const [msg, setMsg] = useState(null); // { tone: 'ok'|'warn'|'err', text }
  const trimmed = name.trim();

  async function runWikipedia() {
    setBusy('wiki');
    setMsg(null);
    try {
      const w = await fetchWikipediaSummary(trimmed);
      if (!w) {
        setMsg({ tone: 'warn', text: `Không tìm thấy trang Wikipedia tiếng Việt cho "${trimmed}". Thử gõ đúng tên trang (vd. "Sơn Tùng M-TP").` });
        return;
      }
      const patch = {};
      const filled = [];
      const bio = form.bio ?? [];
      if (w.description && !bio.some((r) => r.label?.toLowerCase() === 'description')) {
        patch.bio = [...bio, { label: 'Description', value: w.description }];
        filled.push('mô tả ngắn');
      }
      const faq = form.faq ?? [];
      const question = `${w.title} là ai?`;
      if (!faq.some((q) => q.question === question)) {
        patch.faq = [...faq, { question, answer: w.url ? `${w.extract}\n\nNguồn: Wikipedia - ${w.url}` : w.extract }];
        filled.push('tiểu sử (thêm vào FAQ)');
      }
      if (w.image && !String(form.avatarImg ?? '').trim()) {
        patch.avatarImg = w.image;
        filled.push('ảnh đại diện');
      }
      if (filled.length === 0) {
        setMsg({ tone: 'warn', text: 'Các ô liên quan đã có dữ liệu - không ghi đè gì.' });
        return;
      }
      onApply(patch);
      setMsg({ tone: 'ok', text: `Đã điền: ${filled.join(', ')}. Xem lại rồi bấm Save.` });
    } catch (err) {
      setMsg({ tone: 'err', text: err.message || 'Không gọi được Wikipedia.' });
    } finally {
      setBusy('');
    }
  }

  async function runGenius() {
    setBusy('genius');
    setMsg(null);
    try {
      const g = await fetchGenius({ type: 'artist', q: trimmed });
      if (!g.found) {
        setMsg({ tone: 'warn', text: `Genius không tìm thấy nghệ sĩ "${trimmed}". Thử đúng tên quốc tế, hoặc dùng nút Wikipedia.` });
        return;
      }
      const { patch, filled } = geniusArtistPatch(form, g, trimmed);
      if (filled.length === 0) {
        setMsg({ tone: 'warn', text: 'Các ô Genius có thể điền đều đã có dữ liệu - không ghi đè gì.' });
        return;
      }
      onApply(patch);
      setMsg({ tone: 'ok', text: `Genius: đã điền ${filled.join(', ')}.` });
    } catch (err) {
      setMsg({ tone: 'err', text: err.message || 'Không gọi được Genius.' });
    } finally {
      setBusy('');
    }
  }

  return (
    <div className="rounded-[2px] border border-border bg-muted/20 p-3">
      <p className="mb-2 text-xs font-medium text-muted-foreground">Tự động điền (chỉ điền ô đang trống, không ghi đè)</p>
      <div className="flex flex-wrap gap-2">
        <button type="button" onClick={runWikipedia} disabled={!trimmed || Boolean(busy)} className={btn}>
          {busy === 'wiki' ? <Loader2 className="size-3.5 animate-spin" /> : <BookOpen className="size-3.5" />} Lấy tiểu sử từ Wikipedia
        </button>
        <button
          type="button"
          onClick={runGenius}
          disabled={!GENIUS_READY || !trimmed || Boolean(busy)}
          title={GENIUS_READY ? undefined : 'Chờ endpoint api/genius.js'}
          className={btn}
        >
          {busy === 'genius' ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Lấy từ Genius
        </button>
      </div>
      {!trimmed && <p className="mt-2 text-xs text-muted-foreground">Nhập Display name trước.</p>}
      {!GENIUS_READY && <p className="mt-2 text-xs text-muted-foreground">Nút Genius sẽ bật khi api/genius.js sẵn sàng.</p>}
      {msg && (
        <p className={cn('mt-2 text-xs', msg.tone === 'ok' && 'text-emerald-600 dark:text-emerald-400', msg.tone === 'warn' && 'text-amber-600', msg.tone === 'err' && 'text-destructive')}>
          {msg.text}
        </p>
      )}
    </div>
  );
}

/** Song form: Genius button (title + artist -> release date, producers, description, cover). */
export function SongAutofill({ title, artist, form, onApply }) {
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState(null);
  const ready = GENIUS_READY && title.trim() && artist.trim();

  async function run() {
    setBusy(true);
    setMsg(null);
    try {
      const g = await fetchGenius({ type: 'song', q: title.trim(), artist: artist.trim() });
      if (!g.found) {
        setMsg({ tone: 'warn', text: `Genius không tìm thấy bài "${title.trim()}" của ${artist.trim()}. Kiểm tra lại tên bài / nghệ sĩ.` });
        return;
      }
      const { patch, filled } = geniusSongPatch(form, g);
      if (filled.length === 0) {
        setMsg({ tone: 'warn', text: 'Các ô Genius có thể điền đều đã có dữ liệu - không ghi đè gì.' });
        return;
      }
      onApply(patch);
      setMsg({ tone: 'ok', text: `Đã điền: ${filled.join(', ')}. Xem lại rồi bấm Save.` });
    } catch (err) {
      setMsg({ tone: 'err', text: err.message || 'Không gọi được Genius.' });
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="rounded-[2px] border border-border bg-muted/20 p-3">
      <p className="mb-2 text-xs font-medium text-muted-foreground">Tự động điền metadata (chỉ điền ô đang trống)</p>
      <button type="button" onClick={run} disabled={!ready || busy} title={GENIUS_READY ? undefined : 'Chờ endpoint api/genius.js'} className={btn}>
        {busy ? <Loader2 className="size-3.5 animate-spin" /> : <Sparkles className="size-3.5" />} Lấy từ Genius
      </button>
      {!GENIUS_READY && <p className="mt-2 text-xs text-muted-foreground">Nút này sẽ bật khi api/genius.js sẵn sàng.</p>}
      {msg && (
        <p className={cn('mt-2 text-xs', msg.tone === 'ok' && 'text-emerald-600 dark:text-emerald-400', msg.tone === 'warn' && 'text-amber-600', msg.tone === 'err' && 'text-destructive')}>
          {msg.text}
        </p>
      )}
    </div>
  );
}
