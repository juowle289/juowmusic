import { useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { CheckCircle2, Loader2 } from 'lucide-react';
import emailjs from '@emailjs/browser';
import SweepButton from '@/components/SweepButton';
import { EMAILJS_CONTACT_TEMPLATE_ID, EMAILJS_PUBLIC_KEY, EMAILJS_SERVICE_ID } from '@/config/emailjs';
import { useAuth } from '@/context/AuthContext';
import { cn } from '@/lib/utils';

const TOPICS = ['Feedback', 'Bug report', 'Feature request', 'Business inquiry', 'Other'];
const MESSAGE_MAX = 1000;
const MESSAGE_MIN = 10;

const FIELD =
  'w-full rounded-[4px] border border-page-fg/20 bg-page-fg/[0.04] px-4 text-base text-juow-soft outline-none transition-colors placeholder:text-juow-soft/35 focus:border-juow-accent focus:bg-page-fg/[0.07]';

function Field({ id, label, required, hint, children }) {
  return (
    <div>
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-juow-soft">
          {label}
          {required && <span className="ml-0.5 text-juow-accent">*</span>}
        </label>
        {hint}
      </div>
      {children}
    </div>
  );
}

/**
 * Contact form of the home page. Sent with EmailJS to EMAILJS_CONTACT_TEMPLATE_ID - which
 * address receives it is set in that template inside the EmailJS dashboard, not here. The
 * variable names (user_name, user_email, subject, message) must match the template.
 *
 * Name and email are pre-filled for signed-in users. After sending, the form is replaced by a
 * confirmation (with a way to write another message).
 */
export default function ContactForm() {
  const { user } = useAuth();
  // null = untouched, so the signed-in user's details show until they type something else.
  const [nameDraft, setNameDraft] = useState(null);
  const [emailDraft, setEmailDraft] = useState(null);
  const [topic, setTopic] = useState(TOPICS[0]);
  const [message, setMessage] = useState('');
  const [trap, setTrap] = useState(''); // honeypot: invisible to people, bots fill it
  const [status, setStatus] = useState('idle'); // 'idle' | 'sending' | 'sent'
  const [error, setError] = useState('');

  const name = nameDraft ?? user?.displayName ?? '';
  const email = emailDraft ?? user?.email ?? '';
  const sending = status === 'sending';

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (sending) return;
    setError('');

    const payload = {
      user_name: name.trim(),
      user_email: email.trim(),
      subject: topic,
      message: message.trim(),
    };
    if (payload.message.length < MESSAGE_MIN) {
      setError(`Please write a little more (at least ${MESSAGE_MIN} characters).`);
      return;
    }
    if (trap) {
      setStatus('sent'); // a bot: look like it worked, send nothing
      return;
    }

    setStatus('sending');
    try {
      await emailjs.send(EMAILJS_SERVICE_ID, EMAILJS_CONTACT_TEMPLATE_ID, payload, { publicKey: EMAILJS_PUBLIC_KEY });
      setStatus('sent');
    } catch (err) {
      console.error('[juowmusic] Contact form failed to send:', err);
      setError('Something went wrong sending this. Please try again in a moment.');
      setStatus('idle');
    }
  };

  const writeAnother = () => {
    setMessage('');
    setTopic(TOPICS[0]);
    setError('');
    setStatus('idle');
  };

  return (
    <div className="rounded-[4px] border border-page-fg/15 bg-page-fg/[0.03] p-6 sm:p-10">
      <AnimatePresence mode="wait" initial={false}>
        {status === 'sent' ? (
          <motion.div
            key="sent"
            role="status"
            initial={{ opacity: 0, y: 12 }}
            animate={{ opacity: 1, y: 0 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.4 }}
            className="flex flex-col items-center py-10 text-center"
          >
            <CheckCircle2 className="size-14 text-juow-accent" strokeWidth={1.5} />
            <h3 className="mt-6 font-[family-name:var(--font-anton)] text-3xl uppercase tracking-wide text-juow-soft md:text-4xl">Message sent</h3>
            <p className="mt-3 max-w-md text-base leading-relaxed text-page-fg/65">
              Thanks, I got it.{email.trim() && <> If it needs an answer, I will write back to <span className="text-juow-soft">{email.trim()}</span>.</>}
            </p>
            <button
              type="button"
              onClick={writeAnother}
              className="mt-8 border border-page-fg/30 px-6 py-3 text-xs font-semibold uppercase tracking-[0.18em] text-juow-soft transition-colors hover:border-juow-accent hover:text-juow-accent"
            >
              Send another message
            </button>
          </motion.div>
        ) : (
          <motion.form
            key="form"
            onSubmit={handleSubmit}
            initial={{ opacity: 0 }}
            animate={{ opacity: 1 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.25 }}
            className="space-y-6"
          >
            <div className="grid gap-6 sm:grid-cols-2">
              <Field id="contact-name" label="Name" required>
                <input
                  id="contact-name"
                  name="name"
                  autoComplete="name"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setNameDraft(e.target.value)}
                  placeholder="Your name"
                  className={cn(FIELD, 'h-12')}
                />
              </Field>
              <Field id="contact-email" label="Email" required>
                <input
                  id="contact-email"
                  name="email"
                  type="email"
                  autoComplete="email"
                  required
                  maxLength={120}
                  value={email}
                  onChange={(e) => setEmailDraft(e.target.value)}
                  placeholder="you@example.com"
                  className={cn(FIELD, 'h-12')}
                />
              </Field>
            </div>

            <div>
              <p id="contact-topic" className="mb-2 text-sm font-medium text-juow-soft">
                What is it about?
              </p>
              <div role="radiogroup" aria-labelledby="contact-topic" className="flex flex-wrap gap-2">
                {TOPICS.map((t) => (
                  <button
                    key={t}
                    type="button"
                    role="radio"
                    aria-checked={topic === t}
                    onClick={() => setTopic(t)}
                    className={cn(
                      'rounded-full border px-4 py-2 text-sm transition-colors',
                      topic === t
                        ? 'border-juow-accent bg-juow-accent text-black'
                        : 'border-page-fg/20 text-juow-soft/75 hover:border-juow-accent hover:text-juow-accent',
                    )}
                  >
                    {t}
                  </button>
                ))}
              </div>
            </div>

            <Field
              id="contact-message"
              label="Message"
              required
              hint={
                <span className="text-xs tabular-nums text-page-fg/40">
                  {message.length}/{MESSAGE_MAX}
                </span>
              }
            >
              <textarea
                id="contact-message"
                name="message"
                required
                rows={7}
                maxLength={MESSAGE_MAX}
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Tell me what is on your mind…"
                className={cn(FIELD, 'min-h-44 resize-y py-3 leading-relaxed')}
              />
            </Field>

            {/* Honeypot */}
            <input
              type="text"
              name="company"
              tabIndex={-1}
              autoComplete="off"
              aria-hidden="true"
              value={trap}
              onChange={(e) => setTrap(e.target.value)}
              className="absolute -left-[9999px] size-px opacity-0"
            />

            <div className="flex flex-col-reverse items-stretch gap-4 pt-2 sm:flex-row sm:items-center sm:justify-between">
              <p aria-live="polite" className={cn('text-sm', error ? 'text-red-400' : 'text-page-fg/45')}>
                {error || '* Required'}
              </p>
              <SweepButton
                as="button"
                type="submit"
                disabled={sending}
                className="inline-flex h-12 items-center justify-center gap-2 border-2 border-juow-accent px-10 text-xs font-bold uppercase tracking-[0.2em] text-juow-soft transition-shadow duration-300 hover:shadow-[0_0_18px_4px_rgba(254,236,147,0.4)] disabled:opacity-50"
              >
                {sending && <Loader2 className="size-4 animate-spin" />}
                {sending ? 'Sending…' : 'Send message'}
              </SweepButton>
            </div>
          </motion.form>
        )}
      </AnimatePresence>
    </div>
  );
}
