import { useMemo, useState } from 'react';
import { Activity, ChevronDown, Download } from 'lucide-react';
import { useClockStore } from '@/lib/clockSync';
import { summarize, usePartyMetrics } from '@/lib/partyMetrics';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { cn } from '@/lib/utils';

const QUALITY = {
  good: ['Good', 'text-emerald-400'],
  fair: ['Fair', 'text-amber-400'],
  unavailable: ['Unavailable (no /api/time)', 'text-red-400'],
  unsynced: ['Measuring…', 'text-white/50'],
};

function Stat({ label, value, hint }) {
  return (
    <div className="rounded-md border border-white/10 bg-white/[0.03] px-3 py-2" title={hint}>
      <p className="text-[10px] font-semibold uppercase tracking-wider text-white/40">{label}</p>
      <p className="mt-0.5 font-mono text-sm tabular-nums text-white">{value}</p>
    </div>
  );
}

/** The host's own playhead, to hold next to a guest's Local / Expected. */
function HostPosition() {
  const position = usePlayerStore((s) => s.currentTime);
  return <Stat label="Host position" value={`${position.toFixed(2)} s`} hint="This device's playhead (updates about 4 times a second)" />;
}

/** Sparkline of the last N drift samples, +-500 ms full scale, 0 in the middle. */
function DriftChart({ samples }) {
  const W = 320;
  const H = 70;
  const last = samples.slice(-160);
  const pts = last.map((s, i) => {
    const x = (i / Math.max(1, last.length - 1)) * W;
    const y = H / 2 - (Math.max(-500, Math.min(500, s.drift)) / 500) * (H / 2 - 4);
    return `${x.toFixed(1)},${y.toFixed(1)}`;
  });
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className="h-[70px] w-full" role="img" aria-label="Drift over the last 40 seconds">
      <line x1="0" x2={W} y1={H / 2} y2={H / 2} stroke="rgba(255,255,255,0.25)" strokeDasharray="3 3" />
      {[-100, 100].map((ms) => {
        const y = H / 2 - (ms / 500) * (H / 2 - 4);
        return <line key={ms} x1="0" x2={W} y1={y} y2={y} stroke="rgba(254,236,147,0.18)" />;
      })}
      {pts.length > 1 && <polyline points={pts.join(' ')} fill="none" stroke="#feec93" strokeWidth="1.5" />}
    </svg>
  );
}

/**
 * Live view of the synchronisation (collapsible): the device's clock offset to
 * the shared reference, and - for a guest - the measured drift against the
 * host, playbackRate corrections and seeks, plus a CSV export so a run can be
 * analysed afterwards. Also hosts the manual output-latency trim.
 */
export default function SyncDiagnostics({ role, party }) {
  const [open, setOpen] = useState(false);
  const clock = useClockStore();
  const { samples, seeks, rateChanges, manualTrimMs, setManualTrim, reset } = usePartyMetrics();
  const stats = useMemo(() => summarize(samples), [samples]);
  const latest = samples[samples.length - 1];
  const [qLabel, qTone] = QUALITY[clock.quality] ?? QUALITY.unsynced;

  function exportCsv() {
    const header = 't_iso,drift_ms,playback_rate,action,local_s,expected_s';
    const rows = samples.map((s) => `${new Date(s.t).toISOString()},${s.drift.toFixed(1)},${s.rate.toFixed(3)},${s.action},${s.local?.toFixed(3) ?? ''},${s.expected?.toFixed(3) ?? ''}`);
    const meta = `# clock_offset_ms=${clock.offset.toFixed(1)} best_rtt_ms=${clock.rtt?.toFixed(1)} jitter_ms=${clock.jitter?.toFixed(1)} manual_trim_ms=${manualTrimMs}`;
    const blob = new Blob([`${meta}\n${header}\n${rows.join('\n')}`], { type: 'text/csv' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `party-sync-${new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-')}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  }

  return (
    <div className="mt-6 rounded-lg border border-white/10">
      <button type="button" onClick={() => setOpen((o) => !o)} aria-expanded={open} className="flex w-full items-center gap-2 px-4 py-2.5 text-left text-sm text-white/70 hover:text-white">
        <Activity className="size-4 text-juow-accent" />
        Sync diagnostics
        {role === 'guest' && latest && (
          <span className="ml-2 rounded bg-white/10 px-2 py-0.5 font-mono text-xs tabular-nums text-white">
            {latest.drift >= 0 ? '+' : ''}
            {latest.drift.toFixed(0)} ms
          </span>
        )}
        <ChevronDown className={cn('ml-auto size-4 transition-transform', open && 'rotate-180')} />
      </button>

      {open && (
        <div className="space-y-4 border-t border-white/10 px-4 py-4">
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <Stat label="Clock sync" value={<span className={qTone}>{qLabel}</span>} hint="Offset estimation against /api/time (NTP-style)" />
            <Stat label="Clock offset" value={`${clock.offset >= 0 ? '+' : ''}${clock.offset.toFixed(1)} ms`} hint="Reference clock minus this device's clock" />
            <Stat label="Best RTT" value={clock.rtt == null ? '—' : `${clock.rtt.toFixed(0)} ms`} hint="Lowest probe round trip: the uncertainty of the offset is at most half of it" />
            <Stat label="Jitter" value={clock.jitter == null ? '—' : `${clock.jitter.toFixed(1)} ms`} hint="Spread of the kept offset samples" />
          </div>

          {role === 'host' ? (
            <>
              <div className="grid grid-cols-2 gap-2">
                <HostPosition />
              </div>
              <p className="text-xs leading-relaxed text-white/50">
                You are the reference: every few seconds (and instantly on play / pause / song change / scrub) your position is broadcast together with the
                shared-clock time at which it was read{party?.clockQuality ? ` (clock: ${party.clockQuality})` : ''}. Guests extrapolate from it.
              </p>
            </>
          ) : (
            <>
              <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                <Stat label="Drift now" value={latest ? `${latest.drift >= 0 ? '+' : ''}${latest.drift.toFixed(0)} ms` : '—'} hint="Positive = you are ahead of the host" />
                <Stat label="Mean |drift|" value={stats ? `${stats.mean.toFixed(0)} ms` : '—'} hint={`over ${stats?.n ?? 0} samples`} />
                <Stat label="95th pct" value={stats ? `${stats.p95.toFixed(0)} ms` : '—'} />
                <Stat label="Rate / seeks" value={`${(latest?.rate ?? 1).toFixed(3)}× · ${seeks}`} hint={`${rateChanges} rate adjustments, ${seeks} hard seeks`} />
              </div>
              <div className="grid grid-cols-2 gap-2">
                <Stat label="Local" value={latest?.local == null ? '—' : `${latest.local.toFixed(2)} s`} hint="Where this device's player is" />
                <Stat label="Expected" value={latest?.expected == null ? '—' : `${latest.expected.toFixed(2)} s`} hint="Where it should be, worked out from the host's position and the shared clock" />
              </div>
              <DriftChart samples={samples} />
              <p className="text-[11px] text-white/40">Last ~40 s, dashed line = perfectly in sync, faint lines = ±100 ms. Correction depends on the device: iPhone and YouTube never change speed, and only seek when the error is large (iPhone: above 2.2 s).</p>

              <label className="block text-xs text-white/60">
                Output latency trim: <span className="font-mono text-white">{manualTrimMs >= 0 ? '+' : ''}{manualTrimMs} ms</span>
                <input type="range" min={-300} max={300} step={10} value={manualTrimMs} onChange={(e) => setManualTrim(Number(e.target.value))} className="mt-1 block w-full accent-[#feec93]" />
                <span className="text-[11px] text-white/40">Browsers can't see every delay (e.g. a Bluetooth speaker). If you hear yourself behind/ahead of the host, nudge this.</span>
              </label>

              <div className="flex gap-2">
                <button type="button" onClick={exportCsv} disabled={samples.length === 0} className="inline-flex items-center gap-1.5 rounded border border-white/20 px-3 py-1.5 text-xs text-white hover:border-juow-accent disabled:opacity-40">
                  <Download className="size-3.5" /> Export CSV
                </button>
                <button type="button" onClick={reset} className="rounded px-3 py-1.5 text-xs text-white/50 hover:text-white">
                  Reset
                </button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
