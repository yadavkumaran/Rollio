import React, { useState } from 'react';
import { Check, MessageSquareShare, FolderCheck, ArrowRight, ShieldCheck } from 'lucide-react';
import { RollioWordmark } from '../components/BrandMark';
import { AuthModal } from '../components/AuthModal';
import { useRollio } from '../context/RollioContext';

const BENEFITS = [
  {
    icon: Check,
    title: 'Tap roll numbers or quick paste',
    description: 'Use your class roll grid or start immediately in Quick Formatter with no setup.',
  },
  {
    icon: MessageSquareShare,
    title: 'Generate WhatsApp reports instantly',
    description: 'College, professional, and compact report formats ready to copy or share.',
  },
  {
    icon: FolderCheck,
    title: 'Offline-first with personal records',
    description: 'Works offline on your device, with optional cloud sync when you want it.',
  },
] as const;

export const OnboardingPage: React.FC = () => {
  const { updatePrefs, supabaseConfigured } = useRollio();
  const [authOpen, setAuthOpen] = useState(false);

  const completeOnboarding = async () => {
    await updatePrefs({ onboardingCompleted: true });
  };

  return (
    <div className="min-h-dvh flex flex-col justify-between bg-[var(--bg-app)] text-[var(--text-primary)] px-5 py-8 sm:py-12">
      <div className="mx-auto w-full max-w-md flex-1 flex flex-col justify-center">
        <div className="flex items-center justify-between mb-8">
          <RollioWordmark size="lg" />
          <button
            type="button"
            onClick={() => void completeOnboarding()}
            className="min-h-[44px] px-3 rounded-xl text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-interactive-hover)] transition"
          >
            Skip
          </button>
        </div>

        <div className="mb-8">
          <h1 className="text-2xl sm:text-3xl font-bold tracking-tight text-[var(--text-primary)]">
            Attendance, simplified.
          </h1>
          <p className="mt-2 text-sm sm:text-base text-[var(--text-secondary)] leading-relaxed">
            Tap absent roll numbers, mark OD students, and share formatted class reports without
            manual counting.
          </p>
        </div>

        <div className="space-y-3 mb-8">
          {BENEFITS.map(({ icon: Icon, title, description }) => (
            <div
              key={title}
              className="flex items-start gap-3.5 p-4 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-xs)]"
            >
              <div className="w-10 h-10 rounded-xl bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] flex items-center justify-center shrink-0">
                <Icon className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-[var(--text-primary)]">{title}</h2>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  {description}
                </p>
              </div>
            </div>
          ))}
        </div>

        <div className="space-y-3">
          <button
            type="button"
            onClick={() => void completeOnboarding()}
            className="w-full min-h-[48px] px-5 rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] active:scale-[0.99] text-white font-semibold text-sm flex items-center justify-center gap-2 transition shadow-[var(--shadow-sm)]"
          >
            <span>Get Started</span>
            <ArrowRight className="w-4 h-4" />
          </button>

          {supabaseConfigured && (
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="w-full min-h-[46px] px-5 rounded-xl bg-[var(--bg-surface)] hover:bg-[var(--bg-interactive-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold text-sm transition"
            >
              Sign In for Cloud Sync
            </button>
          )}
        </div>

        <div className="mt-5 flex items-center justify-center gap-2 text-xs text-[var(--text-muted)]">
          <ShieldCheck className="w-4 h-4 shrink-0" />
          <span>No account required for personal local use.</span>
        </div>
      </div>

      <p className="text-center text-xs text-[var(--text-muted)] mt-6">
        Tap. Track. Share.
      </p>

      <AuthModal
        open={authOpen}
        onClose={() => setAuthOpen(false)}
        onSuccess={() => void completeOnboarding()}
      />
    </div>
  );
};
