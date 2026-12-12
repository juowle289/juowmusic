import { useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Check, ChevronLeft, Copy, ListMusic, Loader2, LogOut, MessageCircle, QrCode, Users } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePartySync } from '@/hooks/usePartySync';
import usePartyConductor from '@/hooks/usePartyConductor';
import usePartyExtras from '@/hooks/usePartyExtras';
import Backdrop from '@/components/party/Backdrop';
import ReactionLayer from '@/components/party/ReactionLayer';
import NowPlaying from '@/components/party/NowPlaying';
import QueuePanel from '@/components/party/QueuePanel';
import ChatPanel from '@/components/party/ChatPanel';
import ListenersPanel from '@/components/party/ListenersPanel';
import JoinGate from '@/components/party/JoinGate';
import ShareRoomModal from '@/components/party/ShareRoomModal';
import { isHostOfParty } from '@/lib/party';
import { summarize, usePartyMetrics } from '@/lib/partyMetrics';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { cn } from '@/lib/utils';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const NICKNAME_KEY = 'juowmusic-party-nickname';
const TABS = [
  ['chat', 'Chat', MessageCircle],
  ['queue', 'Up next', ListMusic],
  ['room', 'Room', Users],
];

/** How well this device follows the host, from the live drift samples. */
function SyncChip() {
  const samples = usePartyMetrics((s) => s.samples);
  const stats = useMemo(() => summarize(samples.slice(-40)), [samples]);
  let label = 'Syncing…';
  let tone = 'bg-white/40';
  if (stats && stats.n >= 6) {
    if (stats.mean < 120) [label, tone] = [`In sync · ±${Math.round(stats.mean)} ms`, 'bg-emerald-400'];
    else if (stats.mean < 400) [label, tone] = [`Adjusting · ±${Math.round(stats.mean)} ms`, 'bg-amber-400'];
    else [label, tone] = [`Catching up · ±${Math.round(stats.mean)} ms`, 'bg-red-400'];
  }
  return (
    <span className="hidden items-center gap-2 rounded-full border border-white/15 px-3 py-1.5 text-[0.7rem] text-white/75 md:inline-flex" title="How closely your audio follows the host">
      <span className={cn('size-1.5 rounded-full', tone)} />
      {label}
    </span>
  );
}

export default function PartyPage() {
  useDocumentTitle('Juowle | Listening Party');
  const { partyId } = useParams();
  const navigate = useNavigate();
  const { user } = useAuth();

  const role = isHostOfParty(partyId) ? 'host' : 'guest';
  const [nickname, setNickname] = useState(() => {
    try {
      return localStorage.getItem(NICKNAME_KEY) || '';
    } catch {
      return '';
    }
  });
  const displayName = user?.displayName || user?.email || nickname;
  const [nicknameInput, setNicknameInput] = useState('');
  const [listening, setListening] = useState(role === 'host'); // a guest has not tapped yet
  const [tab, setTab] = useState('chat');
  const [seenCount, setSeenCount] = useState(0);
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [startingOwn, setStartingOwn] = useState(false);

  const { party, messages, sendMessage } = usePartySync(partyId, role, displayName);
  const { members, events, sendReaction } = usePartyExtras(partyId, displayName, role);
  usePartyConductor(role === 'host');

  const localSong = usePlayerStore((s) => s.currentSong);
  const localIsPlaying = usePlayerStore((s) => s.isPlaying);
  const song = party?.song ?? (role === 'host' ? localSong : null);
  const isPlaying = role === 'host' ? localIsPlaying : !!party?.isPlaying;

  const ended = Boolean(party?.ended && role === 'guest');
  const listeners = Math.max(1, members.length);
  const roomTitle = role === 'host' ? 'Your room' : `${party?.hostName || 'Host'}'s room`;
  const unread = tab === 'chat' ? 0 : Math.max(0, messages.length - seenCount);
  const playbackBlocked = usePlayerStore((s) => s.playbackBlocked);
  // A guest's audio cannot start before their first tap (browser autoplay policy), and
  // the gate comes back if the browser blocks playback again later.
  const needsGate = role === 'guest' && !ended && (!listening || playbackBlocked);

  const saveNickname = () => {
    const trimmed = nicknameInput.trim();
    if (!trimmed) return;
    setNickname(trimmed);
    try {
      localStorage.setItem(NICKNAME_KEY, trimmed);
    } catch {
      // Nickname just won't persist across reloads - not worth blocking on.
    }
  };

  const startListening = (withName) => {
    if (withName && !displayName) saveNickname();
    const store = usePlayerStore.getState();
    store.syncApi?.unlock?.(); // inside the tap: unlocks audio playback for this page
    usePlayerStore.setState({ playbackBlocked: false });
    if (party?.isPlaying) store.setPlaying(true);
    setListening(true);
  };

  // Leaving the room: a YouTube song has no audio for the normal player to continue with,
  // so it (and any such queue entries) must not stay behind in the global player.
  useEffect(
    () => () => {
      usePlayerStore.setState((st) => {
        const playlist = st.playlist.filter((t) => t.sourceType !== 'youtube');
        const stillPlaying = st.currentSong && st.currentSong.sourceType !== 'youtube';
        return {
          playlist,
          currentSong: stillPlaying ? st.currentSong : null,
          isPlaying: stillPlaying ? st.isPlaying : false,
          playlistIndex: stillPlaying ? playlist.findIndex((t) => t.slug === st.currentSong.slug) : -1,
          currentTime: stillPlaying ? st.currentTime : 0,
          duration: stillPlaying ? st.duration : 0,
        };
      });
    },
    [],
  );

  const switchTab = (next) => {
    if (tab === 'chat') setSeenCount(messages.length);
    setTab(next);
  };

  // A host leaving ends the room for everyone (usePartySync marks it ended on
  // unmount), so ask first; guests just go.
  const requestLeave = () => (role === 'host' ? setConfirmEnd(true) : navigate('/explore'));

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/party/${partyId}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1800);
    } catch {
      // Clipboard blocked - the link is in the address bar regardless.
    }
  };

  const startOwn = async () => {
    if (startingOwn) return;
    setStartingOwn(true);
    try {
      const { createParty } = await import('@/lib/party');
      const id = await createParty({ song: null, isPlaying: false, position: 0, hostName: displayName || 'Host' });
      navigate(`/party/${id}`);
    } catch {
      setStartingOwn(false);
    }
  };

  const iconBtn =
    'inline-flex h-9 items-center gap-1.5 rounded-[4px] border border-white/20 px-3 text-xs font-medium text-white transition-colors hover:border-juow-accent hover:text-juow-accent';

  return (
    <div className="relative flex min-h-screen flex-col text-white lg:h-screen lg:overflow-hidden">
      <Backdrop cover={song?.coverSrc} />
      <ReactionLayer events={events} />

      {/* ---------------------------------------------------------- top bar */}
      <header className="relative z-20 flex h-16 shrink-0 items-center justify-between gap-3 border-b border-white/10 bg-black/30 px-3 backdrop-blur-xl sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <button type="button" onClick={requestLeave} aria-label="Back to Explore" className="grid size-9 shrink-0 place-items-center rounded-full border border-white/20 text-white/80 transition-colors hover:border-juow-accent hover:text-juow-accent">
            <ChevronLeft className="size-5" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-[family-name:var(--font-anton)] text-lg leading-tight tracking-wide">{roomTitle}</h1>
            <p className="flex items-center gap-2 text-[0.65rem] uppercase tracking-[0.16em] text-white/50">
              <span className={cn('size-1.5 rounded-full', ended ? 'bg-white/30' : 'animate-pulse bg-juow-accent')} />
              {ended ? 'Ended' : 'Live'} · {listeners} listening
            </p>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {role === 'guest' && !ended && <SyncChip />}
          <button type="button" onClick={copyLink} className={iconBtn}>
            {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />}
            <span className="hidden sm:inline">{copied ? 'Link copied' : 'Invite link'}</span>
          </button>
          <button type="button" onClick={() => setShareOpen(true)} className={iconBtn} aria-label="Share room QR code" title="Share / QR code">
            <QrCode className="size-3.5" /> <span className="hidden sm:inline">QR</span>
          </button>
          <button type="button" onClick={requestLeave} className={iconBtn}>
            <LogOut className="size-3.5" /> <span className="hidden sm:inline">{role === 'host' ? 'End' : 'Leave'}</span>
          </button>
        </div>
      </header>

      {/* ------------------------------------------------- stage + sidebar */}
      <div className="relative z-10 grid flex-1 lg:min-h-0 lg:grid-cols-[minmax(0,1fr)_26rem] lg:grid-rows-1">
        <section className="relative flex items-center justify-center px-4 py-6 lg:min-h-0 lg:overflow-hidden">
          <NowPlaying song={song} isPlaying={isPlaying} role={role} onReact={sendReaction} />

          {ended && (
            <div className="absolute inset-0 z-20 grid place-items-center bg-black/65 p-4 backdrop-blur-sm">
              <div className="w-full max-w-sm rounded-[4px] border border-white/20 bg-[#0b0b0c] p-6 text-center shadow-2xl">
                <h2 className="font-[family-name:var(--font-anton)] text-3xl">This party has ended</h2>
                <p className="mt-2 text-sm text-white/60">The host closed the room. You can still read the chat.</p>
                <div className="mt-5 flex flex-col gap-2">
                  <button type="button" onClick={startOwn} disabled={startingOwn} className="inline-flex h-11 items-center justify-center gap-2 rounded-[4px] bg-juow-accent text-sm font-semibold text-black hover:bg-juow-accent/90 disabled:opacity-50">
                    {startingOwn && <Loader2 className="size-4 animate-spin" />} Start my own party
                  </button>
                  <button type="button" onClick={() => navigate('/explore')} className="h-11 rounded-[4px] border border-white/25 text-sm text-white/85 hover:border-juow-accent hover:text-juow-accent">
                    Back to Explore
                  </button>
                </div>
              </div>
            </div>
          )}
        </section>

        <aside className="flex h-[32rem] min-h-0 flex-col border-t border-white/10 bg-black/35 backdrop-blur-xl lg:h-auto lg:border-l lg:border-t-0">
          <div className="grid shrink-0 grid-cols-3 border-b border-white/10" role="tablist" aria-label="Room sections">
            {TABS.map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => switchTab(id)}
                className={cn(
                  'relative flex items-center justify-center gap-2 py-3.5 text-xs font-semibold uppercase tracking-[0.16em] transition-colors',
                  tab === id ? 'text-juow-accent' : 'text-white/55 hover:text-white',
                )}
              >
                <Icon className="size-4" /> {label}
                {id === 'chat' && unread > 0 && <span className="grid min-w-4 place-items-center rounded-full bg-juow-accent px-1 text-[0.6rem] font-bold text-black">{unread > 9 ? '9+' : unread}</span>}
                {tab === id && <span className="absolute inset-x-3 bottom-0 h-[2px] bg-juow-accent" />}
              </button>
            ))}
          </div>

          <div className="min-h-0 flex-1 overflow-y-auto">
            {tab === 'chat' && (
              <ChatPanel
                messages={messages}
                onSend={sendMessage}
                selfName={displayName}
                needsNickname={!displayName}
                nicknameInput={nicknameInput}
                setNicknameInput={setNicknameInput}
                onSaveNickname={saveNickname}
              />
            )}
            {tab === 'queue' && <QueuePanel role={role} queue={party?.queue} autoplay={party?.autoplay} />}
            {tab === 'room' && <ListenersPanel members={members} selfName={displayName} role={role} party={party} />}
          </div>
        </aside>
      </div>

      {needsGate && (
        <JoinGate
          hostName={party?.hostName}
          song={song}
          needsNickname={!displayName}
          value={nicknameInput}
          onChange={setNicknameInput}
          onStart={startListening}
          blocked={listening && playbackBlocked}
        />
      )}

      {confirmEnd && (
        <div className="fixed inset-0 z-[300] grid place-items-center bg-black/70 p-4 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && setConfirmEnd(false)}>
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-[4px] border border-white/20 bg-[#0b0b0c] p-6 text-center shadow-2xl">
            <h2 className="font-[family-name:var(--font-anton)] text-2xl">End this party?</h2>
            <p className="mt-2 text-sm text-white/60">You are the host, so leaving closes the room for everyone listening.</p>
            <div className="mt-5 grid grid-cols-2 gap-2">
              <button type="button" onClick={() => setConfirmEnd(false)} className="h-11 rounded-[4px] border border-white/25 text-sm text-white/85 hover:border-white/50">
                Keep going
              </button>
              <button type="button" onClick={() => navigate('/explore')} className="h-11 rounded-[4px] bg-red-500 text-sm font-semibold text-white hover:bg-red-500/90">
                End party
              </button>
            </div>
          </div>
        </div>
      )}

      <ShareRoomModal open={shareOpen} onClose={() => setShareOpen(false)} />
    </div>
  );
}
