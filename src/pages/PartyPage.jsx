import { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { Check, Copy, LogOut, QrCode } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePartySync } from '@/hooks/usePartySync';
import usePartyConductor from '@/hooks/usePartyConductor';
import usePartyExtras from '@/hooks/usePartyExtras';
import SyncDiagnostics from '@/components/SyncDiagnostics';
import Backdrop from '@/components/party/Backdrop';
import ReactionLayer from '@/components/party/ReactionLayer';
import NowPlaying from '@/components/party/NowPlaying';
import QueuePanel from '@/components/party/QueuePanel';
import ChatPanel from '@/components/party/ChatPanel';
import ShareRoomModal from '@/components/party/ShareRoomModal';
import { isHostOfParty } from '@/lib/party';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { cn } from '@/lib/utils';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const NICKNAME_KEY = 'juowmusic-party-nickname';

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
  const [tab, setTab] = useState('queue'); // mobile only: 'queue' | 'chat'
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);

  const { party, messages, sendMessage } = usePartySync(partyId, role, displayName);
  const { members, events, sendReaction } = usePartyExtras(partyId, displayName, role);
  usePartyConductor(role === 'host');

  const localSong = usePlayerStore((s) => s.currentSong);
  const localIsPlaying = usePlayerStore((s) => s.isPlaying);
  const song = party?.song ?? (role === 'host' ? localSong : null);
  const isPlaying = role === 'host' ? localIsPlaying : !!party?.isPlaying;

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

  // Leave goes back to wherever the person came from (an invite opened directly
  // has no history, so fall back to home).
  const leaveParty = () => {
    if (window.history.length > 1) navigate(-1);
    else navigate('/');
  };

  const copyLink = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/party/${partyId}`);
      setCopied(true);
      setTimeout(() => setCopied(false), 1600);
    } catch {
      // Clipboard blocked - the link is in the address bar regardless.
    }
  };

  const ended = party?.ended && role === 'guest';
  const listeners = Math.max(1, members.length);
  const btn = 'inline-flex h-9 items-center gap-1.5 border border-white/20 px-3 text-xs font-medium text-white transition-colors hover:border-juow-accent hover:text-juow-accent';

  return (
    <div className="relative min-h-screen text-white">
      <Backdrop cover={song?.coverSrc} />
      <ReactionLayer events={events} />

      <div className="relative z-10 mx-auto max-w-6xl px-4 pb-24 pt-5 sm:px-8">
        {/* Top bar */}
        <header className="flex flex-wrap items-center justify-between gap-3 border-b border-white/15 pb-4">
          <div className="flex items-center gap-4">
            <Link to="/" className="font-[family-name:var(--font-anton)] text-xl tracking-wide hover:text-juow-accent" aria-label="Juowle home">
              JUOWLE
            </Link>
            <span className="h-5 w-px bg-white/25" aria-hidden />
            <div>
              <h1 className="text-[0.7rem] font-semibold uppercase tracking-[0.24em] text-white/80">Listening party</h1>
              <p className="mt-0.5 flex items-center gap-2 text-[0.65rem] uppercase tracking-[0.18em] text-white/45">
                <span className={cn('size-1.5 rounded-full', ended ? 'bg-white/30' : 'animate-pulse bg-juow-accent')} />
                {ended ? 'Ended' : 'Live'} · {role === 'host' ? 'Host' : 'Guest'}
              </p>
            </div>
          </div>
          <div className="flex items-center gap-2">
            <button type="button" onClick={copyLink} className={btn}>
              {copied ? <Check className="size-3.5" /> : <Copy className="size-3.5" />} {copied ? 'Link copied' : 'Invite link'}
            </button>
            <button type="button" onClick={() => setShareOpen(true)} className={btn} aria-label="Share room QR code" title="Share / QR code">
              <QrCode className="size-3.5" /> QR
            </button>
            <button type="button" onClick={leaveParty} className={btn}>
              <LogOut className="size-3.5" /> Leave
            </button>
          </div>
        </header>

        {ended && (
          <p className="mt-4 border border-white/20 bg-black/50 px-4 py-3 text-sm text-white/75">
            The host has ended this party. You can keep chatting, or{' '}
            <button type="button" onClick={leaveParty} className="underline underline-offset-4 hover:text-juow-accent">
              leave
            </button>
            .
          </p>
        )}

        {/* Mobile: switch between queue and chat */}
        <div className="mt-5 grid grid-cols-2 gap-px bg-white/15 lg:hidden" role="tablist" aria-label="Room sections">
          {[
            ['queue', 'Up next'],
            ['chat', 'Chat'],
          ].map(([id, label]) => (
            <button key={id} type="button" role="tab" aria-selected={tab === id} onClick={() => setTab(id)} className={cn('py-2.5 text-xs font-semibold uppercase tracking-[0.18em]', tab === id ? 'bg-white text-black' : 'bg-black/60 text-white/70')}>
              {label}
            </button>
          ))}
        </div>

        <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1.3fr)_minmax(0,1fr)]">
          <div className="space-y-5">
            <NowPlaying song={song} isPlaying={isPlaying} role={role} partyId={partyId} listeners={listeners} />
            <div className={cn(tab === 'queue' ? 'block' : 'hidden', 'lg:block')}>
              <QueuePanel role={role} queue={party?.queue} autoplay={party?.autoplay} />
            </div>
          </div>

          <div className={cn(tab === 'chat' ? 'block' : 'hidden', 'lg:block')}>
            <ChatPanel
              messages={messages}
              onSend={sendMessage}
              onReact={sendReaction}
              members={members}
              selfName={displayName}
              needsNickname={!user && !nickname}
              nicknameInput={nicknameInput}
              setNicknameInput={setNicknameInput}
              onSaveNickname={saveNickname}
            />
          </div>
        </div>

        <SyncDiagnostics role={role} party={party} />
      </div>
      <ShareRoomModal open={shareOpen} onClose={() => setShareOpen(false)} />
    </div>
  );
}
