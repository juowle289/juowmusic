import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { CheckCircle2, MailWarning, Trash2 } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { Input } from '@/components/ui/input';
import { Button } from '@/components/ui/button';

/** Settings > Account: email verification status and "Delete my account". */
export default function AccountSafetyPanel() {
  const { user, sendVerification, deleteAccount } = useAuth();
  const navigate = useNavigate();
  const [verifyMsg, setVerifyMsg] = useState({ type: '', text: '' });
  const [confirming, setConfirming] = useState(false);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  if (!user) return null;
  const usesPassword = (user.providers ?? []).includes('password');

  async function resend() {
    setVerifyMsg({ type: '', text: '' });
    try {
      await sendVerification();
      setVerifyMsg({ type: 'ok', text: `Verification email sent to ${user.email}. Check your inbox (and spam).` });
    } catch (err) {
      setVerifyMsg({ type: 'error', text: err.message });
    }
  }

  async function remove(e) {
    e.preventDefault();
    setError('');
    setBusy(true);
    try {
      await deleteAccount(password);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err.message || 'Could not delete the account.');
      setBusy(false);
    }
  }

  return (
    <div className="mt-10 max-w-lg space-y-6">
      <div className="rounded-lg border border-page-fg/15 p-4">
        <p className="text-sm font-medium text-juow-soft">Email verification</p>
        {user.emailVerified ? (
          <p className="mt-1 flex items-center gap-1.5 text-sm text-green-500">
            <CheckCircle2 className="size-4" /> {user.email} is verified.
          </p>
        ) : (
          <>
            <p className="mt-1 flex items-center gap-1.5 text-sm text-amber-500">
              <MailWarning className="size-4" /> {user.email} is not verified yet.
            </p>
            <button type="button" onClick={resend} className="mt-2 text-sm text-juow-accent underline underline-offset-4">
              Send the verification email again
            </button>
            {verifyMsg.text && (
              <p className={`mt-2 text-xs ${verifyMsg.type === 'ok' ? 'text-green-500' : 'text-red-400'}`}>{verifyMsg.text}</p>
            )}
          </>
        )}
      </div>

      <div className="rounded-lg border border-red-500/40 p-4">
        <p className="text-sm font-medium text-red-400">Delete account</p>
        <p className="mt-1 text-xs text-juow-soft/60">
          Permanently removes your account, follows, likes and listening profile. This cannot be undone. Comments you already posted stay on the site.
        </p>
        {!confirming ? (
          <Button type="button" onClick={() => setConfirming(true)} className="mt-3 h-9 gap-1.5 rounded-none bg-red-500/15 text-red-400 hover:bg-red-500/25">
            <Trash2 className="size-4" /> Delete my account
          </Button>
        ) : (
          <form onSubmit={remove} className="mt-3 space-y-3">
            {usesPassword ? (
              <Input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Enter your password to confirm"
                className="h-10 rounded-none border-page-fg/20 bg-page-fg/5 text-juow-soft"
              />
            ) : (
              <p className="text-xs text-juow-soft/60">You&apos;ll be asked to sign in with Google again to confirm.</p>
            )}
            {error && <p className="text-xs text-red-400">{error}</p>}
            <div className="flex gap-3">
              <Button type="submit" disabled={busy} className="h-9 rounded-none bg-red-500 text-white hover:bg-red-600 disabled:opacity-60">
                {busy ? 'Deleting…' : 'Yes, delete everything'}
              </Button>
              <Button type="button" variant="ghost" onClick={() => { setConfirming(false); setError(''); setPassword(''); }} className="h-9 text-juow-soft">
                Cancel
              </Button>
            </div>
          </form>
        )}
      </div>
    </div>
  );
}
