import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { collection, getCountFromServer, getDocs, limit, orderBy, query } from 'firebase/firestore';
import { Bar, BarChart, CartesianGrid, Cell, Area, AreaChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { BarChart3, Download, Eye, Loader2, MessageSquare, Music4, Radio, Users } from 'lucide-react';
import { db } from '@/firebase';
import { readAdminIndex, toMillis } from '@/lib/adminData';
import { downloadFile } from '@/lib/adminImport';
import { getPartyStatus } from '@/lib/partyStatus';
import Select from '@/components/admin/Select';
import useDocumentTitle from '@/hooks/useDocumentTitle';
import { useTheme } from '@/components/ThemeProvider';

const RANGES = [
  [7, 'Last 7 days'],
  [30, 'Last 30 days'],
  [90, 'Last 90 days'],
];
const DAY = 86_400_000;

const dayKey = (ms) => new Date(ms).toISOString().slice(0, 10);
const shortDay = (k) => k.slice(5).replace('-', '/');

/** Empty buckets for every day of the range, so a quiet day shows as 0. */
function emptyDays(days) {
  const end = new Date();
  end.setHours(0, 0, 0, 0);
  return Array.from({ length: days }, (_, i) => ({ day: dayKey(end.getTime() - (days - 1 - i) * DAY + 12 * 3_600_000), v: 0 }));
}

function countByDay(times, days) {
  const buckets = emptyDays(days);
  const idx = new Map(buckets.map((b, i) => [b.day, i]));
  times.forEach((t) => {
    const i = idx.get(dayKey(t));
    if (i !== undefined) buckets[i].v += 1;
  });
  return buckets.map((b) => ({ day: shortDay(b.day), v: b.v }));
}

function tally(list, pick) {
  const m = new Map();
  list.forEach((x) => {
    const k = pick(x) || 'Unspecified';
    m.set(k, (m.get(k) ?? 0) + 1);
  });
  return [...m.entries()].map(([name, value]) => ({ name, value })).sort((a, b) => b.value - a.value);
}

function Kpi({ icon: Icon, label, value, hint }) {
  return (
    <div className="flex items-center gap-3 rounded-[3px] border border-border bg-muted/20 p-4">
      <div className="grid size-10 shrink-0 place-items-center rounded-[3px] bg-juow-accent/15 text-[#8a6d00] dark:text-juow-accent">
        <Icon className="size-5" />
      </div>
      <div className="min-w-0">
        <p className="text-xl font-bold tabular-nums text-foreground">{value ?? '—'}</p>
        <p className="truncate text-xs text-muted-foreground">{label}</p>
        {hint && <p className="truncate text-[11px] text-muted-foreground/70">{hint}</p>}
      </div>
    </div>
  );
}

function Panel({ title, note, children }) {
  return (
    <section className="rounded-[3px] border border-border bg-muted/20 p-4">
      <h2 className="text-sm font-semibold text-foreground">{title}</h2>
      {note && <p className="mb-3 text-xs text-muted-foreground">{note}</p>}
      <div className={note ? '' : 'mt-3'}>{children}</div>
    </section>
  );
}

const Empty = () => <p className="py-10 text-center text-xs text-muted-foreground">No data for this period yet.</p>;

export default function AdminReports() {
  useDocumentTitle('Admin · Reports');
  const { isDark } = useTheme();
  const accent = isDark ? '#feec93' : '#8a6d00';
  const axis = isDark ? '#9ca3af' : '#6b7280';
  const grid = isDark ? 'rgba(255,255,255,0.08)' : 'rgba(0,0,0,0.08)';
  const tipStyle = { background: isDark ? '#0b0b0c' : '#fff', border: `1px solid ${grid}`, borderRadius: 2, fontSize: 12, color: isDark ? '#fff' : '#111' };

  const [days, setDays] = useState(30);
  const [data, setData] = useState(null);
  const [error, setError] = useState('');

  useEffect(() => {
    let alive = true;
    (async () => {
      const part = async (fn, fallback) => {
        try {
          return await fn();
        } catch {
          return fallback;
        }
      };
      const [index, comments, parties, audit, userCount, reportCount] = await Promise.all([
        readAdminIndex().catch((e) => {
          throw e;
        }),
        part(() => getDocs(query(collection(db, 'comments'), orderBy('createdAt', 'desc'), limit(500))).then((s) => s.docs.map((d) => d.data())), null),
        part(() => getDocs(query(collection(db, 'parties'), orderBy('createdAt', 'desc'), limit(200))).then((s) => s.docs.map((d) => d.data())), null),
        part(() => getDocs(query(collection(db, 'adminAuditLog'), orderBy('createdAt', 'desc'), limit(500))).then((s) => s.docs.map((d) => d.data())), null),
        part(() => getCountFromServer(collection(db, 'users')).then((s) => s.data().count), null),
        part(() => getCountFromServer(collection(db, 'reports')).then((s) => s.data().count), null),
      ]);
      if (alive) setData({ index, comments, parties, audit, userCount, reportCount });
    })().catch((e) => alive && setError(e.message || 'Could not load the report.'));
    return () => {
      alive = false;
    };
  }, []);

  const report = useMemo(() => {
    if (!data) return null;
    const { songs, artists } = data.index;
    const since = Date.now() - days * DAY;
    const inRange = (list, key = 'createdAt') => (list ?? []).map((x) => toMillis(x[key])).filter((t) => t && t >= since);
    const published = songs.filter((s) => s.status !== 'draft');
    const totalViews = songs.reduce((n, s) => n + (s.views || 0), 0);
    const commentTimes = inRange(data.comments);
    const partyTimes = inRange(data.parties);
    const liveParties = (data.parties ?? []).filter((p) => getPartyStatus(p) === 'live').length;
    const topSongs = [...published].sort((a, b) => (b.views || 0) - (a.views || 0)).slice(0, 8).map((s) => ({ name: s.songTitle || s.id, value: s.views || 0 }));
    const songsPerArtist = tally(published, (s) => s.artistName).slice(0, 8);
    const topCommented = tally((data.comments ?? []).filter((c) => (toMillis(c.createdAt) ?? 0) >= since), (c) => c.songSlug).slice(0, 8);
    return {
      kpi: {
        songs: songs.length,
        published: published.length,
        drafts: songs.length - published.length,
        artists: artists.length,
        views: totalViews,
        comments: commentTimes.length,
        parties: partyTimes.length,
        liveParties,
      },
      topSongs,
      byGenre: tally(songs, (s) => s.genre).slice(0, 8),
      byCountry: tally(artists, (a) => a.country).slice(0, 8),
      songsPerArtist,
      topCommented,
      added: countByDay(
        [...songs, ...artists].map((x) => x.createdAt).filter((t) => t && t >= since),
        days,
      ),
      commentsPerDay: data.comments ? countByDay(commentTimes, days) : null,
      partiesPerDay: data.parties ? countByDay(partyTimes, days) : null,
      auditActions: tally(inRange(data.audit).length ? (data.audit ?? []).filter((e) => (toMillis(e.createdAt) ?? 0) >= since) : [], (e) => e.action),
    };
  }, [data, days]);

  function exportCsv() {
    if (!report) return;
    const rows = [
      ['Metric', 'Value'],
      [`Period`, `Last ${days} days`],
      ['Songs (total)', report.kpi.songs],
      ['Songs (published)', report.kpi.published],
      ['Songs (draft)', report.kpi.drafts],
      ['Artists', report.kpi.artists],
      ['Total views', report.kpi.views],
      ['Accounts', data.userCount ?? ''],
      ['Comments in period', report.kpi.comments],
      ['Open comment reports', data.reportCount ?? ''],
      ['Listening parties in period', report.kpi.parties],
      [],
      ['Top songs by views', 'Views'],
      ...report.topSongs.map((s) => [s.name, s.value]),
      [],
      ['Songs by genre', 'Count'],
      ...report.byGenre.map((g) => [g.name, g.value]),
      [],
      ['Artists by country', 'Count'],
      ...report.byCountry.map((g) => [g.name, g.value]),
    ];
    const csv = rows.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\n');
    downloadFile(`juowmusic-report-${new Date().toISOString().slice(0, 10)}.csv`, `\uFEFF${csv}`, 'text/csv;charset=utf-8');
  }

  if (error)
    return (
      <p className="text-sm text-destructive">
        {error}
      </p>
    );
  if (!report)
    return (
      <p className="flex items-center gap-2 text-sm text-muted-foreground">
        <Loader2 className="size-4 animate-spin" /> Building the report…
      </p>
    );

  const barChart = (rows, color = accent) =>
    rows.length === 0 ? (
      <Empty />
    ) : (
      <ResponsiveContainer width="100%" height={Math.max(160, rows.length * 30)}>
        <BarChart data={rows} layout="vertical" margin={{ left: 8, right: 16 }}>
          <CartesianGrid horizontal={false} stroke={grid} />
          <XAxis type="number" allowDecimals={false} tick={{ fill: axis, fontSize: 11 }} stroke={grid} />
          <YAxis type="category" dataKey="name" width={110} tick={{ fill: axis, fontSize: 11 }} stroke={grid} />
          <Tooltip contentStyle={tipStyle} cursor={{ fill: grid }} />
          <Bar dataKey="value" radius={[0, 2, 2, 0]}>
            {rows.map((_, i) => (
              <Cell key={i} fill={color} fillOpacity={1 - i * 0.07} />
            ))}
          </Bar>
        </BarChart>
      </ResponsiveContainer>
    );

  const area = (rows, name) =>
    !rows || rows.every((r) => r.v === 0) ? (
      <Empty />
    ) : (
      <ResponsiveContainer width="100%" height={200}>
        <AreaChart data={rows} margin={{ left: -16, right: 8, top: 6 }}>
          <CartesianGrid vertical={false} stroke={grid} />
          <XAxis dataKey="day" tick={{ fill: axis, fontSize: 11 }} stroke={grid} interval="preserveStartEnd" minTickGap={24} />
          <YAxis allowDecimals={false} tick={{ fill: axis, fontSize: 11 }} stroke={grid} />
          <Tooltip contentStyle={tipStyle} formatter={(v) => [v, name]} />
          <Area type="monotone" dataKey="v" stroke={accent} fill={accent} fillOpacity={0.18} strokeWidth={2} />
        </AreaChart>
      </ResponsiveContainer>
    );

  const { kpi } = report;
  return (
    <div className="max-w-6xl">
      <div className="mb-5 flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <BarChart3 className="size-5 text-[#8a6d00] dark:text-juow-accent" />
          <h1 className="font-[family-name:var(--font-anton)] text-2xl font-bold text-foreground">Reports</h1>
        </div>
        <div className="flex items-center gap-2">
          <Select value={days} onChange={(v) => setDays(Number(v))} options={RANGES} className="w-40" aria-label="Report period" />
          <button type="button" onClick={exportCsv} className="inline-flex h-8 items-center gap-1.5 rounded-[3px] border border-border px-3 text-xs font-medium text-foreground transition-colors hover:border-juow-accent">
            <Download className="size-3.5" /> Export CSV
          </button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi icon={Music4} label="Songs" value={kpi.songs} hint={`${kpi.published} published · ${kpi.drafts} draft`} />
        <Kpi icon={Users} label="Artists" value={kpi.artists} hint={data.userCount != null ? `${data.userCount} accounts` : undefined} />
        <Kpi icon={Eye} label="Total song views" value={kpi.views.toLocaleString()} hint="Admin-created songs" />
        <Kpi icon={MessageSquare} label={`Comments (${days}d)`} value={data.comments ? kpi.comments : null} hint={data.reportCount != null ? `${data.reportCount} reports filed` : undefined} />
        <Kpi icon={Radio} label={`Parties created (${days}d)`} value={data.parties ? kpi.parties : null} hint={`${kpi.liveParties} live now`} />
      </div>

      <div className="mt-5 grid gap-4 lg:grid-cols-2">
        <Panel title="Content added" note={`Songs and artists created in the last ${days} days`}>
          {area(report.added, 'Added')}
        </Panel>
        <Panel title="Comments per day" note="Latest 500 comments">
          {area(report.commentsPerDay, 'Comments')}
        </Panel>
        <Panel title="Listening parties per day" note="Latest 200 rooms">
          {area(report.partiesPerDay, 'Parties')}
        </Panel>
        <Panel title="Top songs by views">{barChart(report.topSongs)}</Panel>
        <Panel title="Songs by genre">{barChart(report.byGenre)}</Panel>
        <Panel title="Artists by country">{barChart(report.byCountry)}</Panel>
        <Panel title="Songs per artist" note="Published songs">
          {barChart(report.songsPerArtist)}
        </Panel>
        <Panel title="Most commented songs" note={`Last ${days} days`}>
          {barChart(report.topCommented)}
        </Panel>
        <Panel title="Admin activity" note={`Audit log entries, last ${days} days`}>
          {barChart(report.auditActions)}
        </Panel>
      </div>

      <p className="mt-5 text-xs text-muted-foreground">
        Built-in songs (from <code>src/data</code>) are not counted in views. Listening history is private per account, so per-user plays aren&apos;t aggregated here.{' '}
        <Link to="/admin/audit-log" className="underline underline-offset-4">Open the audit log</Link>
      </p>
    </div>
  );
}
