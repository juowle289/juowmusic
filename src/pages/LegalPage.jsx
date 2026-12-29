import { Link } from 'react-router-dom';
import SiteFooter from '@/components/SiteFooter';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const UPDATED = 'December 29, 2026';

/** Plain-language starter text - have it reviewed (and adjusted to your real
 * practices and local law) before relying on it. */
const DOCS = {
  terms: {
    title: 'Terms & Conditions',
    sections: [
      ['Using JuowMusic', 'JuowMusic ("Juowle") is a personal music site for reading lyrics with context, exploring artists and listening together. By using the site you agree to these terms. If you do not agree, please do not use it.'],
      ['Accounts', 'You can browse without an account. To comment, like songs, follow artists, import songs or keep a listening history you need an account. Keep your password private and give accurate information. You are responsible for what happens under your account, and you can delete it at any time from Settings.'],
      ['Listening rooms', 'Anyone with the link can join a listening room, with or without an account. The host controls playback and the queue, and everyone in the room can see the names, chat messages and reactions posted there. Be respectful: hosts and admins may close a room or remove messages that break these rules.'],
      ['Your content', 'Comments, room messages and the song records you import stay yours, but you let us display them on the site. Do not post anything unlawful, hateful, harassing or that infringes someone else\'s rights. We may remove content or suspend accounts that break these rules.'],
      ['Imports and video', 'You may import only playlists and songs you are entitled to use. Imports save a small record (title, artist, cover link, source), never the audio itself. Videos are played through YouTube\'s official player and remain subject to the YouTube Terms of Service; do not try to download, record or hide the player.'],
      ['Music and lyrics', 'Song titles, artwork, audio and lyrics belong to their respective artists, labels and rights holders and are shown for commentary, education and fan appreciation. If you are a rights holder and want something changed or removed, contact us and we will act promptly.'],
      ['Recommendations', 'Suggestions such as "You may also like" are generated automatically from your listening history and the artists and genres you picked. They are only suggestions: they may be inaccurate and they are not a recommendation to buy, stream or do anything else.'],
      ['Availability', 'The site is provided "as is". We may change, pause or remove features at any time and cannot guarantee it will always be available or error-free.'],
      ['Changes', 'We may update these terms. The date above shows the latest version; continuing to use the site means you accept the update.'],
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    sections: [
      ['What we collect', 'When you create an account: your email, display name and (if you sign in with Google) profile photo, plus your last sign-in time. While you use the site: songs you like and follow, comments you write, songs you import, the artists and genres you pick when you first sign in, and your listening history (see below). If you join a listening room without signing in, a temporary anonymous ID is created so your name, messages and reactions can work there.'],
      ['Listening history', 'While you are signed in, each listen is saved as a small event tied to your account: which song, whether it was played, finished or skipped, how long you listened, whether it was an audio file or a YouTube video, where it was started from (your library, a listening room, a recommendation or search) and the time. We use it for your listening statistics and to recommend songs to you. The history itself is not shown to other people. A host skipping a song in a room is not recorded.'],
      ['Shared taste in listening rooms', 'If you are signed in and join a /party room, a summary of your taste (weights for up to 12 artists and 8 genres, never your raw listening history) is shared with that room so it can suggest music for everyone. Anyone with the room link may be able to read it; it is removed when you leave, though it can remain if the app is closed abruptly.'],
      ['How we use it', 'To run your account, show your library, listening statistics and notifications, personalise "You may also like" with an on-site recommendation method (no third-party AI service receives your data), keep comments and rooms working, send a welcome email, and moderate abuse. We do not sell your personal data.'],
      ['Where it is stored', 'Account sign-in and data are handled by Google Firebase (Authentication and Firestore). Images and audio are served from Vercel Blob. Welcome emails are sent through EmailJS. These providers process data on our behalf under their own policies.'],
      ['Other services', 'Videos are played with the official YouTube player, and searching or importing from YouTube uses the YouTube Data API, so YouTube / Google may receive your IP address and set their own cookies; Spotify imports use your Spotify sign-in only for the playlists you choose. Lyrics may be looked up from LRCLIB, and artist information from Genius and Wikipedia, using song or artist names - not your personal data.'],
      ['Local storage', 'Your browser stores small items such as your theme, last played song, cached library and whether you have already seen the first-visit questions, so the site feels fast. See the Cookie Policy.'],
      ['Your choices', 'You can edit your name, email and password in Settings, and delete your account there at any time. Deleting it automatically erases your listening history, your profile and everything stored under it (including your taste picks, follows, likes, imported songs, collections and activity log), your member entry and taste summary in listening rooms, and any admin access. Some things are kept: comments you posted, chat messages, listening rooms you hosted, reports and the admin audit log, which may still show your name. If you want any of these removed, contact us and we will help.'],
      ['Children', 'The site is not directed at children under 13, and we do not knowingly collect their data.'],
    ],
  },
  cookies: {
    title: 'Cookie Policy',
    sections: [
      ['What we use', 'JuowMusic does not use advertising or tracking cookies. It uses your browser\'s local storage, session storage and IndexedDB for essential things: staying signed in (Firebase), your theme preference, your last played song, cached follows/likes, remembering that you have answered the first-visit questions, and avoiding counting the same song view twice in one visit.'],
      ['Third-party content', 'Some pages embed YouTube videos (through the official player) and load fonts and icons from CDNs. Those providers may set their own cookies, for example once a video starts playing, under their own policies.'],
      ['Managing it', 'You can clear site data in your browser at any time; you will simply be signed out and preferences will reset. Blocking third-party cookies in your browser may stop embedded YouTube videos from playing.'],
    ],
  },
};

export default function LegalPage({ kind }) {
  const doc = DOCS[kind] ?? DOCS.terms;
  useDocumentTitle(`${doc.title} | Juowle`);

  return (
    <>
      <main className="mx-auto max-w-3xl px-5 pb-24 pt-28 text-juow-soft">
        <h1 className="font-[family-name:var(--font-anton)] text-4xl md:text-5xl">{doc.title}</h1>
        <p className="mt-2 text-sm text-page-fg/60">Last updated: {UPDATED}</p>
        <div className="mt-10 space-y-8">
          {doc.sections.map(([heading, body]) => (
            <section key={heading}>
              <h2 className="mb-2 text-xl font-semibold">{heading}</h2>
              <p className="leading-relaxed text-page-fg/80">{body}</p>
            </section>
          ))}
        </div>
        <p className="mt-12 text-sm text-page-fg/60">
          Questions? Reach out through the Contact section on the{' '}
          <Link to="/#contact" className="underline underline-offset-4 hover:text-juow-accent">
            home page
          </Link>
          . See also:{' '}
          {Object.entries(DOCS)
            .filter(([k]) => k !== kind)
            .map(([k, d], i, arr) => (
              <span key={k}>
                <Link to={`/${k}`} className="underline underline-offset-4 hover:text-juow-accent">
                  {d.title}
                </Link>
                {i < arr.length - 1 ? ', ' : '.'}
              </span>
            ))}
        </p>
      </main>
      <SiteFooter dark />
    </>
  );
}
