import React, { useState } from 'react';
import { Lock, Mail, User as UserIcon, AlertCircle, CheckCircle2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { useRollio } from '../context/RollioContext';

interface AuthModalProps {
  open: boolean;
  onClose: () => void;
  onSuccess?: () => void;
}

export const AuthModal: React.FC<AuthModalProps> = ({ open, onClose, onSuccess }) => {
  const { supabaseConfigured, signInWithEmail, signUpWithEmail, showToast } = useRollio();
  const [mode, setMode] = useState<'signin' | 'signup'>('signin');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [infoMessage, setInfoMessage] = useState<string | null>(null);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setInfoMessage(null);
    setSubmitting(true);

    try {
      if (mode === 'signin') {
        const res = await signInWithEmail(email.trim(), password);
        if (res.error) {
          setError(res.error);
        } else {
          showToast({ message: 'Signed in. Cloud sync ready.', tone: 'success' });
          onSuccess?.();
          onClose();
        }
      } else {
        const res = await signUpWithEmail(email.trim(), password, fullName);
        if (res.error) {
          setError(res.error);
        } else if (res.needsConfirmation) {
          setInfoMessage('Account created. Check your email inbox to confirm before signing in.');
        } else {
          showToast({ message: 'Account created and signed in.', tone: 'success' });
          onSuccess?.();
          onClose();
        }
      }
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={mode === 'signin' ? 'Sign in to Rollio' : 'Create Rollio account'}
      subtitle="Optional cloud backup & cross-device sync via Supabase"
    >
      {!supabaseConfigured ? (
        <div className="space-y-4">
          <div className="flex items-start gap-3 p-4 rounded-xl bg-[var(--state-od-bg)] border border-[var(--state-od-border)] text-[var(--state-od-text)] text-sm">
            <AlertCircle className="w-5 h-5 shrink-0 mt-0.5" />
            <div className="space-y-1">
              <p className="font-semibold">Cloud sync is not configured</p>
              <p className="text-xs leading-relaxed opacity-90">
                Set <code className="font-mono">VITE_SUPABASE_URL</code> and{' '}
                <code className="font-mono">VITE_SUPABASE_PUBLISHABLE_KEY</code> in{' '}
                <code className="font-mono">.env.local</code> to enable Supabase authentication and
                cloud sync. You can continue using Rollio completely offline in local mode.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-full min-h-[44px] rounded-xl bg-[var(--rollio-forest)] text-white font-semibold text-sm hover:opacity-95 transition"
          >
            Continue in Local Mode
          </button>
        </div>
      ) : (
        <form onSubmit={handleSubmit} className="space-y-4">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
            <button
              type="button"
              onClick={() => {
                setMode('signin');
                setError(null);
              }}
              className={`min-h-[40px] rounded-lg text-sm font-medium transition ${
                mode === 'signin'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Sign In
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('signup');
                setError(null);
              }}
              className={`min-h-[40px] rounded-lg text-sm font-medium transition ${
                mode === 'signup'
                  ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              Create Account
            </button>
          </div>

          {mode === 'signup' && (
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Faculty Name
              </label>
              <div className="relative">
                <UserIcon className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  required
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Dr. Priya Narayanan"
                  className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
                />
              </div>
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Email Address
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="faculty@college.edu"
                className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
              />
            </div>
          </div>

          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Password
            </label>
            <div className="relative">
              <Lock className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                minLength={6}
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Minimum 6 characters"
                className="w-full min-h-[44px] pl-10 pr-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
              />
            </div>
          </div>

          {error && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] text-xs">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{error}</span>
            </div>
          )}

          {infoMessage && (
            <div className="flex items-start gap-2 p-3 rounded-xl bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] text-xs">
              <CheckCircle2 className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{infoMessage}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={submitting}
            className="w-full min-h-[46px] rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] text-white font-semibold text-sm transition disabled:opacity-60"
          >
            {submitting
              ? 'Please wait…'
              : mode === 'signin'
                ? 'Sign In'
                : 'Create Account'}
          </button>
        </form>
      )}
    </ModalDialog>
  );
};
