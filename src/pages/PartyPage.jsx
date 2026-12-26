import { useEffect, useMemo, useRef, useState } from 'react';
import PanelResizer, { readPanelWidth } from '@/components/party/PanelResizer';
import { useNavigate, useParams } from 'react-router-dom';
import { AlertTriangle, ArrowLeft, Check, ChevronLeft, Copy, ListMusic, Loader2, LogOut, MessageCircle, Mic, PanelRightClose, PanelRightOpen, QrCode, Users } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { usePartySync } from '@/hooks/usePartySync';
import usePartyConductor from '@/hooks/usePartyConductor';
import usePartyExtras from '@/hooks/usePartyExtras';
import Backdrop from '@/components/party/Backdrop';
import ReactionLayer from '@/components/party/ReactionLayer';
import PresenceToasts from '@/components/party/PresenceToasts';
import PanelSheet, { useIsSheetLayout } from '@/components/party/PanelSheet';
import NowPlaying from '@/components/party/NowPlaying';
import QueuePanel from '@/components/party/QueuePanel';
import ChatPanel from '@/components/party/ChatPanel';
import ListenersPanel from '@/components/party/ListenersPanel';
import LyricsView from '@/components/party/LyricsView';
import useLyrics from '@/hooks/useLyrics';
import JoinGate from '@/components/party/JoinGate';
import ShareRoomModal from '@/components/party/ShareRoomModal';
import { isHostOfParty } from '@/lib/party';
import { isYouTubeSong } from '@/lib/partySong';
import { summarize, usePartyMetrics } from '@/lib/partyMetrics';
import { usePlayerStore } from '@/stores/usePlayerStore';
import { cn } from '@/lib/utils';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const NICKNAME_KEY = 'juowmusic-party-nickname';
const PANEL_KEY = 'juowmusic-party-panel';
const TABS = [
  ['lyrics', 'Lyrics', Mic],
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
    <span className="hidden items-center gap-2 rounded-full border border-white/25 bg-white/10 px-3 py-1.5 text-[0.7rem] text-white/80 backdrop-blur-md md:inline-flex" title="How closely your audio follows the host">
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
  const [tab, setTab] = useState('lyrics');
  // Lyrics shown big in the main view (left: a compact player, right: the lyrics), like Spotify's lyrics screen.
  const [lyricsFocus, setLyricsFocus] = useState(false);
  // Esc leaves the full-screen lyrics layer.
  useEffect(() => {
    if (!lyricsFocus) return undefined;
    const onKey = (e) => e.key === 'Escape' && setLyricsFocus(false);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [lyricsFocus]);
  // Host only: the room document could not be written (see usePartySync) - guests would silently stop following.
  const [syncError, setSyncError] = useState(null);
  useEffect(() => {
    const onPush = (e) => setSyncError(e.detail);
    window.addEventListener('juow:party-push', onPush);
    return () => window.removeEventListener('juow:party-push', onPush);
  }, []);
  // The side panel (Chat / Up next / Room) can be folded away to give the stage the whole screen.
  const [panelOpen, setPanelOpen] = useState(() => {
    try {
      return localStorage.getItem(PANEL_KEY) !== 'closed';
    } catch {
      return true;
    }
  });
  const [panelWidth, setPanelWidth] = useState(readPanelWidth);
  const gridRef = useRef(null);
  const [seenCount, setSeenCount] = useState(0);
  // Phone only: the panel is a bottom sheet - 'peek' | 'half' | 'full'.
  const isMobile = useIsSheetLayout();
  const [sheet, setSheet] = useState('peek');
  const [copied, setCopied] = useState(false);
  const [shareOpen, setShareOpen] = useState(false);
  const [confirmEnd, setConfirmEnd] = useState(false);
  const [startingOwn, setStartingOwn] = useState(false);

  const { party, messages, sendMessage } = usePartySync(partyId, role, displayName);
  const { members, notices, reactionStore, sendReaction } = usePartyExtras(partyId, displayName, role);
  usePartyConductor(role === 'host', members);

  const localSong = usePlayerStore((s) => s.currentSong);
  const localIsPlaying = usePlayerStore((s) => s.isPlaying);
  // The host's own player is what is actually sounding; the room document trails it by a write.
  // (A guest only ever has the document.)
  const song = role === 'host' ? (localSong ?? party?.song ?? null) : (party?.song ?? null);
  const isPlaying = role === 'host' ? localIsPlaying : !!party?.isPlaying;

  const duration = usePlayerStore((s) => s.duration);
  const lyrics = useLyrics(song, duration);
  const ended = Boolean(party?.ended && role === 'guest');
  // While following a live host, this device must never pick the next song by itself.
  useEffect(() => {
    usePlayerStore.setState({ followingHost: role === 'guest' && !ended });
    return () => usePlayerStore.setState({ followingHost: false });
  }, [role, ended]);
  const listeners = Math.max(1, members.length);
  const roomTitle = role === 'host' ? 'Your room' : `${party?.hostName || 'Host'}'s room`;
  const panelVisible = isMobile ? sheet !== 'peek' : panelOpen;
  const unread = panelVisible && tab === 'chat' ? 0 : Math.max(0, messages.length - seenCount);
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
        const playlist = st.playlist.filter((t) => !isYouTubeSong(t));
        const stillPlaying = st.currentSong && !isYouTubeSong(st.currentSong);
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

  const togglePanel = () => {
    // Folding the panel away while on Chat: whatever arrives afterwards counts as unread.
    if (panelOpen && tab === 'chat') setSeenCount(messages.length);
    const next = !panelOpen;
    setPanelOpen(next);
    try {
      localStorage.setItem(PANEL_KEY, next ? 'open' : 'closed');
    } catch {
      // not remembered - fine
    }
  };

  const changeSheet = (next) => {
    if (next === 'peek' && sheet !== 'peek' && tab === 'chat') setSeenCount(messages.length);
    setSheet(next);
  };

  const switchTab = (next) => {
    if (tab === 'chat' && panelVisible) setSeenCount(messages.length);
    setTab(next);
    if (isMobile && sheet === 'peek') setSheet('half');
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

  // Bare icons (44 px tap area) on phone / tablet, outlined buttons on desktop.
  const iconBtn =
    'inline-flex size-11 items-center justify-center text-xs font-medium text-white transition-colors active:text-juow-accent max-lg:border-0! max-lg:bg-transparent! max-lg:shadow-none! lg:h-9 lg:w-auto lg:gap-1.5 lg:rounded-[4px] lg:border lg:border-white/25 lg:bg-white/10 lg:px-3 lg:backdrop-blur-md lg:hover:border-white/50 lg:hover:bg-white/20';

  return (
    <div className="relative flex h-[100dvh] flex-col overflow-hidden text-white lg:h-screen">
      <Backdrop cover={song?.coverSrc} />
      <ReactionLayer store={reactionStore} />
      <PresenceToasts notices={notices} />

      {/* ---------------------------------------------------------- top bar */}
      <header data-party-header className="relative z-20 flex h-12 shrink-0 items-center justify-between gap-2 px-1 max-lg:border-0! max-lg:bg-transparent! max-lg:shadow-none! sm:h-16 sm:gap-3 sm:px-5 lg:border-b lg:border-white/20 lg:bg-white/[0.08] lg:shadow-[0_8px_32px_rgba(0,0,0,0.18)] lg:backdrop-blur-2xl">
        <div className="flex min-w-0 items-center gap-1 sm:gap-3">
          <button type="button" onClick={requestLeave} aria-label="Back to Explore" className="grid size-11 shrink-0 place-items-center text-white/85 transition-colors hover:text-white active:text-juow-accent max-lg:border-0! max-lg:bg-transparent! max-lg:shadow-none! lg:size-9 lg:rounded-full lg:border lg:border-white/25 lg:bg-white/10 lg:hover:border-white/50 lg:hover:bg-white/20">
            <ChevronLeft className="size-6 lg:size-5" />
          </button>
          <div className="min-w-0">
            <h1 className="truncate font-[family-name:var(--font-anton)] text-base leading-tight tracking-wide sm:text-lg">{roomTitle}</h1>
            <p className="flex items-center gap-2 text-[0.65rem] uppercase tracking-[0.16em] text-white/50">
              <span className={cn('size-1.5 rounded-full', ended ? 'bg-white/30' : 'animate-pulse bg-emerald-400 shadow-[0_0_8px_2px_rgba(52,211,153,0.6)]')} />
              {ended ? 'Ended' : 'Live'} · {listeners} listening
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center sm:gap-2">
          {role === 'host' && syncError && (
            <span className="hidden max-w-[16rem] items-center gap-1.5 truncate rounded-full border border-amber-500/50 bg-amber-500/10 px-3 py-1.5 text-[0.7rem] text-amber-300 md:inline-flex" title={syncError}>
              <AlertTriangle className="size-3.5 shrink-0" /> Room not updating
            </span>
          )}
          {role === 'guest' && !ended && <SyncChip />}
          <button type="button" onClick={copyLink} className={iconBtn} aria-label="Copy invite link">
            {copied ? <Check className="size-[1.15rem] lg:size-3.5" /> : <Copy className="size-[1.15rem] lg:size-3.5" />}
            <span className="hidden lg:inline">{copied ? 'Link copied' : 'Invite link'}</span>
          </button>
          <button type="button" onClick={() => setShareOpen(true)} className={iconBtn} aria-label="Share room QR code" title="Share / QR code">
            <QrCode className="size-[1.15rem] lg:size-3.5" /> <span className="hidden lg:inline">QR</span>
          </button>
          <button type="button" onClick={requestLeave} className={iconBtn} aria-label={role === 'host' ? 'End party' : 'Leave party'}>
            <LogOut className="size-[1.15rem] lg:size-3.5" /> <span className="hidden lg:inline">{role === 'host' ? 'End' : 'Leave'}</span>
          </button>
        </div>
      </header>

      {/* ------------------------------------------------- stage + sidebar */}
      <div ref={gridRef} style={{ '--panel-w': `${panelWidth}px` }} className={cn('relative z-10 grid min-h-0 flex-1 grid-rows-1 lg:transition-[grid-template-columns] lg:duration-300', lyricsFocus && 'z-[150]', panelOpen ? 'lg:grid-cols-[minmax(0,1fr)_max(320px,min(var(--panel-w),50vw))]' : 'lg:grid-cols-[minmax(0,1fr)_0rem]')}>
        {/*
          The stage. "Lyrics view" turns THIS element into a full-screen layer (no header, no side
          panel) instead of rendering a second player somewhere else: the player card stays at the
          same place in the React tree, so a YouTube video keeps playing instead of reloading.
        */}
        <section
          className={cn(
            // Phone: stays put behind the bottom sheet (the bottom padding is the sheet's peek).
            'relative flex min-h-0 justify-center overflow-y-auto px-4 pb-[calc(5.5rem+env(safe-area-inset-bottom))] pt-3 lg:overflow-hidden lg:py-6',
            // A YouTube video sits at the top, leaving the sheet room to open below it.
            isYouTubeSong(song) ? '[align-items:flex-start] lg:[align-items:center]' : '[align-items:safe_center]',
            lyricsFocus && 'fixed inset-0 z-[150] flex-col justify-start gap-8 overflow-y-auto bg-[#0a0a0b] px-5 pb-8 pt-20 [align-items:stretch] lg:flex-row lg:justify-center lg:gap-24 lg:overflow-hidden lg:px-16 lg:py-16 lg:[align-items:center] xl:gap-32',
          )}
        >
          {lyricsFocus && <Backdrop cover={song?.coverSrc} />}
          <div className={cn('relative z-10 w-full', lyricsFocus && 'mx-auto max-w-sm shrink-0 lg:mx-0 lg:w-auto lg:max-w-none')}>
            <NowPlaying song={song} isPlaying={isPlaying} role={role} compact={lyricsFocus} guestNext={party?.queue?.[0] ?? null} />
          </div>
          {lyricsFocus && (
            <>
              <LyricsView slug={song?.slug} lyrics={lyrics} variant="stage" canSeek={role === 'host'} className="relative z-10 h-[26rem] w-full lg:h-full lg:max-w-3xl lg:flex-1" />
              <button
                type="button"
                onClick={() => setLyricsFocus(false)}
                className="absolute left-4 top-4 z-20 inline-flex h-10 items-center gap-2 rounded-full border border-white/25 bg-black/40 pl-3 pr-4 text-xs font-semibold uppercase tracking-wider text-white/90 backdrop-blur-md transition-colors hover:border-juow-accent hover:text-juow-accent lg:left-8 lg:top-8"
              >
                <ArrowLeft className="size-4" /> Back to room
              </button>
            </>
          )}

          {ended && (
            <div className="absolute inset-0 z-20 grid place-items-center bg-black/65 p-4 backdrop-blur-sm">
              <div className="w-full max-w-sm rounded-[4px] border border-white/25 bg-white/10 p-6 text-center shadow-2xl backdrop-blur-2xl">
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

        <PanelSheet
          mobile={isMobile}
          snap={sheet}
          onSnapChange={changeSheet}
          panelOpen={panelOpen}
          keepClear={isYouTubeSong(song) ? '[data-yt-stage]' : null}
          contentKey={song?.slug}
          bodyClassName={tab === 'lyrics' ? 'overflow-hidden' : 'overflow-y-auto overscroll-contain'}
          header={
          <div className="flex shrink-0 items-stretch lg:border-b lg:border-white/15">
          <div className="grid flex-1 grid-cols-4" role="tablist" aria-label="Room sections">
            {TABS.map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => switchTab(id)}
                className={cn(
                  'relative flex items-center justify-center gap-1.5 py-3 text-[0.62rem] font-semibold uppercase tracking-[0.1em] transition-colors lg:py-3.5',
                  tab === id ? 'text-white lg:bg-white/10' : 'text-white/55 hover:text-white lg:hover:bg-white/5',
                )}
              >
                <Icon className="size-3.5" /> {label}
                {id === 'chat' && unread > 0 && <span className="grid min-w-4 place-items-center rounded-full bg-juow-accent px-1 text-[0.6rem] font-bold text-black">{unread > 9 ? '9+' : unread}</span>}
                {tab === id && <span className="absolute inset-x-3 bottom-0 h-[2px] bg-white" />}
              </button>
            ))}
          </div>
          {!isMobile && (
            <button type="button" onClick={togglePanel} aria-label="Collapse panel" title="Collapse panel" className="grid w-11 shrink-0 place-items-center border-l border-white/10 text-white/60 transition-colors hover:bg-white/5 hover:text-white">
              <PanelRightClose className="size-4" />
            </button>
          )}
          </div>
          }
        >
            {tab === 'lyrics' && (
              <LyricsView slug={song?.slug} lyrics={lyrics} variant="panel" canSeek={role === 'host'} focus={lyricsFocus} onToggleFocus={() => setLyricsFocus((f) => !f)} />
            )}
            {tab === 'chat' && (
              <ChatPanel
                messages={messages}
                notices={notices}
                onSend={sendMessage}
                onReact={sendReaction}
                selfName={displayName}
                needsNickname={!displayName}
                nicknameInput={nicknameInput}
                setNicknameInput={setNicknameInput}
                onSaveNickname={saveNickname}
              />
            )}
            {tab === 'queue' && <QueuePanel role={role} queue={party?.queue} autoplay={party?.autoplay} />}
            {tab === 'room' && <ListenersPanel members={members} selfName={displayName} role={role} party={party} />}
        </PanelSheet>
        {!isMobile && panelOpen && !lyricsFocus && <PanelResizer gridRef={gridRef} width={panelWidth} onCommit={setPanelWidth} />}
      </div>

      {!panelOpen && (
        <button
          type="button"
          onClick={togglePanel}
          aria-label="Open chat and queue"
          title="Chat, queue and room"
          className="fixed bottom-4 right-4 z-30 hidden h-11 items-center gap-2 rounded-full border border-white/30 bg-white/15 px-4 text-xs font-semibold uppercase tracking-wider text-white shadow-xl backdrop-blur-xl transition-colors hover:border-white/60 hover:bg-white/25 lg:bottom-auto lg:right-0 lg:top-1/2 lg:inline-flex lg:h-24 lg:-translate-y-1/2 lg:flex-col lg:justify-center lg:gap-1.5 lg:rounded-l-[4px] lg:rounded-r-none lg:border-r-0 lg:px-2.5"
        >
          <PanelRightOpen className="size-4" />
          <span className="lg:[writing-mode:vertical-rl]">Chat</span>
          {unread > 0 && <span className="grid min-w-4 place-items-center rounded-full bg-juow-accent px-1 text-[0.6rem] font-bold text-black">{unread > 9 ? '9+' : unread}</span>}
        </button>
      )}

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
          <div role="dialog" aria-modal="true" className="w-full max-w-sm rounded-[4px] border border-white/25 bg-white/10 p-6 text-center shadow-2xl backdrop-blur-2xl">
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
