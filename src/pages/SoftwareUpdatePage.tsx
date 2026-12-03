import React, { useCallback, useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  AlertCircle,
  ArrowLeft,
  CheckCircle2,
  Download,
  ExternalLink,
  PackageCheck,
  RefreshCw,
  ShieldAlert,
  WifiOff,
  X,
} from 'lucide-react';
import { RollioIcon } from '../components/BrandMark';
import { APP_VERSION_INFO, getInstalledAppIdentity, type InstalledAppIdentity } from '../config/appInfo';
import {
  checkForAppUpdates,
  dismissUpdateVersion,
  formatBytesCompact,
  getLastCheckedTimestamp,
  type UpdateCheckResult,
} from '../services/updateService';
import {
  cancelAndroidApkDownload,
  canInstallAndroidApk,
  downloadAndVerifyAndroidApk,
  installVerifiedAndroidApk,
  isNativeAndroidUpdaterSupported,
  openAndroidInstallSettings,
  subscribeDownloadProgress,
  type DownloadProgressEvent,
} from '../utils/nativeUpdater';
import { useRollio } from '../context/RollioContext';

type DownloadStage = 'idle' | 'downloading' | 'ready' | 'needs-permission' | 'error';

export const SoftwareUpdatePage: React.FC = () => {
  const navigate = useNavigate();
  const { showToast } = useRollio();
  const isAndroidNative = isNativeAndroidUpdaterSupported();

  const [installed, setInstalled] = useState<InstalledAppIdentity>({
    version: APP_VERSION_INFO.version,
    versionCode: APP_VERSION_INFO.versionCode,
    applicationId: APP_VERSION_INFO.applicationId,
    platform: isAndroidNative ? 'android' : 'web',
  });

  const [checking, setChecking] = useState(false);
  const [checkResult, setCheckResult] = useState<UpdateCheckResult | null>(null);
  const [lastChecked, setLastChecked] = useState<string | null>(() => getLastCheckedTimestamp());
  const [showNotesModal, setShowNotesModal] = useState(false);

  const [downloadStage, setDownloadStage] = useState<DownloadStage>('idle');
  const [downloadProgress, setDownloadProgress] = useState<DownloadProgressEvent>({
    downloadedBytes: 0,
    totalBytes: 0,
    percent: 0,
  });
  const [downloadError, setDownloadError] = useState<string | null>(null);

  const runCheck = useCallback(async (force: boolean) => {
    setChecking(true);
    try {
      const id = await getInstalledAppIdentity();
      setInstalled(id);
      const res = await checkForAppUpdates({ force, installedOverride: id });
      setCheckResult(res);
      setLastChecked(res.checkedAt);
    } finally {
      setChecking(false);
    }
  }, []);

  useEffect(() => {
    void getInstalledAppIdentity().then(setInstalled);
    void runCheck(false);
  }, [runCheck]);

  useEffect(() => {
    if (!isAndroidNative) return;
    let cleanup: (() => void) | undefined;
    void subscribeDownloadProgress((ev) => {
      setDownloadProgress(ev);
    }).then((unsub) => {
      cleanup = unsub;
    });
    return () => {
      cleanup?.();
    };
  }, [isAndroidNative]);

  const handleDownloadAndInstall = async () => {
    const latest = checkResult?.latest;
    if (!latest) return;

    if (!isAndroidNative) {
      window.open(latest.apkUrl, '_blank', 'noopener,noreferrer');
      return;
    }

    setDownloadError(null);
    setDownloadStage('downloading');
    setDownloadProgress({ downloadedBytes: 0, totalBytes: latest.apkSizeBytes, percent: 0 });

    try {
      await downloadAndVerifyAndroidApk({
        url: latest.apkUrl,
        expectedSha256: latest.sha256,
        expectedSizeBytes: latest.apkSizeBytes,
      });

      const allowed = await canInstallAndroidApk();
      if (!allowed) {
        setDownloadStage('needs-permission');
        return;
      }

      setDownloadStage('ready');
      await installVerifiedAndroidApk({
        expectedSha256: latest.sha256,
        expectedSizeBytes: latest.apkSizeBytes,
      });
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Unable to download update.';
      if (msg.includes('INSTALL_PERMISSION_REQUIRED')) {
        setDownloadStage('needs-permission');
        return;
      }
      setDownloadStage('error');
      setDownloadError(msg);
    }
  };

  const handleInstallReady = async () => {
    const latest = checkResult?.latest;
    if (!latest) return;
    setDownloadError(null);
    try {
      const allowed = await canInstallAndroidApk();
      if (!allowed) {
        setDownloadStage('needs-permission');
        return;
      }
      await installVerifiedAndroidApk({
        expectedSha256: latest.sha256,
        expectedSizeBytes: latest.apkSizeBytes,
      });
    } catch (err) {
      setDownloadStage('error');
      setDownloadError(err instanceof Error ? err.message : 'Unable to launch Android installer.');
    }
  };

  const handleCancelDownload = async () => {
    await cancelAndroidApkDownload();
    setDownloadStage('idle');
    showToast({ message: 'Update download canceled.' });
  };

  const handleRemindLater = () => {
    if (checkResult?.latest) {
      dismissUpdateVersion(checkResult.latest.version);
      setCheckResult({ ...checkResult, dismissed: true });
      showToast({ message: `Reminder snoozed for v${checkResult.latest.version}.` });
    }
  };

  const latest = checkResult?.latest ?? null;
  const formattedLastChecked = lastChecked
    ? new Date(lastChecked).toLocaleString(undefined, {
        dateStyle: 'medium',
        timeStyle: 'short',
      })
    : 'Not checked yet';

  return (
    <div className="space-y-4 max-w-2xl">
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => navigate('/settings')}
          aria-label="Back to Settings"
          className="min-w-[42px] min-h-[42px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] inline-flex items-center justify-center hover:bg-[var(--bg-interactive-hover)]"
        >
          <ArrowLeft className="w-4 h-4" />
        </button>
        <div>
          <h1 className="text-xl font-bold tracking-tight">Software Update</h1>
          <p className="text-xs text-[var(--text-secondary)]">
            {isAndroidNative ? 'Android APK release channel' : 'Release monitor & Android APK'}
          </p>
        </div>
      </div>

      {/* App Identity & Current Version Card */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 shadow-[var(--shadow-xs)] space-y-4">
        <div className="flex items-center gap-4">
          <RollioIcon size={56} className="shrink-0 shadow-xs" />
          <div className="min-w-0 flex-1">
            <h2 className="text-lg font-bold text-[var(--text-primary)]">
              Rollio {installed.version}
            </h2>
            <p className="text-xs text-[var(--text-secondary)] tabular-nums">
              {isAndroidNative
                ? `Android Build ${installed.versionCode} • ${installed.applicationId}`
                : `Web App v${installed.version} • Android Build ${installed.versionCode}`}
            </p>
            <p className="text-[11px] text-[var(--text-muted)] mt-1">
              Last checked: {formattedLastChecked}
            </p>
          </div>
        </div>

        {/* Status Panel */}
        {checking ? (
          <div
            data-testid="update-status-checking"
            className="p-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] flex items-center gap-3 text-sm"
          >
            <RefreshCw className="w-4 h-4 text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)] animate-spin shrink-0" />
            <span className="font-medium">Checking for updates…</span>
          </div>
        ) : checkResult?.status === 'offline' ? (
          <div
            data-testid="update-status-offline"
            className="p-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] flex items-start gap-3 text-xs"
          >
            <WifiOff className="w-4 h-4 text-[var(--text-muted)] shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-sm text-[var(--text-primary)]">
                You&apos;re offline
              </p>
              <p className="text-[var(--text-secondary)] mt-0.5">
                You&apos;re offline. Connect to the internet to check for updates. Attendance works normally offline.
              </p>
            </div>
          </div>
        ) : checkResult?.status === 'error' ? (
          <div
            data-testid="update-status-error"
            className="p-4 rounded-xl bg-[var(--state-absent-bg)] border border-[var(--state-absent-border)] text-[var(--state-absent-text)] flex items-start gap-3 text-xs"
          >
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-sm">Couldn&apos;t check for updates</p>
              <p className="mt-0.5">{checkResult.errorMessage || 'Try again.'}</p>
            </div>
          </div>
        ) : checkResult?.status === 'update-available' && latest ? (
          <div data-testid="update-status-available" className="space-y-3">
            <div className="p-4 rounded-xl bg-[var(--rollio-mint-soft)] border border-[var(--state-confirmed-border)] space-y-2">
              <div className="flex items-start justify-between gap-2">
                <div>
                  <p className="text-sm font-bold text-[var(--rollio-mint-text)]">
                    Rollio {latest.version} is available
                  </p>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                    Build {latest.versionCode} • {formatBytesCompact(latest.apkSizeBytes)} •{' '}
                    {new Date(latest.publishedAt).toLocaleDateString()}
                  </p>
                </div>
                <span className="px-2 py-0.5 rounded-full bg-[var(--rollio-forest)] text-white text-[10px] font-bold">
                  New
                </span>
              </div>

              {latest.releaseNotes && (
                <div className="pt-1 border-t border-[var(--state-confirmed-border)]/40 text-xs text-[var(--text-primary)] space-y-1">
                  <p className="font-semibold">What&apos;s New</p>
                  <pre className="font-sans whitespace-pre-wrap text-[var(--text-secondary)] leading-relaxed">
                    {latest.releaseNotes}
                  </pre>
                </div>
              )}
            </div>

            {/* Download Progress / Ready / Permission UI */}
            {downloadStage === 'downloading' && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] space-y-2">
                <div className="flex items-center justify-between text-xs font-medium tabular-nums">
                  <span>Downloading & verifying… {downloadProgress.percent}%</span>
                  <span>
                    {formatBytesCompact(downloadProgress.downloadedBytes)} /{' '}
                    {formatBytesCompact(downloadProgress.totalBytes || latest.apkSizeBytes)}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-[var(--bg-subtle)] overflow-hidden">
                  <div
                    className="h-full bg-[var(--rollio-forest)] dark:bg-[var(--rollio-mint)] transition-all"
                    style={{ width: `${downloadProgress.percent}%` }}
                  />
                </div>
                <button
                  type="button"
                  onClick={() => void handleCancelDownload()}
                  className="text-xs font-semibold text-[var(--state-absent-text)] inline-flex items-center gap-1"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>Cancel Download</span>
                </button>
              </div>
            )}

            {downloadStage === 'ready' && (
              <div className="p-3.5 rounded-xl bg-[var(--state-confirmed-bg)] border border-[var(--state-confirmed-border)] text-[var(--state-confirmed-text)] flex items-center justify-between gap-2 text-xs">
                <div className="flex items-center gap-2">
                  <PackageCheck className="w-4 h-4 shrink-0" />
                  <span className="font-semibold">Update downloaded and verified.</span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleInstallReady()}
                  className="min-h-[36px] px-3 rounded-lg bg-[var(--rollio-forest)] text-white font-semibold shrink-0"
                >
                  Install Update
                </button>
              </div>
            )}

            {downloadStage === 'needs-permission' && (
              <div className="p-3.5 rounded-xl bg-[var(--state-od-bg)] border border-[var(--state-od-border)] text-[var(--state-od-text)] space-y-2 text-xs">
                <div className="flex items-start gap-2">
                  <ShieldAlert className="w-4 h-4 shrink-0 mt-0.5" />
                  <div>
                    <p className="font-bold">Allow app installation permission</p>
                    <p className="mt-0.5">
                      Android requires enabling &quot;Install unknown apps&quot; for Rollio to update.
                      After enabling, tap Install Update below. Your attendance data remains untouched.
                    </p>
                  </div>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => void openAndroidInstallSettings()}
                    className="min-h-[38px] px-3 rounded-lg bg-[var(--rollio-forest)] text-white font-semibold"
                  >
                    Open Android Setting
                  </button>
                  <button
                    type="button"
                    onClick={() => void handleInstallReady()}
                    className="min-h-[38px] px-3 rounded-lg bg-[var(--bg-surface)] border border-[var(--state-od-border)] font-semibold"
                  >
                    Install Update
                  </button>
                </div>
              </div>
            )}

            {downloadStage === 'error' && downloadError && (
              <div className="p-3 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] text-xs space-y-1.5">
                <p className="font-semibold">{downloadError}</p>
                <a
                  href={latest.apkUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 underline font-semibold"
                >
                  <span>Download APK in Browser Instead</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}

            {/* Update Actions */}
            <div className="flex flex-wrap gap-2">
              {downloadStage !== 'downloading' && (
                <button
                  type="button"
                  onClick={() => void handleDownloadAndInstall()}
                  className="flex-1 min-h-[46px] px-4 rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] text-white text-sm font-bold inline-flex items-center justify-center gap-2 transition"
                >
                  <Download className="w-4 h-4" />
                  <span>{isAndroidNative ? 'Download & Install' : 'Download APK'}</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => setShowNotesModal((v) => !v)}
                className="min-h-[46px] px-3.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold hover:bg-[var(--bg-interactive-hover)]"
              >
                {showNotesModal ? 'Hide Details' : 'View Release Notes'}
              </button>

              <button
                type="button"
                onClick={handleRemindLater}
                className="min-h-[46px] px-3.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] hover:bg-[var(--bg-interactive-hover)]"
              >
                Remind Me Later
              </button>
            </div>

            {showNotesModal && (
              <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs space-y-1.5">
                <p className="font-semibold">Verification Metadata</p>
                <p className="text-[var(--text-secondary)] break-all font-mono text-[11px]">
                  SHA-256: {latest.sha256}
                </p>
                <a
                  href={checkResult.releasePageUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="inline-flex items-center gap-1 font-semibold text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)] underline"
                >
                  <span>Open on GitHub Releases</span>
                  <ExternalLink className="w-3.5 h-3.5" />
                </a>
              </div>
            )}
          </div>
        ) : (
          <div
            data-testid="update-status-current"
            className="p-4 rounded-xl bg-[var(--state-confirmed-bg)]/60 border border-[var(--state-confirmed-border)] text-[var(--state-confirmed-text)] flex items-start gap-3"
          >
            <CheckCircle2 className="w-5 h-5 shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-bold">You&apos;re up to date.</p>
              <p className="text-xs opacity-90 mt-0.5">
                Rollio is running the latest available version.
              </p>
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            disabled={checking}
            data-testid="check-updates-btn"
            onClick={() => void runCheck(true)}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--bg-subtle)] hover:bg-[var(--bg-interactive-hover)] text-xs font-semibold inline-flex items-center gap-2 disabled:opacity-60"
          >
            <RefreshCw className={`w-4 h-4 ${checking ? 'animate-spin' : ''}`} />
            <span>Check for Updates</span>
          </button>

          <a
            href={APP_VERSION_INFO.githubReleasesPage}
            target="_blank"
            rel="noopener noreferrer"
            className="min-h-[44px] px-3 inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)]"
          >
            <span>GitHub Releases</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        </div>
      </section>
    </div>
  );
};
