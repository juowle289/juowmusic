import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Sparkles, X } from 'lucide-react';
import { artistsAdmin, refreshPublicCaches, songsAdmin, toMillis } from '@/lib/adminData';
import {
  GENIUS_READY,
  fetchGenius,
  geniusArtistPatch,
  geniusSongPatch,
  missingArtistFields,
  missingSongFields,
} from '@/components/admin/MetadataAutofill';
import { cn } from '@/lib/utils';

/**
 * "Lấy dữ liệu Genius" for the admin Songs / Artists tables.
 *
 * Runs one row at a time (concurrency 1, ~400 ms pause after every Genius call) and reuses the exact
 * fill-empty-only rules of the single forms (`geniusSongPatch` / `geniusArtistPatch` in
 * MetadataAutofill.jsx): a field that already has a value is never touched, and only the changed
 * fields are written (`update()` sends the patch alone, so nothing else in the doc is rewritten).
 * A row whose fillable fields are all present is skipped BEFORE any Genius call.
 * One bad row (not found, timeout, edit conflict) is recorded and the batch carries on; only errors
 * that would repeat for every row (not signed in, token missing/rejected, hourly cap) stop it.
 * The public index is rebuilt ONCE at the end instead of after every write.
 */
const DELAY_MS = 400;
const FATAL_STATUS = new Set([401, 429, 503]);
const FATAL_CODES = new Set(['genius_token_rejected', 'genius_not_configured', 'genius_rate_limited', 'rate_limited']);

const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const text = (v) => String(v ?? '').trim();

const KINDS = {
  songs: {
    api: songsAdmin,
    noun: 'bài hát',
    label: (row) => row.songTitle || row.id,
    /** -> { skip } (nothing to do, no Genius call) or { params } for fetchGenius */
    prepare(doc) {
      if (!text(doc.songTitle) || !text(doc.artistName)) return { skip: true };
      if (missingSongFields(doc).length === 0) return { skip: true };
      return { params: { type: 'song', q: text(doc.songTitle), artist: text(doc.artistName) } };
    },
    merge: (doc, g) => geniusSongPatch(doc, g),
  },
  artists: {
    api: artistsAdmin,
    noun: 'nghệ sĩ',
    label: (row) => row.displayName || row.id,
    prepare(doc) {
      const name = text(doc.displayName);
      if (!name || missingArtistFields(doc, name).length === 0) return { skip: true };
      return { params: { type: 'artist', q: name }, name };
    },
    merge: (doc, g, plan) => geniusArtistPatch(doc, g, plan.name),
  },
};

const btn =
  'inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-border px-3 text-xs font-medium text-foreground transition-colors hover:border-juow-accent disabled:cursor-not-allowed disabled:opacity-45 disabled:hover:border-border';

const EMPTY_STATS = { total: 0, done: 0, updated: 0, skipped: 0, failed: 0, errors: [], current: '', stopped: false, fatal: '', syncing: false };

/**
 * @param {{ kind: 'songs'|'artists', rows: object[], scopeLabel: string, onFinished?: () => void }} props
 *   `rows` = the rows to process (read-only built-ins already excluded); `scopeLabel` describes them
 *   in the confirmation ("đang chọn" / "đang hiển thị (đã lọc)" / "toàn bộ").
 */
export default function GeniusBulkFill({ kind, rows, scopeLabel, onFinished }) {
  const cfg = KINDS[kind];
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState('confirm'); // confirm | running | done
  const [stats, setStats] = useState(EMPTY_STATS);
  const stopRef = useRef(false);
  const running = phase === 'running';

  // Leaving the page mid-run would silently cut the batch short.
  useEffect(() => {
    if (!running) return undefined;
    const warn = (e) => {
      e.preventDefault();
      e.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [running]);

  function openDialog() {
    setStats(EMPTY_STATS);
    setPhase('confirm');
    setOpen(true);
  }

  async function run() {
    const queue = rows.map((row) => ({ id: row.id, label: cfg.label(row) })); // snapshot: later filter changes don't affect the run
    const s = { ...EMPTY_STATS, errors: [], total: queue.length };
    stopRef.current = false;
    setPhase('running');
    setStats({ ...s });

    for (const item of queue) {
      if (stopRef.current) {
        s.stopped = true;
        break;
      }
      s.current = item.label;
      setStats({ ...s, errors: [...s.errors] });

      let calledGenius = false;
      let fatal = false;
      try {
        const doc = await cfg.api.get(item.id); // full doc: the admin index only carries a few columns
        if (!doc) throw new Error('Không còn tồn tại trong Firestore.');
        const plan = cfg.prepare(doc);
        if (plan.skip) {
          s.skipped += 1;
        } else {
          calledGenius = true;
          const g = await fetchGenius(plan.params);
          if (!g.found) throw new Error('Không tìm thấy trên Genius.');
          const { patch, filled } = cfg.merge(doc, g, plan);
          if (filled.length === 0) {
            s.skipped += 1;
          } else {
            // baseUpdatedAt: refuse (instead of overwrite) if someone saved this record meanwhile.
            await cfg.api.update(item.id, patch, { baseUpdatedAt: toMillis(doc.updatedAt), skipRefresh: true });
            s.updated += 1;
          }
        }
      } catch (err) {
        s.failed += 1;
        s.errors.push({ label: item.label, message: err?.message || 'Lỗi không xác định.' });
        if (FATAL_STATUS.has(err?.status) || FATAL_CODES.has(err?.code)) {
          s.fatal = err.message;
          fatal = true;
        }
      }
      s.done += 1;
      setStats({ ...s, errors: [...s.errors] });
      if (fatal) break;
      if (calledGenius && !stopRef.current) await sleep(DELAY_MS);
    }

    s.current = '';
    if (s.updated > 0) {
      setStats({ ...s, errors: [...s.errors], syncing: true });
      try {
        await refreshPublicCaches(); // one index rebuild for the whole batch
      } catch {
        // refreshPublicCaches already reports a failed rebuild to the admin banner
      }
      s.syncing = false;
    }
    setStats({ ...s, errors: [...s.errors] });
    setPhase('done');
    onFinished?.();
  }

  const disabledReason = !GENIUS_READY ? 'Chờ endpoint api/genius.js' : rows.length === 0 ? `Không có ${cfg.noun} nào để xử lý` : '';
  const counts = `Đã cập nhật ${stats.updated} · Bỏ qua ${stats.skipped} · Lỗi ${stats.failed}`;
  const pct = stats.total ? Math.round((stats.done / stats.total) * 100) : 0;

  return (
    <>
      <button type="button" onClick={openDialog} disabled={Boolean(disabledReason)} title={disabledReason || `Lấy dữ liệu Genius cho ${rows.length} ${cfg.noun} (${scopeLabel})`} className={btn}>
        <Sparkles className="size-3.5" /> Lấy dữ liệu Genius
      </button>

      {open &&
        createPortal(
        <div className="fixed inset-0 z-50 grid place-items-center bg-black/50 p-4" role="dialog" aria-modal="true" aria-label="Lấy dữ liệu Genius">
          <div className="w-full max-w-lg rounded-[4px] border border-border bg-background p-5 text-foreground shadow-xl">
            <div className="mb-3 flex items-start justify-between gap-3">
              <h2 className="font-[family-name:var(--font-anton)] text-lg font-bold">Lấy dữ liệu Genius</h2>
              {!running && (
                <button type="button" onClick={() => setOpen(false)} className="rounded-[3px] p-1 text-muted-foreground hover:text-foreground" aria-label="Đóng">
                  <X className="size-4" />
                </button>
              )}
            </div>

            {phase === 'confirm' && (
              <>
                <p className="text-sm">
                  Sẽ kiểm tra <strong>{rows.length}</strong> {cfg.noun} <span className="text-muted-foreground">({scopeLabel})</span>.
                </p>
                <ul className="mt-3 list-disc space-y-1 pl-5 text-xs text-muted-foreground">
                  <li>Chỉ điền ô đang trống, không ghi đè dữ liệu đã có.</li>
                  <li>Mục đã đủ dữ liệu sẽ bị bỏ qua, không gọi Genius.</li>
                  <li>Chạy lần lượt từng mục (nghỉ ~{DELAY_MS}ms giữa các lần gọi) - có thể mất vài phút; dừng được bất cứ lúc nào.</li>
                  <li>Mục lỗi / không tìm thấy được ghi lại và bỏ qua, không làm dừng cả lượt.</li>
                </ul>
                <div className="mt-5 flex justify-end gap-2">
                  <button type="button" onClick={() => setOpen(false)} className={btn}>
                    Hủy
                  </button>
                  <button type="button" onClick={run} className={cn(btn, 'border-juow-accent text-[#8a6d00] dark:text-juow-accent')}>
                    <Sparkles className="size-3.5" /> Bắt đầu
                  </button>
                </div>
              </>
            )}

            {phase !== 'confirm' && (
              <>
                <p className="text-sm font-medium tabular-nums">
                  {running ? `Đang xử lý ${Math.min(stats.done + 1, stats.total)}/${stats.total}` : `Đã xử lý ${stats.done}/${stats.total}`} · {counts}
                </p>
                <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-muted" aria-hidden>
                  <div className="h-full bg-juow-accent transition-[width]" style={{ width: `${pct}%` }} />
                </div>
                {running && (
                  <p className="mt-2 flex items-center gap-2 truncate text-xs text-muted-foreground">
                    <Loader2 className="size-3.5 shrink-0 animate-spin" />
                    <span className="truncate">
                      {stats.syncing ? 'Đang làm mới chỉ mục tìm kiếm…' : stopRef.current ? 'Đang dừng sau mục hiện tại…' : stats.current}
                    </span>
                  </p>
                )}
                {phase === 'done' && (
                  <p className={cn('mt-3 text-sm', stats.fatal ? 'text-destructive' : 'text-foreground')}>
                    {stats.fatal
                      ? `Đã dừng vì lỗi: ${stats.fatal}`
                      : stats.stopped
                        ? 'Đã dừng theo yêu cầu.'
                        : 'Hoàn tất.'}{' '}
                    {stats.updated > 0 ? 'Bảng đã được làm mới.' : ''}
                  </p>
                )}
                {stats.errors.length > 0 && (
                  <div className="mt-3">
                    <p className="mb-1 text-xs font-medium text-muted-foreground">Danh sách lỗi / không tìm thấy ({stats.errors.length})</p>
                    <ul className="max-h-40 space-y-0.5 overflow-y-auto rounded-[2px] border border-border bg-muted/20 p-2 text-xs">
                      {stats.errors.map((e, i) => (
                        <li key={`${e.label}-${i}`} className="text-destructive">
                          <span className="font-medium">{e.label}</span> - {e.message}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
                <div className="mt-5 flex justify-end gap-2">
                  {running ? (
                    <button
                      type="button"
                      disabled={stats.syncing || stopRef.current}
                      onClick={() => {
                        stopRef.current = true;
                        setStats((prev) => ({ ...prev })); // re-render the "stopping" hint
                      }}
                      className={btn}
                    >
                      Dừng
                    </button>
                  ) : (
                    <button type="button" onClick={() => setOpen(false)} className={btn}>
                      Đóng
                    </button>
                  )}
                </div>
              </>
            )}
          </div>
        </div>,
        document.body,
        )}
    </>
  );
}
