import { Crown } from 'lucide-react';
import SyncDiagnostics from '@/components/SyncDiagnostics';
import { cn } from '@/lib/utils';

const initials = (name) => (name || '?').trim().slice(0, 2).toUpperCase();

/** "Room" tab: who is here (host first), plus the sync diagnostics. */
export default function ListenersPanel({ members, selfName, role, party }) {
  const sorted = [...members].sort((a, b) => (a.role === 'host' ? -1 : 0) - (b.role === 'host' ? -1 : 0));
  return (
    <div className="p-4">
      <p className="mb-3 flex items-center justify-between text-[0.68rem] font-semibold uppercase tracking-[0.22em] text-white/50">
        Listeners <span className="font-mono text-xs normal-case tracking-normal tabular-nums text-white/45">{Math.max(1, members.length)} here</span>
      </p>

      {sorted.length === 0 ? (
        <p className="rounded-[4px] border border-dashed border-white/20 px-4 py-5 text-sm text-white/50">Just you for now. Share the link or QR code to bring people in.</p>
      ) : (
        <ul className="divide-y divide-white/10 rounded-[4px] border border-white/15">
          {sorted.map((m) => {
            const me = m.name === selfName;
            return (
              <li key={m.id} className="flex items-center gap-3 px-3 py-2.5">
                <span className={cn('grid size-9 shrink-0 place-items-center rounded-full text-xs font-bold', m.role === 'host' ? 'bg-juow-accent text-black' : 'bg-white/10 text-white/80')}>{initials(m.name)}</span>
                <span className="min-w-0 flex-1 truncate text-sm">
                  {m.name}
                  {me && <span className="ml-1.5 text-xs text-white/40">(you)</span>}
                </span>
                {m.role === 'host' && (
                  <span className="inline-flex items-center gap-1 text-[0.65rem] font-semibold uppercase tracking-wider text-juow-accent">
                    <Crown className="size-3 fill-current" /> Host
                  </span>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <p className="mt-4 text-xs leading-relaxed text-white/45">Crossfade đang tạm tắt trong phòng nghe chung để giữ đồng bộ.</p>

      <SyncDiagnostics role={role} party={party} />
    </div>
  );
}
