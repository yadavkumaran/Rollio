import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ChevronDown,
  ChevronRight,
  ChevronUp,
  Download,
  HelpCircle,
  LogIn,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Trash2,
  Upload,
} from 'lucide-react';
import { useRollio } from '../context/RollioContext';
import {
  exportLocalBackupJson,
  getStorageOverview,
  importLocalBackupJson,
  listClasses,
  removeAllDemoData,
  restoreClass,
  type ClassWithCount,
} from '../data/repository';
import { RollioWordmark } from '../components/BrandMark';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { AuthModal } from '../components/AuthModal';
import { ClassFormModal } from '../components/ClassFormModal';
import { ModalDialog } from '../components/ModalDialog';
import { APP_VERSION_INFO, getInstalledAppIdentity, type InstalledAppIdentity } from '../config/appInfo';
import { Capacitor } from '@capacitor/core';
import type {
  EntryMode,
  GridDensity,
  OdPolicy,
  SessionType,
  TemplateStyle,
  ThemePreference,
} from '../domain/types';

export const SettingsPage: React.FC = () => {
  const navigate = useNavigate();
  const {
    ownerId,
    user,
    supabaseConfigured,
    availableUpdate,
    preferences,
    classes,
    lastSyncError,
    updatePrefs,
    refreshClasses,
    triggerSync,
    signOutUser,
    showToast,
  } = useRollio();

  const [installedApp, setInstalledApp] = useState<InstalledAppIdentity>({
    version: APP_VERSION_INFO.version,
    versionCode: APP_VERSION_INFO.versionCode,
    applicationId: APP_VERSION_INFO.applicationId,
    platform: Capacitor.isNativePlatform() ? 'android' : 'web',
  });

  useEffect(() => {
    void getInstalledAppIdentity().then(setInstalledApp);
  }, []);

  const [authOpen, setAuthOpen] = useState(false);
  const [createClassOpen, setCreateClassOpen] = useState(false);
  const [archivedClasses, setArchivedClasses] = useState<ClassWithCount[]>([]);
  const [storageInfo, setStorageInfo] = useState({
    classes: 0,
    students: 0,
    sessions: 0,
    drafts: 0,
    manualReports: 0,
  });
  const [signOutWarningCount, setSignOutWarningCount] = useState<number | null>(null);
  const [showHelp, setShowHelp] = useState(false);

  useEffect(() => {
    listClasses(ownerId, true).then((all) => {
      setArchivedClasses(all.filter((c) => c.archivedAt !== null));
    });
    getStorageOverview(ownerId).then(setStorageInfo);
  }, [ownerId, classes]);

  const hasDemoClasses = classes.some((c) => c.isDemo);

  const handleExportBackup = async () => {
    const json = await exportLocalBackupJson(ownerId);
    const blob = new Blob([json], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `rollio-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
    showToast({ message: 'Backup downloaded to this device.', tone: 'success' });
  };

  const handleRestoreBackup = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const text = await file.text();
      const res = await importLocalBackupJson(ownerId, text);
      await refreshClasses();
      setStorageInfo(await getStorageOverview(ownerId));
      showToast({
        message: `Restored ${res.classes} classes and ${res.sessions} sessions.`,
        tone: 'success',
      });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Invalid backup file.',
        tone: 'danger',
      });
    } finally {
      e.target.value = '';
    }
  };

  const handleSignOut = async (force = false) => {
    const res = await signOutUser(force);
    if (res.blockedByPending) {
      setSignOutWarningCount(res.pendingCount);
    } else {
      setSignOutWarningCount(null);
      showToast({ message: 'Signed out. Using device storage.' });
    }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <header>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Settings</h1>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
          Attendance defaults, display density, classes, and device backup
        </p>
      </header>

      {/* 1. Attendance */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Attendance
        </h2>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div>
            <label
              htmlFor="settings-default-session"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              Default Session
            </label>
            <select
              id="settings-default-session"
              value={preferences.defaultSession}
              onChange={(e) =>
                void updatePrefs({ defaultSession: e.target.value as 'AUTO' | SessionType })
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm"
            >
              <option value="AUTO">Auto-detect by time</option>
              <option value="FN">Always FN (Forenoon)</option>
              <option value="AN">Always AN (Afternoon)</option>
            </select>
          </div>

          <div>
            <label
              htmlFor="settings-default-template"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              Default Message Format
            </label>
            <select
              id="settings-default-template"
              value={preferences.preferredTemplate}
              onChange={(e) =>
                void updatePrefs({ preferredTemplate: e.target.value as TemplateStyle })
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm"
            >
              <option value="college">College Format</option>
              <option value="professional">Professional Format</option>
              <option value="compact">Compact Format</option>
            </select>
          </div>
        </div>

        <div className="grid grid-cols-2 gap-3">
          <div>
            <label
              htmlFor="settings-fn-start"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              FN Start Time
            </label>
            <input
              id="settings-fn-start"
              type="time"
              value={preferences.sessionTimings.fnStart}
              onChange={(e) =>
                void updatePrefs({
                  sessionTimings: { ...preferences.sessionTimings, fnStart: e.target.value },
                })
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm tabular-nums"
            />
          </div>
          <div>
            <label
              htmlFor="settings-an-start"
              className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
            >
              AN Start Time
            </label>
            <input
              id="settings-an-start"
              type="time"
              value={preferences.sessionTimings.anStart}
              onChange={(e) =>
                void updatePrefs({
                  sessionTimings: { ...preferences.sessionTimings, anStart: e.target.value },
                })
              }
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm tabular-nums"
            />
          </div>
        </div>

        <div>
          <label
            htmlFor="settings-od-policy"
            className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
          >
            On Duty (OD) Policy
          </label>
          <select
            id="settings-od-policy"
            value={preferences.odPolicy}
            onChange={(e) => void updatePrefs({ odPolicy: e.target.value as OdPolicy })}
            className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm"
          >
            <option value="COUNT_AS_PRESENT">
              Count OD toward academic attendance credit
            </option>
            <option value="EXCLUDE_FROM_CREDIT">
              Exclude OD from academic attendance credit
            </option>
          </select>
        </div>

        <div>
          <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Grid Density
          </span>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-subtle)]">
            {(['comfortable', 'compact'] as GridDensity[]).map((density) => (
              <button
                key={density}
                type="button"
                onClick={() => void updatePrefs({ gridDensity: density })}
                className={`min-h-[40px] rounded-lg text-xs font-semibold capitalize transition ${
                  (preferences.gridDensity ?? 'comfortable') === density
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {density}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <div>
            <p className="text-sm font-medium">Show student names</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Display student names inside each roll tile
            </p>
          </div>
          <input
            type="checkbox"
            aria-label="Show student names in grid"
            checked={preferences.showNamesInGrid}
            onChange={(e) => void updatePrefs({ showNamesInGrid: e.target.checked })}
            className="w-5 h-5 accent-[var(--rollio-forest)] cursor-pointer"
          />
        </div>

        <div>
          <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Default Entry Mode
          </span>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-subtle)]">
            {([
              { id: 'tap', label: 'Tap Roll Numbers' },
              { id: 'manual', label: 'Manual Entry' },
            ] as { id: EntryMode; label: string }[]).map((modeOpt) => (
              <button
                key={modeOpt.id}
                type="button"
                onClick={() => void updatePrefs({ preferredEntryMode: modeOpt.id })}
                className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
                  (preferences.preferredEntryMode ?? 'tap') === modeOpt.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {modeOpt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <div>
            <p className="text-sm font-medium">
              Automatically save generated reports to personal records
            </p>
            <p className="text-xs text-[var(--text-secondary)]">
              Saves Quick Formatter reports to your personal Quick Reports tab without changing student percentages
            </p>
          </div>
          <input
            type="checkbox"
            aria-label="Automatically save generated reports to personal records"
            checked={Boolean(preferences.autoSaveManualReports)}
            onChange={(e) => void updatePrefs({ autoSaveManualReports: e.target.checked })}
            className="w-5 h-5 accent-[var(--rollio-forest)] cursor-pointer shrink-0"
          />
        </div>
      </section>

      {/* 2. Appearance */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-4">
        <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
          Appearance
        </h2>

        <div>
          <span className="block text-xs font-medium text-[var(--text-secondary)] mb-2">
            Theme
          </span>
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-xl bg-[var(--bg-subtle)]">
            {(['light', 'dark', 'system'] as ThemePreference[]).map((t) => (
              <button
                key={t}
                type="button"
                onClick={() => void updatePrefs({ theme: t })}
                className={`min-h-[40px] rounded-lg text-xs font-semibold capitalize transition ${
                  preferences.theme === t
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {t}
              </button>
            ))}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <div>
            <p className="text-sm font-medium">Haptic feedback</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Subtle vibration on tile tap and long press
            </p>
          </div>
          <input
            type="checkbox"
            aria-label="Enable haptic feedback"
            checked={preferences.hapticsEnabled}
            onChange={(e) => void updatePrefs({ hapticsEnabled: e.target.checked })}
            className="w-5 h-5 accent-[var(--rollio-forest)] cursor-pointer"
          />
        </div>

        <div className="flex items-center justify-between gap-4 pt-1">
          <div>
            <p className="text-sm font-medium">Reduce motion</p>
            <p className="text-xs text-[var(--text-secondary)]">
              Minimize screen and sheet animations
            </p>
          </div>
          <input
            type="checkbox"
            aria-label="Reduce motion"
            checked={Boolean(preferences.reducedMotion)}
            onChange={(e) => void updatePrefs({ reducedMotion: e.target.checked })}
            className="w-5 h-5 accent-[var(--rollio-forest)] cursor-pointer"
          />
        </div>
      </section>

      {/* 3. Classes */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Classes
          </h2>
          <button
            type="button"
            onClick={() => setCreateClassOpen(true)}
            className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-subtle)] text-xs font-semibold inline-flex items-center gap-1"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Class</span>
          </button>
        </div>

        {classes.length === 0 ? (
          <p className="text-xs text-[var(--text-secondary)]">No active classes yet.</p>
        ) : (
          <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
            {classes.map((c) => (
              <button
                key={c.id}
                type="button"
                onClick={() => navigate(`/classes/${c.id}`)}
                className="w-full min-h-[50px] px-3.5 py-2.5 flex items-center justify-between text-left hover:bg-[var(--bg-interactive-hover)] transition"
              >
                <div>
                  <p className="text-sm font-semibold">{c.name}</p>
                  <p className="text-xs text-[var(--text-secondary)]">
                    {c.semesterType} Sem • {c.studentCount} students • Manage roster & calendar
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
              </button>
            ))}
          </div>
        )}

        {archivedClasses.length > 0 && (
          <div className="pt-2 space-y-2">
            <p className="text-xs font-medium text-[var(--text-muted)]">Archived Classes</p>
            <div className="rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
              {archivedClasses.map((c) => (
                <div key={c.id} className="px-3.5 py-2.5 flex items-center justify-between text-xs">
                  <span>{c.name}</span>
                  <button
                    type="button"
                    onClick={async () => {
                      await restoreClass(ownerId, c.id);
                      await refreshClasses();
                      showToast({ message: `Restored ${c.name}`, tone: 'success' });
                    }}
                    className="min-h-[36px] px-3 rounded-lg bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] font-semibold inline-flex items-center gap-1"
                  >
                    <RotateCcw className="w-3.5 h-3.5" />
                    <span>Restore</span>
                  </button>
                </div>
              ))}
            </div>
          </div>
        )}

        {hasDemoClasses && (
          <button
            type="button"
            onClick={async () => {
              const count = await removeAllDemoData(ownerId);
              await refreshClasses();
              showToast({ message: `Removed ${count} demo class(es).` });
            }}
            className="min-h-[42px] px-3.5 rounded-xl border border-[var(--state-absent-border)] bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] text-xs font-semibold inline-flex items-center gap-1.5"
          >
            <Trash2 className="w-3.5 h-3.5" />
            <span>Remove Demo Data</span>
          </button>
        )}
      </section>

      {/* 4. Account and Data */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-4">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Account & Data
          </h2>
          <SyncStatusBadge />
        </div>

        {user ? (
          <div className="space-y-3">
            <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-semibold truncate">{user.email}</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Cloud backup {preferences.cloudSyncEnabled ? 'active' : 'paused'}
                </p>
              </div>
              <button
                type="button"
                onClick={() => void triggerSync()}
                className="min-h-[40px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>Sync Now</span>
              </button>
            </div>

            <div className="flex items-center justify-between gap-4">
              <div>
                <p className="text-sm font-medium">Cloud synchronization</p>
                <p className="text-xs text-[var(--text-secondary)]">
                  Save attendance copies to your cloud account when online
                </p>
              </div>
              <input
                type="checkbox"
                aria-label="Enable cloud synchronization"
                checked={preferences.cloudSyncEnabled}
                onChange={(e) => void updatePrefs({ cloudSyncEnabled: e.target.checked })}
                className="w-5 h-5 accent-[var(--rollio-forest)] cursor-pointer"
              />
            </div>

            {lastSyncError && (
              <p className="text-xs p-3 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)]">
                Sync needs attention: {lastSyncError}
              </p>
            )}

            <button
              type="button"
              onClick={() => void handleSignOut(false)}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--bg-interactive-hover)]"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          </div>
        ) : supabaseConfigured ? (
          <div className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="text-sm font-semibold">Saved on this device</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Works completely offline. Sign in only if you want cloud backup across devices.
              </p>
            </div>
            <button
              type="button"
              onClick={() => setAuthOpen(true)}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 shrink-0"
            >
              <LogIn className="w-4 h-4" />
              <span>Sign In</span>
            </button>
          </div>
        ) : (
          <div
            data-testid="local-first-mode-card"
            className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] space-y-1"
          >
            <p className="text-sm font-semibold">Local-first mode active</p>
            <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
              All classes, attendance sessions, quick reports, and drafts stay safely on your device.
              Cloud sync is disabled in v1.0.0 pending live multi-account security verification. Use Backup / Restore below anytime.
            </p>
          </div>
        )}

        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            onClick={() => void handleExportBackup()}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--bg-interactive-hover)]"
          >
            <Download className="w-4 h-4" />
            <span>Backup</span>
          </button>

          <label className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--bg-interactive-hover)] cursor-pointer">
            <Upload className="w-4 h-4" />
            <span>Restore</span>
            <input
              type="file"
              accept=".json"
              onChange={(e) => void handleRestoreBackup(e)}
              className="sr-only"
            />
          </label>
        </div>

        {/* Local Storage Information */}
        <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 pt-1 text-center">
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <div className="text-sm font-bold tabular-nums">{storageInfo.classes}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Classes</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <div className="text-sm font-bold tabular-nums">{storageInfo.students}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Students</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <div className="text-sm font-bold tabular-nums">{storageInfo.sessions}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Sessions</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <div className="text-sm font-bold tabular-nums">{storageInfo.manualReports}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Quick Reports</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] col-span-2 sm:col-span-1">
            <div className="text-sm font-bold tabular-nums">{storageInfo.drafts}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">Drafts</div>
          </div>
        </div>
      </section>

      {/* 5. Software Updates, App Download & Help */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 sm:p-5 space-y-3">
        <div className="flex items-center justify-between gap-4">
          <RollioWordmark size="sm" showTagline />
          <div className="text-right text-xs text-[var(--text-muted)]">
            <p className="font-semibold text-[var(--text-secondary)] tabular-nums">
              Version {installedApp.version} (Build {installedApp.versionCode})
            </p>
            <p>Tap. Track. Share.</p>
          </div>
        </div>

        <button
          type="button"
          data-testid="settings-software-update-link"
          onClick={() => navigate('/settings/update')}
          className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-between hover:bg-[var(--bg-interactive-hover)] transition"
        >
          <span className="inline-flex items-center gap-2">
            <RefreshCw className="w-4 h-4 text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)]" />
            <span>Software Update</span>
          </span>
          <span className="inline-flex items-center gap-2">
            {availableUpdate?.status === 'update-available' && availableUpdate.latest && (
              <span className="px-2 py-0.5 rounded-full bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] text-[10px] font-bold">
                v{availableUpdate.latest.version} available
              </span>
            )}
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          </span>
        </button>

        {!Capacitor.isNativePlatform() && (
          <button
            type="button"
            data-testid="settings-download-android-link"
            onClick={() => navigate('/download')}
            className="w-full min-h-[44px] px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-between hover:bg-[var(--bg-interactive-hover)] transition"
          >
            <span className="inline-flex items-center gap-2">
              <Smartphone className="w-4 h-4 text-[var(--text-muted)]" />
              <span>Download Rollio Android App</span>
            </span>
            <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
          </button>
        )}

        <button
          type="button"
          aria-expanded={showHelp}
          onClick={() => setShowHelp((v) => !v)}
          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] flex items-center justify-between hover:bg-[var(--bg-interactive-hover)] transition"
        >
          <span className="inline-flex items-center gap-2">
            <HelpCircle className="w-4 h-4 text-[var(--text-muted)]" />
            <span>Quick Usage Guide</span>
          </span>
          {showHelp ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showHelp && (
          <ol className="text-xs text-[var(--text-secondary)] space-y-1.5 pl-4 list-decimal leading-relaxed animate-fade-enter">
            <li>Choose Tap Roll Numbers (with a class roster) or Manual Entry (Quick Formatter with zero setup).</li>
            <li>In Tap mode, tap absent roll numbers once or switch to Tap: OD for On Duty students.</li>
            <li>Press and hold any roll tile to view student details without changing attendance.</li>
            <li>In Manual Entry, paste roll numbers or roll + name lists — Rollio auto-resolves names when a class is selected.</li>
            <li>Tap Generate Message / Review & Share, choose your format, and tap Share to WhatsApp or Copy Message.</li>
          </ol>
        )}
      </section>

      <AuthModal open={authOpen} onClose={() => setAuthOpen(false)} />
      <ClassFormModal open={createClassOpen} onClose={() => setCreateClassOpen(false)} />

      <ModalDialog
        open={signOutWarningCount !== null}
        onClose={() => setSignOutWarningCount(null)}
        title="Unsynchronized changes"
        subtitle={`You have ${signOutWarningCount ?? 0} changes waiting to upload to the cloud.`}
      >
        <div className="flex flex-wrap justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setSignOutWarningCount(null)}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium"
          >
            Stay Signed In
          </button>
          <button
            type="button"
            onClick={() => void handleSignOut(true)}
            className="min-h-[44px] px-4 rounded-xl bg-red-600 text-white text-sm font-semibold"
          >
            Sign Out Anyway
          </button>
        </div>
      </ModalDialog>
    </div>
  );
};
