import { useEffect, useMemo, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Send, Smile } from 'lucide-react';
import { CHAT_EMOJIS, REACTIONS } from '@/lib/partyEmojis';
import { cn } from '@/lib/utils';

// A message still waiting for the server has no createdAt yet: it is the newest.
const timeOf = (item) => item.at ?? item.createdAt?.toMillis?.() ?? Number.MAX_SAFE_INTEGER;

/** Room chat. Fills its parent (the sidebar): messages scroll, the composer stays put.
 * `notices` are the join / leave system lines, shown in between by time. */
export default function ChatPanel({ messages, notices = [], onSend, onReact, selfName, needsNickname, nicknameInput, setNicknameInput, onSaveNickname }) {
  const [text, setText] = useState('');
  const [picker, setPicker] = useState(false);
  const [cooling, setCooling] = useState(false);
  const logRef = useRef(null);
  const inputRef = useRef(null);
  const items = useMemo(() => [...messages, ...notices].sort((a, b) => timeOf(a) - timeOf(b)), [messages, notices]);

  // Scroll the log itself (scrollIntoView would also scroll the sheet / page around it).
  useEffect(() => {
    logRef.current?.scrollTo({ top: logRef.current.scrollHeight, behavior: 'smooth' });
  }, [items.length]);

  // Stay at the latest message when the panel changes height (bottom sheet, phone keyboard).
  useEffect(() => {
    const log = logRef.current;
    if (!log || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => {
      log.scrollTop = log.scrollHeight;
    });
    observer.observe(log);
    return () => observer.disconnect();
  }, []);

  const react = (emoji) => {
    if (onReact(emoji) === false) {
      setCooling(true); // the flood guard said "too fast": dim the row for a moment
      setTimeout(() => setCooling(false), 1200);
    }
  };

  const submit = (e) => {
    e.preventDefault();
    if (!text.trim()) return;
    onSend(text);
    setText('');
    setPicker(false);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      <div ref={logRef} className="min-h-0 flex-1 space-y-3 overflow-y-auto overscroll-contain px-4 py-4 text-sm" role="log" aria-live="polite" aria-label="Chat messages">
        {items.length === 0 && <p className="py-10 text-center text-sm text-white/35">Quiet in here. Say hi, or send a reaction.</p>}
        {items.map((m) => {
          if (m.system) {
            return (
              <p key={`system-${m.id}`} className="break-words text-center text-[0.68rem] text-white/40">
                {m.text}
              </p>
            );
          }
          const mine = m.name === selfName;
          return (
            <div key={m.id} className={cn('flex flex-col', mine ? 'items-end' : 'items-start')}>
              <span className={cn('mb-0.5 text-[0.68rem] font-semibold', mine ? 'text-juow-accent' : 'text-white/55')}>{mine ? 'You' : m.name}</span>
              <p className={cn('max-w-[88%] break-words rounded-[4px] px-3 py-2 leading-snug', mine ? 'bg-juow-accent text-black' : 'bg-white/10 text-white/90')}>{m.text}</p>
            </div>
          );
        })}
      </div>

      <div className="border-t border-white/10 p-3">
        {/* One-tap reactions: they float up on everyone's screen. The button itself never moves
            (its hit area would flicker); only the emoji inside it springs. */}
        <div className={cn('mb-2 flex items-center justify-between rounded-full border border-white/10 bg-black/25 px-1.5 py-1 transition-opacity', cooling && 'opacity-50')} role="group" aria-label="Reactions">
          {REACTIONS.map((emoji) => (
            <motion.button
              key={emoji}
              type="button"
              onClick={() => react(emoji)}
              aria-label={`React ${emoji}`}
              initial="rest"
              whileHover="hover"
              whileTap="tap"
              className="grid size-9 place-items-center rounded-full hover:bg-white/10"
            >
              <motion.span variants={{ rest: { scale: 1 }, hover: { scale: 1.3 }, tap: { scale: 0.8 } }} transition={{ type: 'spring', stiffness: 520, damping: 16 }} className="text-xl leading-none">
                {emoji}
              </motion.span>
            </motion.button>
          ))}
        </div>

        {needsNickname ? (
          <div className="flex items-center gap-2">
            <input
              value={nicknameInput}
              onChange={(e) => setNicknameInput(e.target.value)}
              onKeyDown={(e) => e.key === 'Enter' && onSaveNickname()}
              placeholder="Pick a nickname to chat"
              maxLength={24}
              className="h-10 min-w-0 flex-1 rounded-[4px] border border-white/20 bg-black/40 px-3 text-sm text-white placeholder:text-white/35 focus:border-juow-accent focus:outline-none"
            />
            <button type="button" onClick={onSaveNickname} className="h-10 rounded-[4px] bg-juow-accent px-4 text-sm font-semibold text-black hover:bg-juow-accent/90">
              Set
            </button>
          </div>
        ) : (
          <form onSubmit={submit} className="relative flex items-center gap-2">
            {picker && (
              <div className="absolute bottom-[calc(100%+8px)] left-0 z-20 grid w-64 grid-cols-8 gap-px rounded-[4px] border border-white/20 bg-white/15 shadow-2xl">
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
            <button type="button" onClick={() => setPicker((p) => !p)} aria-label="Emoji" aria-expanded={picker} className="grid size-10 shrink-0 place-items-center rounded-[4px] border border-white/20 text-white/70 hover:border-juow-accent hover:text-juow-accent">
              <Smile className="size-4" />
            </button>
            <input
              ref={inputRef}
              value={text}
              onChange={(e) => setText(e.target.value)}
              placeholder="Say something…"
              maxLength={500}
              className="h-10 min-w-0 flex-1 rounded-[4px] border border-white/20 bg-black/40 px-3 text-sm text-white placeholder:text-white/35 focus:border-juow-accent focus:outline-none"
            />
            <button type="submit" disabled={!text.trim()} aria-label="Send" className="grid size-10 shrink-0 place-items-center rounded-[4px] bg-juow-accent text-black hover:bg-juow-accent/90 disabled:opacity-35">
              <Send className="size-4" />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
