import { useEffect, useRef, useState } from 'react';
import { Crown, Send, Smile } from 'lucide-react';
import { REACTIONS, CHAT_EMOJIS } from '@/lib/partyEmojis';
import { SectionLabel } from '@/components/party/NowPlaying';
import { cn } from '@/lib/utils';

const initials = (name) => (name || '?').trim().slice(0, 2).toUpperCase();

function Members({ members }) {
  if (members.length === 0) return null;
  const shown = members.slice(0, 7);
  return (
    <div className="mb-3 flex items-center gap-1.5" aria-label={`${members.length} in the room`}>
      {shown.map((m) => (
        <span key={m.id} title={m.name} className={cn('relative grid size-7 place-items-center border text-[0.65rem] font-bold', m.role === 'host' ? 'border-juow-accent bg-juow-accent text-black' : 'border-white/25 bg-white/10 text-white/80')}>
          {initials(m.name)}
          {m.role === 'host' && <Crown className="absolute -right-1 -top-1.5 size-3 fill-juow-accent text-black" />}
        </span>
      ))}
      {members.length > shown.length && <span className="ml-1 font-mono text-xs text-white/45">+{members.length - shown.length}</span>}
    </div>
  );
}

/** Room chat + one-tap emoji reactions (which also float across everyone's screen). */
export default function ChatPanel({ messages, onSend, onReact, members, selfName, needsNickname, nicknameInput, setNicknameInput, onSaveNickname }) {
  const [text, setText] = useState('');
  const [picker, setPicker] = useState(false);
  const endRef = useRef(null);
  const inputRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [messages.length]);

  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText('');
    setPicker(false);
  };

  return (
    <section className="flex h-[min(34rem,70vh)] flex-col border border-white/15 bg-black/45 p-5 backdrop-blur-md sm:p-6 lg:h-full lg:min-h-[32rem]">
      <SectionLabel index="03" right={<span className="font-mono text-xs tabular-nums text-white/45">{members.length || 1} here</span>}>
        Room
      </SectionLabel>
      <Members members={members} />

      <div className="-mx-1 flex-1 space-y-2.5 overflow-y-auto px-1 pr-2 text-sm" role="log" aria-live="polite" aria-label="Chat messages">
        {messages.length === 0 && <p className="py-6 text-center text-sm text-white/35">Quiet in here. Say hi, or drop a reaction.</p>}
        {messages.map((m) => {
          const mine = m.name === selfName;
          return (
            <p key={m.id} className="break-words leading-snug">
              <span className={cn('mr-1.5 font-semibold', mine ? 'text-juow-accent' : 'text-white')}>{m.name}</span>
              <span className="text-white/75">{m.text}</span>
            </p>
          );
        })}
        <div ref={endRef} />
      </div>

      <div className="mt-3 grid grid-cols-6 gap-px bg-white/15" role="group" aria-label="Reactions">
        {REACTIONS.map((emoji) => (
          <button key={emoji} type="button" onClick={() => onReact(emoji)} aria-label={`React ${emoji}`} className="bg-black/60 py-2 text-xl transition-transform hover:bg-white/10 active:scale-90">
            {emoji}
          </button>
        ))}
      </div>

      {needsNickname ? (
        <div className="mt-3 flex items-center gap-2">
          <input
            value={nicknameInput}
            onChange={(e) => setNicknameInput(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && onSaveNickname()}
            placeholder="Pick a nickname to chat"
            maxLength={24}
            className="h-10 min-w-0 flex-1 border border-white/20 bg-black/40 px-3 text-sm text-white placeholder:text-white/35 focus:border-juow-accent focus:outline-none"
          />
          <button type="button" onClick={onSaveNickname} className="h-10 bg-juow-accent px-4 text-sm font-semibold text-black hover:bg-juow-accent/90">
            Set
          </button>
        </div>
      ) : (
        <form onSubmit={submit} className="relative mt-3 flex items-center gap-2">
          {picker && (
            <div className="absolute bottom-[calc(100%+6px)] left-0 z-20 grid w-64 grid-cols-8 gap-px border border-white/20 bg-white/15 shadow-2xl">
              {CHAT_EMOJIS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    setText((t) => t + emoji);
                    inputRef.current?.focus();
                  }}
                  className="bg-[#0c0c0d] py-1.5 text-lg hover:bg-white/10"
                >
                  {emoji}
                </button>
              ))}
            </div>
          )}
          <button type="button" onClick={() => setPicker((p) => !p)} aria-label="Emoji" aria-expanded={picker} className="grid size-10 shrink-0 place-items-center border border-white/20 text-white/70 hover:border-juow-accent hover:text-juow-accent">
            <Smile className="size-4" />
          </button>
          <input
            ref={inputRef}
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Say something…"
            maxLength={500}
            className="h-10 min-w-0 flex-1 border border-white/20 bg-black/40 px-3 text-sm text-white placeholder:text-white/35 focus:border-juow-accent focus:outline-none"
          />
          <button type="submit" disabled={!text.trim()} aria-label="Send" className="grid size-10 shrink-0 place-items-center bg-juow-accent text-black hover:bg-juow-accent/90 disabled:opacity-35">
            <Send className="size-4" />
          </button>
        </form>
      )}
    </section>
  );
}
