import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowLeft,
  Download,
  ExternalLink,
  ShieldCheck,
  Smartphone,
} from 'lucide-react';
import { RollioWordmark } from '../components/BrandMark';
import { APP_VERSION_INFO } from '../config/appInfo';
import {
  checkForAppUpdates,
  formatBytesCompact,
  type UpdateCheckResult,
} from '../services/updateService';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}

export const DownloadPage: React.FC = () => {
  const navigate = useNavigate();
  const [releaseState, setReleaseState] = useState<UpdateCheckResult | null>(null);
  const [loading, setLoading] = useState(true);
  const [installPrompt, setInstallPrompt] = useState<BeforeInstallPromptEvent | null>(null);

  useEffect(() => {
    void checkForAppUpdates({ force: false })
      .then(setReleaseState)
      .finally(() => setLoading(false));

    const handler = (e: Event) => {
      e.preventDefault();
      setInstallPrompt(e as BeforeInstallPromptEvent);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  const latest = releaseState?.latest ?? null;
  const downloadHref = latest?.apkUrl || APP_VERSION_INFO.githubReleasesPage;
  const displayVersion = latest?.version || APP_VERSION_INFO.version;

  const handleInstallPwa = async () => {
    if (!installPrompt) return;
    await installPrompt.prompt();
    await installPrompt.userChoice;
    setInstallPrompt(null);
  };

  return (
    <div className="space-y-5 max-w-2xl">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate(-1)}
          aria-label="Go back"
          className="min-w-[42px] min-h-[42px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] inline-flex items-center justify-center hover:bg-[var(--bg-interactive-hover)]"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h1 className="text-xl font-bold tracking-tight">Download Rollio</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            Install the official Android app or Web App
          </p>
        </div>
      </div>

      {/* Main Android Download Hero Card */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 shadow-[var(--shadow-sm)] space-y-4">
        <div className="flex items-start justify-between gap-3 flex-wrap">
          <RollioWordmark size="md" showTagline />
          <span className="px-2.5 py-1 rounded-full bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] text-xs font-bold tabular-nums">
            {loading ? 'Checking release…' : `v${displayVersion}`}
          </span>
        </div>

        <p className="text-xs sm:text-sm text-[var(--text-secondary)] leading-relaxed">
          Tap absent roll numbers or quick-paste lists, generate college-formatted reports in under
          30 seconds, and share directly to WhatsApp — 100% offline-ready.
        </p>

        <div className="grid grid-cols-3 gap-2 text-center text-xs">
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <div className="font-bold text-[var(--text-primary)] tabular-nums">
              {latest ? `v${latest.version}` : `v${APP_VERSION_INFO.version}`}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">Version</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <div className="font-bold text-[var(--text-primary)] tabular-nums">
              {latest ? formatBytesCompact(latest.apkSizeBytes) : 'GitHub APK'}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">APK Size</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <div className="font-bold text-[var(--text-primary)]">
              {APP_VERSION_INFO.minAndroidVersion}
            </div>
            <div className="text-[11px] text-[var(--text-muted)]">Min Android</div>
          </div>
        </div>

        {latest?.publishedAt && (
          <p className="text-[11px] text-[var(--text-muted)]">
            Released {new Date(latest.publishedAt).toLocaleDateString()} • Package:{' '}
            <code>{APP_VERSION_INFO.applicationId}</code>
          </p>
        )}

        {latest?.releaseNotes && (
          <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs space-y-1">
            <p className="font-semibold text-[var(--text-primary)]">What&apos;s New</p>
            <pre className="font-sans whitespace-pre-wrap text-[var(--text-secondary)] leading-relaxed">
              {latest.releaseNotes}
            </pre>
          </div>
        )}

        <div className="flex flex-col sm:flex-row gap-2.5 pt-1">
          <a
            href={downloadHref}
            target="_blank"
            rel="noopener noreferrer"
            data-testid="download-android-apk-btn"
            className="flex-1 min-h-[48px] px-5 rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition"
          >
            <Download className="w-4 h-4 text-[var(--rollio-mint)]" />
            <span>{latest ? `Download Android App (v${latest.version})` : 'Download on GitHub Releases'}</span>
          </a>

          {installPrompt && (
            <button
              type="button"
              onClick={() => void handleInstallPwa()}
              className="min-h-[48px] px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-semibold inline-flex items-center justify-center gap-2 hover:bg-[var(--bg-interactive-hover)]"
            >
              <Smartphone className="w-4 h-4" />
              <span>Install Web App</span>
            </button>
          )}
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-[var(--border-subtle)] text-xs">
          <span className="inline-flex items-center gap-1.5 text-[var(--text-muted)]">
            <ShieldCheck className="w-4 h-4" />
            <span>Signed Android APK • Keeps offline data during updates</span>
          </span>
          <a
            href={APP_VERSION_INFO.githubReleasesPage}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1 font-semibold text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)] hover:underline"
          >
            <span>GitHub Releases</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </section>

      {/* Short Installation Instructions */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Quick Android Install Steps
        </h2>
        <ol className="text-xs text-[var(--text-secondary)] space-y-1.5 pl-4 list-decimal leading-relaxed">
          <li>Tap <strong>Download Android App</strong> above to save the signed <code>.apk</code> file.</li>
          <li>Open the downloaded file and allow installation from your browser if Android prompts.</li>
          <li>Confirm <strong>Install</strong> (or <strong>Update</strong> if upgrading — all classes &amp; attendance stay intact).</li>
        </ol>
      </section>
    </div>
  );
};
