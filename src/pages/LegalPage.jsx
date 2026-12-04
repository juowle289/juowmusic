import { Link } from 'react-router-dom';
import SiteFooter from '@/components/SiteFooter';
import useDocumentTitle from '@/hooks/useDocumentTitle';

const UPDATED = 'November 30, 2026';

/** Plain-language starter text - have it reviewed (and adjusted to your real
 * practices and local law) before relying on it. */
const DOCS = {
  terms: {
    title: 'Terms & Conditions',
    sections: [
      ['Using JuowMusic', 'JuowMusic ("Juowle") is a personal music site for reading lyrics with context, exploring artists and listening together. By using the site you agree to these terms. If you do not agree, please do not use it.'],
      ['Accounts', 'You can browse without an account. To comment, like songs, follow artists or join listening rooms you need an account. Keep your password private and give accurate information. You are responsible for what happens under your account, and you can delete it at any time from Settings.'],
      ['Your content', 'Comments and messages you post stay yours, but you let us display them on the site. Do not post anything unlawful, hateful, harassing or that infringes someone else\'s rights. We may remove content or suspend accounts that break these rules.'],
      ['Music and lyrics', 'Song titles, artwork, audio and lyrics belong to their respective artists, labels and rights holders and are shown for commentary, education and fan appreciation. If you are a rights holder and want something changed or removed, contact us and we will act promptly.'],
      ['Availability', 'The site is provided "as is". We may change, pause or remove features at any time and cannot guarantee it will always be available or error-free.'],
      ['Changes', 'We may update these terms. The date above shows the latest version; continuing to use the site means you accept the update.'],
    ],
  },
  privacy: {
    title: 'Privacy Policy',
    sections: [
      ['What we collect', 'When you create an account: your email, display name and (if you sign in with Google) profile photo. While you use the site: songs you play, like and follow, comments you write, and listening-room activity. We also keep your last sign-in time.'],
      ['How we use it', 'To run your account, show your library, listening statistics and notifications, keep comments and rooms working, send a welcome email, and moderate abuse. We do not sell your personal data.'],
      ['Where it is stored', 'Account sign-in and data are handled by Google Firebase (Authentication and Firestore). Images and audio are served from Vercel Blob. Welcome emails are sent through EmailJS. These providers process data on our behalf under their own policies.'],
      ['Local storage', 'Your browser stores small items such as your theme, last played song and cached library so the site feels fast. See the Cookie Policy.'],
      ['Your choices', 'You can edit your name, email and password in Settings, and delete your account (and its stored profile, follows and likes) from Settings at any time. For anything else, contact us and we will help.'],
      ['Children', 'The site is not directed at children under 13, and we do not knowingly collect their data.'],
    ],
  },
  cookies: {
    title: 'Cookie Policy',
    sections: [
      ['What we use', 'JuowMusic does not use advertising or tracking cookies. It uses your browser\'s local storage and session storage for essential things: staying signed in (Firebase), your light/dark preference, your last played song, cached follows/likes and to avoid counting the same song view twice in one visit.'],
      ['Third-party content', 'Some pages embed YouTube videos and load fonts and icons from CDNs. Those providers may set their own cookies under their own policies.'],
      ['Managing it', 'You can clear site data in your browser at any time; you will simply be signed out and preferences will reset.'],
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
