import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  ArrowRight,
  Calendar,
  ChevronRight,
  Clock,
  CloudUpload,
  Download,
  FileText,
  Grid3X3,
  Plus,
  Smartphone,
  Sparkles,
  Trash2,
  Users,
  X,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { RollioWordmark } from '../components/BrandMark';
import { SyncStatusBadge } from '../components/SyncStatusBadge';
import { useRollio } from '../context/RollioContext';
import {
  formatDisplayDateDDMMYYYY,
  formatFriendlyDate,
  getCurrentDateInTimezone,
  suggestSessionType,
} from '../domain/date';
import {
  deleteDraft,
  deleteManualQuickDraft,
  getManualQuickDraft,
  listDrafts,
  listSessionsWithSummaries,
  listStandaloneReports,
  seedDemoClass,
  type SessionWithSummary,
} from '../data/repository';
import type {
  AttendanceDraft,
  ManualQuickDraft,
  StandaloneAttendanceReport,
} from '../domain/types';
import { ClassFormModal } from '../components/ClassFormModal';

interface UnifiedHomeReportItem {
  id: string;
  kind: 'roster' | 'standalone';
  title: string;
  attendanceDate: string;
  sessionType: 'FN' | 'AN';
  dayOrder: number | null;
  onRoll: number;
  present: number;
  absent: number;
  od: number;
  route: string;
}

export const HomePage: React.FC = () => {
  const navigate = useNavigate();
  const {
    ownerId,
    preferences,
    classes,
    classesLoaded,
    refreshClasses,
    localMigrationCounts,
    availableUpdate,
    dismissAvailableUpdate,
    migrateLocalRecords,
    showToast,
  } = useRollio();

  const [recentSessions, setRecentSessions] = useState<SessionWithSummary[]>([]);
  const [standaloneReports, setStandaloneReports] = useState<StandaloneAttendanceReport[]>([]);
  const [drafts, setDrafts] = useState<AttendanceDraft[]>([]);
  const [manualDraft, setManualDraft] = useState<ManualQuickDraft | null>(null);
  const [createClassOpen, setCreateClassOpen] = useState(false);
  const [migrating, setMigrating] = useState(false);
  const [seedingDemo, setSeedingDemo] = useState(false);

  const loadHomeData = useCallback(async () => {
    const [sessionsList, standaloneList, draftList, quickDraft] = await Promise.all([
      listSessionsWithSummaries(ownerId),
      listStandaloneReports(ownerId),
      listDrafts(ownerId),
      getManualQuickDraft(ownerId),
    ]);
    setRecentSessions(sessionsList);
    setStandaloneReports(standaloneList);
    setDrafts(draftList);
    setManualDraft(
      quickDraft &&
        (quickDraft.absentInput.trim().length > 0 ||
          quickDraft.odInput.trim().length > 0 ||
          quickDraft.countOnlyMode)
        ? quickDraft
        : null,
    );
  }, [ownerId]);

  useEffect(() => {
    void loadHomeData();
  }, [loadHomeData, classes]);

  const todayIso = getCurrentDateInTimezone(preferences.timezone);
  const friendlyDate = formatFriendlyDate(todayIso);

  const lastUsedClass =
    classes.find((c) => c.id === preferences.lastClassId) ??
    (classes.length === 1 ? classes[0] : undefined) ??
    classes[0];

  const todaySessionsByClass = useMemo(() => {
    const map = new Map<string, { fn?: SessionWithSummary; an?: SessionWithSummary }>();
    for (const item of recentSessions) {
      if (item.session.attendanceDate !== todayIso) continue;
      const entry = map.get(item.session.classId) ?? {};
      if (item.session.sessionType === 'FN') entry.fn = item;
      else entry.an = item;
      map.set(item.session.classId, entry);
    }
    return map;
  }, [recentSessions, todayIso]);

  const timeSuggestedSession = useMemo(
    () =>
      suggestSessionType(
        preferences.timezone,
        preferences.defaultSession,
        preferences.sessionTimings,
      ),
    [preferences],
  );

  const combinedReports = useMemo<UnifiedHomeReportItem[]>(() => {
    const items: UnifiedHomeReportItem[] = [];
    for (const s of recentSessions) {
      items.push({
        id: `roster:${s.session.id}`,
        kind: 'roster',
        title: s.session.classNameSnapshot,
        attendanceDate: s.session.attendanceDate,
        sessionType: s.session.sessionType,
        dayOrder: s.session.dayOrder,
        onRoll: s.summary.onRoll,
        present: s.summary.present,
        absent: s.summary.absent,
        od: s.summary.od,
        route: `/records?sessionId=${s.session.id}`,
      });
    }
    for (const r of standaloneReports) {
      items.push({
        id: `standalone:${r.id}`,
        kind: 'standalone',
        title: r.className,
        attendanceDate: r.attendanceDate,
        sessionType: r.sessionType,
        dayOrder: r.dayOrder,
        onRoll: r.totalOnRoll,
        present: r.presentCount,
        absent: r.absentCount,
        od: r.odCount,
        route: `/records?tab=quick&reportId=${r.id}`,
      });
    }
    return items.sort((a, b) => b.attendanceDate.localeCompare(a.attendanceDate));
  }, [recentSessions, standaloneReports]);

  const todaysReports = useMemo(
    () => combinedReports.filter((r) => r.attendanceDate === todayIso),
    [combinedReports, todayIso],
  );

  const handleTapModeClick = () => {
    if (!lastUsedClass) {
      setCreateClassOpen(true);
      return;
    }
    handleMarkClassClick(lastUsedClass.id);
  };

  const handleQuickFormatterClick = () => {
    navigate(`/attendance?mode=manual&date=${todayIso}&session=${timeSuggestedSession}`);
  };

  const handleMarkClassClick = (classId: string) => {
    const todayEntry = todaySessionsByClass.get(classId);
    if (todayEntry?.fn && todayEntry?.an) {
      const target = timeSuggestedSession === 'AN' ? todayEntry.an : todayEntry.fn;
      navigate(
        `/attendance?mode=tap&classId=${classId}&date=${todayIso}&session=${target.session.sessionType}&editSessionId=${target.session.id}`,
      );
      return;
    }
    const sess =
      todayEntry?.fn && !todayEntry?.an
        ? 'AN'
        : todayEntry?.an && !todayEntry?.fn
          ? 'FN'
          : timeSuggestedSession;
    navigate(`/attendance?mode=tap&classId=${classId}&date=${todayIso}&session=${sess}`);
  };

  const handleMigrateLocal = async () => {
    setMigrating(true);
    try {
      const res = await migrateLocalRecords();
      showToast({
        message: `Migrated ${res.migratedClasses} classes and ${res.migratedSessions} sessions.`,
        tone: 'success',
      });
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Migration failed.',
        tone: 'danger',
      });
    } finally {
      setMigrating(false);
    }
  };

  const handleLoadDemoClass = async () => {
    setSeedingDemo(true);
    try {
      const cls = await seedDemoClass(ownerId);
      await refreshClasses();
      showToast({
        message: `Added "${cls.name}" with 65 sample students.`,
        tone: 'success',
      });
    } finally {
      setSeedingDemo(false);
    }
  };

  const hasLocalMigration =
    localMigrationCounts.classes > 0 || localMigrationCounts.sessions > 0;

  const classMap = useMemo(() => new Map(classes.map((c) => [c.id, c])), [classes]);
  const topDraft = drafts[0] ?? null;
  const recentClassToday = lastUsedClass ? todaySessionsByClass.get(lastUsedClass.id) : undefined;

  return (
    <div className="space-y-4">
      {/* Compact Brand Header + Date + Unobtrusive Sync Status */}
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="md:hidden">
            <RollioWordmark size="sm" />
          </div>
          <span className="hidden md:inline-flex items-center gap-1.5 text-sm font-semibold text-[var(--text-primary)]">
            <Calendar className="w-4 h-4 text-[var(--text-muted)]" />
            <span>{friendlyDate}</span>
          </span>
        </div>
        <div className="flex items-center gap-2">
          <span className="md:hidden text-xs font-medium text-[var(--text-secondary)]">
            {friendlyDate}
          </span>
          <SyncStatusBadge compact />
        </div>
      </header>

      {/* Primary Formatter-First Action Section — Immediately visible above fold */}
      <section className="space-y-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
            Create attendance
          </h1>
          <span className="text-[11px] font-medium text-[var(--text-muted)]">
            Tap. Track. Share.
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          {/* Primary Action 1: Tap Roll Numbers */}
          <button
            type="button"
            data-testid="home-tap-mode-card"
            onClick={handleTapModeClick}
            className="text-left rounded-2xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] active:scale-[0.99] text-white p-4 shadow-[var(--shadow-sm)] transition flex items-start justify-between gap-3"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[var(--rollio-mint)] text-[#153D32] flex items-center justify-center">
                <Grid3X3 className="w-5 h-5" />
              </div>
              <div>
                <h2 className="text-base font-bold leading-snug">Tap Roll Numbers</h2>
                <p className="text-xs text-white/80 mt-0.5 leading-relaxed">
                  Select students from your class roster.
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--rollio-mint)] shrink-0 mt-1" />
          </button>

          {/* Primary Action 2: Quick Formatter */}
          <button
            type="button"
            data-testid="home-quick-formatter-card"
            onClick={handleQuickFormatterClick}
            className="text-left rounded-2xl bg-[var(--bg-surface)] hover:bg-[var(--bg-interactive-hover)] active:scale-[0.99] border-2 border-[var(--rollio-forest)]/25 text-[var(--text-primary)] p-4 shadow-[var(--shadow-xs)] transition flex items-start justify-between gap-3"
          >
            <div className="space-y-1.5 min-w-0">
              <div className="w-9 h-9 rounded-xl bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] flex items-center justify-center">
                <FileText className="w-5 h-5" />
              </div>
              <div>
                <div className="flex items-center gap-2 flex-wrap">
                  <h2 className="text-base font-bold leading-snug">Quick Formatter</h2>
                  <span className="px-1.5 py-0.5 rounded-md bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] text-[10px] font-bold">
                    Instant
                  </span>
                </div>
                <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                  Type or paste absent and OD student details.
                </p>
              </div>
            </div>
            <ArrowRight className="w-4 h-4 text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)] shrink-0 mt-1" />
          </button>
        </div>
      </section>

      {/* Non-intrusive Android/App Update Pill */}
      {availableUpdate?.status === 'update-available' &&
        !availableUpdate.dismissed &&
        availableUpdate.latest && (
          <div
            data-testid="home-update-banner"
            className="p-3 rounded-2xl bg-[var(--rollio-mint-soft)] border border-[var(--state-confirmed-border)] flex items-center justify-between gap-2.5"
          >
            <button
              type="button"
              onClick={() => navigate('/settings/update')}
              className="flex items-center gap-2.5 text-left min-w-0 flex-1"
            >
              <Download className="w-4 h-4 text-[var(--rollio-mint-text)] shrink-0" />
              <div className="min-w-0">
                <p className="text-xs font-bold text-[var(--text-primary)] truncate">
                  Rollio {availableUpdate.latest.version} is available
                </p>
                <p className="text-[11px] text-[var(--text-secondary)] truncate">
                  Tap to review release notes and update
                </p>
              </div>
            </button>
            <button
              type="button"
              aria-label="Dismiss update reminder"
              onClick={dismissAvailableUpdate}
              className="min-w-[36px] min-h-[36px] rounded-xl bg-[var(--bg-surface)]/80 text-[var(--text-secondary)] flex items-center justify-center shrink-0"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}

      {/* Explicit Local-to-Account Migration Prompt */}
      {hasLocalMigration && (
        <div className="p-3.5 rounded-2xl bg-[var(--rollio-mint-soft)] border border-[var(--state-confirmed-border)] flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <CloudUpload className="w-5 h-5 text-[var(--rollio-mint-text)] shrink-0 mt-0.5" />
            <div>
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                Local records on this device
              </p>
              <p className="text-xs text-[var(--text-secondary)]">
                Move {localMigrationCounts.classes} classes & {localMigrationCounts.sessions}{' '}
                sessions to your account without duplicates.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={migrating}
            onClick={() => void handleMigrateLocal()}
            className="min-h-[42px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold hover:opacity-95 transition shrink-0"
          >
            {migrating ? 'Migrating…' : 'Migrate to Account'}
          </button>
        </div>
      )}

      {/* Resume Unfinished Attendance (Roster Draft or Standalone Quick Formatter Draft) */}
      {(topDraft && classMap.has(topDraft.classId)) || manualDraft ? (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Resume unfinished attendance
          </h2>

          {topDraft && classMap.has(topDraft.classId) && (
            <div
              data-testid="unfinished-draft-card"
              className="rounded-2xl bg-[var(--state-od-bg)] border border-[var(--state-od-border)] p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <Clock className="w-4 h-4 text-[var(--state-od-text)] shrink-0" />
                <div className="text-xs text-[var(--state-od-text)] min-w-0">
                  <p className="font-bold text-sm truncate">
                    {classMap.get(topDraft.classId)?.name} ({topDraft.sessionType})
                  </p>
                  <p className="tabular-nums opacity-90">
                    {formatDisplayDateDDMMYYYY(topDraft.attendanceDate)} •{' '}
                    {Object.keys(topDraft.statusesByEnrollmentId).length} marked
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    await deleteDraft(
                      ownerId,
                      topDraft.classId,
                      topDraft.attendanceDate,
                      topDraft.sessionType,
                    );
                    await loadHomeData();
                    showToast({ message: 'Discarded unfinished draft.' });
                  }}
                  aria-label="Discard draft"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--bg-surface)]/80 text-[var(--state-od-text)] flex items-center justify-center hover:bg-[var(--bg-surface)]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() =>
                    navigate(
                      `/attendance?mode=tap&classId=${topDraft.classId}&date=${topDraft.attendanceDate}&session=${topDraft.sessionType}`,
                    )
                  }
                  className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Resume</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}

          {manualDraft && (
            <div
              data-testid="unfinished-manual-draft-card"
              className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--state-od-border)] p-3.5 flex items-center justify-between gap-3"
            >
              <div className="flex items-center gap-2.5 min-w-0">
                <FileText className="w-4 h-4 text-[var(--state-od-text)] shrink-0" />
                <div className="text-xs min-w-0">
                  <p className="font-bold text-sm text-[var(--text-primary)] truncate">
                    Quick Formatter: {manualDraft.className || 'Untitled Class'} ({manualDraft.sessionType})
                  </p>
                  <p className="text-[var(--text-secondary)] tabular-nums">
                    {formatDisplayDateDDMMYYYY(manualDraft.attendanceDate)} • On Roll {manualDraft.totalOnRoll}
                  </p>
                </div>
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  onClick={async () => {
                    await deleteManualQuickDraft(ownerId);
                    await loadHomeData();
                    showToast({ message: 'Cleared quick formatter draft.' });
                  }}
                  aria-label="Discard quick formatter draft"
                  className="min-w-[40px] min-h-[40px] rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)] flex items-center justify-center hover:bg-[var(--bg-interactive-hover)]"
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  onClick={() => navigate('/attendance?mode=manual')}
                  className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <span>Open</span>
                  <ArrowRight className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          )}
        </section>
      ) : null}

      {/* Recently Used Class Quick Bar */}
      {lastUsedClass && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Recently used class
          </h2>
          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 shadow-[var(--shadow-xs)]">
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3 className="text-base font-bold text-[var(--text-primary)] truncate">
                  {lastUsedClass.name}
                </h3>
                {recentClassToday?.fn && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] text-[10px] font-bold">
                    FN ✓
                  </span>
                )}
                {recentClassToday?.an && (
                  <span className="px-2 py-0.5 rounded-md bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] text-[10px] font-bold">
                    AN ✓
                  </span>
                )}
              </div>
              <p className="text-xs text-[var(--text-secondary)] tabular-nums mt-0.5">
                {lastUsedClass.semesterType} Sem • {lastUsedClass.studentCount} students on roll
              </p>
            </div>
            <div className="flex items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => handleMarkClassClick(lastUsedClass.id)}
                className="min-h-[42px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold hover:bg-[var(--rollio-forest-hover)] transition"
              >
                {recentClassToday?.fn && !recentClassToday?.an
                  ? 'Mark AN'
                  : recentClassToday?.fn && recentClassToday?.an
                    ? `Edit ${timeSuggestedSession}`
                    : 'Open Class'}
              </button>
              <button
                type="button"
                onClick={() => navigate(`/classes/${lastUsedClass.id}`)}
                className="min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs font-semibold hover:bg-[var(--bg-interactive-hover)] transition"
              >
                Roster
              </button>
            </div>
          </div>
        </section>
      )}

      {/* Today's Attendance Reports */}
      {todaysReports.length > 0 && (
        <section className="space-y-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            Today&apos;s attendance reports
          </h2>
          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
            {todaysReports.slice(0, 4).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.route)}
                className="w-full min-h-[50px] px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-interactive-hover)] transition"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {item.title}
                    </p>
                    <span className="px-1.5 py-0.5 rounded bg-[var(--bg-subtle)] text-[10px] font-bold">
                      {item.sessionType}
                    </span>
                    {item.kind === 'standalone' && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] text-[10px] font-semibold">
                        Quick Report
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    Present {item.present}/{item.onRoll}
                    {item.dayOrder ? ` • Day ${item.dayOrder}` : ''}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 text-xs tabular-nums shrink-0">
                  <span className="px-2 py-0.5 rounded-full bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] font-medium">
                    {item.absent} Abs
                  </span>
                  {item.od > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--state-od-bg)] text-[var(--state-od-text)] font-medium">
                      {item.od} OD
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {/* My Classes */}
      <section className="space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
            My Classes
          </h2>
          <button
            type="button"
            onClick={() => setCreateClassOpen(true)}
            className="min-h-[38px] px-3 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1 hover:bg-[var(--bg-interactive-hover)] transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>Add Class</span>
          </button>
        </div>

        {classesLoaded && classes.length === 0 ? (
          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-5 text-center space-y-3">
            <div className="w-10 h-10 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-secondary)] mx-auto flex items-center justify-center">
              <Users className="w-5 h-5" />
            </div>
            <div className="max-w-sm mx-auto space-y-1">
              <p className="text-sm font-semibold text-[var(--text-primary)]">
                No saved classes yet
              </p>
              <p className="text-xs text-[var(--text-secondary)] leading-relaxed">
                Use <strong>Quick Formatter</strong> right away without setup, or add a class for tap attendance.
              </p>
            </div>
            <div className="flex flex-col sm:flex-row items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setCreateClassOpen(true)}
                className="w-full sm:w-auto min-h-[44px] px-5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold hover:bg-[var(--rollio-forest-hover)] transition"
              >
                Create Class
              </button>
              <button
                type="button"
                disabled={seedingDemo}
                onClick={() => void handleLoadDemoClass()}
                className="w-full sm:w-auto min-h-[44px] px-4 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-interactive-hover)] transition"
              >
                <Sparkles className="w-3.5 h-3.5" />
                <span>{seedingDemo ? 'Loading Demo…' : 'Load Labeled Demo Class (65)'}</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2.5">
            {classes.map((cls) => {
              const todayEntry = todaySessionsByClass.get(cls.id);
              return (
                <div
                  key={cls.id}
                  className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 flex flex-col justify-between gap-2.5 shadow-[var(--shadow-xs)]"
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <h3 className="text-sm font-bold text-[var(--text-primary)] truncate">
                          {cls.name}
                        </h3>
                        {cls.isDemo && (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-semibold bg-[var(--state-od-bg)] text-[var(--state-od-text)] shrink-0">
                            Demo
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-[var(--text-secondary)] mt-0.5 tabular-nums truncate">
                        {cls.semesterType} Sem • {cls.studentCount} students
                      </p>
                    </div>

                    {(todayEntry?.fn || todayEntry?.an) && (
                      <div className="flex items-center gap-1 shrink-0">
                        {todayEntry.fn && (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] text-[10px] font-bold">
                            FN ✓
                          </span>
                        )}
                        {todayEntry.an && (
                          <span className="px-2 py-0.5 rounded-md bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] text-[10px] font-bold">
                            AN ✓
                          </span>
                        )}
                      </div>
                    )}
                  </div>

                  <div className="flex items-center gap-2 pt-2 border-t border-[var(--border-subtle)]">
                    <button
                      type="button"
                      onClick={() => handleMarkClassClick(cls.id)}
                      className="flex-1 min-h-[40px] px-3 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold hover:bg-[var(--rollio-forest-hover)] transition"
                    >
                      Mark Attendance
                    </button>
                    <button
                      type="button"
                      onClick={() => navigate(`/classes/${cls.id}`)}
                      className="min-h-[40px] px-3 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs font-semibold hover:bg-[var(--bg-interactive-hover)] transition"
                    >
                      Roster
                    </button>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* Recent Records */}
      {combinedReports.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between">
            <h2 className="text-xs font-bold uppercase tracking-wider text-[var(--text-muted)]">
              Recent records
            </h2>
            <button
              type="button"
              onClick={() => navigate('/records')}
              className="min-h-[36px] px-2 text-xs font-semibold text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)] inline-flex items-center gap-1"
            >
              <span>View all</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>

          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
            {combinedReports.slice(0, 4).map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => navigate(item.route)}
                className="w-full min-h-[52px] px-4 py-2.5 flex items-center justify-between gap-3 text-left hover:bg-[var(--bg-interactive-hover)] transition"
              >
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {item.title}
                    </p>
                    {item.kind === 'standalone' && (
                      <span className="px-1.5 py-0.5 rounded bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] text-[10px] font-semibold">
                        Quick
                      </span>
                    )}
                  </div>
                  <p className="text-xs text-[var(--text-secondary)] tabular-nums">
                    {formatDisplayDateDDMMYYYY(item.attendanceDate)} ({item.sessionType})
                    {item.dayOrder ? ` • Day ${item.dayOrder}` : ''}
                  </p>
                </div>

                <div className="flex items-center gap-2 shrink-0 tabular-nums text-xs">
                  <span className="font-semibold text-[var(--text-primary)]">
                    {item.present}/{item.onRoll}
                  </span>
                  {item.absent > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] font-medium">
                      {item.absent} Abs
                    </span>
                  )}
                  {item.od > 0 && (
                    <span className="px-2 py-0.5 rounded-full bg-[var(--state-od-bg)] text-[var(--state-od-text)] font-medium">
                      {item.od} OD
                    </span>
                  )}
                  <ChevronRight className="w-4 h-4 text-[var(--text-muted)]" />
                </div>
              </button>
            ))}
          </div>
        </section>
      )}

      {!Capacitor.isNativePlatform() && (
        <div className="pt-1 flex justify-center">
          <button
            type="button"
            onClick={() => navigate('/download')}
            className="min-h-[40px] px-4 rounded-xl text-xs font-semibold text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)] inline-flex items-center gap-2 transition"
          >
            <Smartphone className="w-4 h-4 text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)]" />
            <span>Get Rollio Android App (.apk)</span>
          </button>
        </div>
      )}

      <ClassFormModal
        open={createClassOpen}
        onClose={() => setCreateClassOpen(false)}
        onSaved={(cls) => {
          navigate(`/classes/${cls.id}`);
        }}
      />
    </div>
  );
};
