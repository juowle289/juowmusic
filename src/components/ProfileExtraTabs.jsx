import { Link } from 'react-router-dom';
import { Disc3, Mic2, Radio, Users } from 'lucide-react';
import { SHORTCUTS } from '@/lib/shortcuts';
import { ShortcutRow } from '@/components/KeyboardShortcuts';

const FEATURES = [
  { icon: Disc3, title: 'Lyrics with context', text: 'Read a song line by line, in time with the music, with the story and Q&A behind it.' },
  { icon: Mic2, title: 'Artist profiles', text: 'Bios, platform numbers, top tracks and popular songs in one place.' },
  { icon: Radio, title: 'Listening parties', text: 'Open a room, share the link and hear the same moment together - with chat and reactions.' },
  { icon: Users, title: 'Your library', text: 'Like songs, follow artists and keep a collection that follows you across devices.' },
];

/** Profile > About: what Juowle is. */
export function AboutTab() {
  return (
    <div className="max-w-2xl">
      <h2 className="font-[family-name:var(--font-anton)] text-3xl">About Juowle</h2>
      <p className="mt-3 leading-relaxed text-juow-soft/75">
        Juowle (JuowMusic) is a music site built around understanding songs, not just playing them: synchronised lyrics, artist context, and listening together in real time.
      </p>
      <ul className="mt-8 grid gap-4 sm:grid-cols-2">
        {FEATURES.map(({ icon: Icon, title, text }) => (
          <li key={title} className="border border-page-fg/10 p-4">
            <Icon className="size-5 text-juow-accent" />
            <h3 className="mt-3 font-semibold">{title}</h3>
            <p className="mt-1 text-sm text-juow-soft/65">{text}</p>
          </li>
        ))}
      </ul>
      <p className="mt-8 text-sm text-juow-soft/55">
        Read the{' '}
        <Link to="/terms" className="underline underline-offset-4 hover:text-juow-accent">Terms</Link>,{' '}
        <Link to="/privacy" className="underline underline-offset-4 hover:text-juow-accent">Privacy Policy</Link> and{' '}
        <Link to="/cookies" className="underline underline-offset-4 hover:text-juow-accent">Cookie Policy</Link>.
      </p>
    </div>
  );
}

/** Profile > Shortcuts: the same list as the "?" dialog. */
export function ShortcutsTab() {
  return (
    <div className="max-w-md text-juow-soft">
      <h2 className="font-[family-name:var(--font-anton)] text-3xl">Keyboard shortcuts</h2>
      <p className="mt-2 text-sm text-juow-soft/60">Press <kbd className="rounded-[3px] border border-page-fg/25 px-1.5 font-mono text-xs">?</kbd> anywhere to see this list.</p>
      <ul className="mt-6 divide-y divide-page-fg/10 [&_kbd]:border-page-fg/25 [&_kbd]:bg-page-fg/[0.06] [&_kbd]:text-juow-soft">
        {SHORTCUTS.map((s) => (
          <ShortcutRow key={s.label} item={s} />
        ))}
      </ul>
    </div>
  );
}
