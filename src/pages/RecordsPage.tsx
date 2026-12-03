import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  Copy,
  Edit3,
  Eye,
  FileText,
  History,
  MoreVertical,
  Share2,
  Trash2,
  X,
} from 'lucide-react';
import { useRollio } from '../context/RollioContext';
import {
  deleteAttendanceSession,
  deleteStandaloneReport,
  listSessionsWithSummaries,
  listStandaloneReports,
  type SessionWithSummary,
} from '../data/repository';
import {
  formatDisplayDateDDMMYYYY,
  formatFriendlyDate,
  getCurrentDateInTimezone,
} from '../domain/date';
import { formatAttendanceReport } from '../domain/formatter';
import { copyReportText, shareReportToWhatsApp } from '../utils/nativeShare';
import type {
  SessionType,
  StandaloneAttendanceReport,
  TemplateStyle,
} from '../domain/types';
import { ModalDialog } from '../components/ModalDialog';

export const RecordsPage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const { ownerId, classes, preferences, triggerSync, showToast } = useRollio();

  const initialTab = searchParams.get('tab') === 'quick' ? 'quick' : 'roster';
  const [activeTab, setActiveTab] = useState<'roster' | 'quick'>(initialTab);

  const [classFilter, setClassFilter] = useState<string>('ALL');
  const [dateFilter, setDateFilter] = useState<string>('');
  const [sessionFilter, setSessionFilter] = useState<'ALL' | SessionType>('ALL');
  const [items, setItems] = useState<SessionWithSummary[]>([]);
  const [standaloneItems, setStandaloneItems] = useState<StandaloneAttendanceReport[]>([]);
  const [loading, setLoading] = useState(true);

  const [openMenuId, setOpenMenuId] = useState<string | null>(null);
  const [viewingItem, setViewingItem] = useState<SessionWithSummary | null>(null);
  const [viewingStandalone, setViewingStandalone] = useState<StandaloneAttendanceReport | null>(null);
  const [viewTemplate, setViewTemplate] = useState<TemplateStyle>(preferences.preferredTemplate);
  const [deletingItem, setDeletingItem] = useState<SessionWithSummary | null>(null);
  const [deletingStandalone, setDeletingStandalone] = useState<StandaloneAttendanceReport | null>(
    null,
  );

  const todayIso = getCurrentDateInTimezone(preferences.timezone);

  const loadRecords = useCallback(async () => {
    setLoading(true);
    const [rosterList, standaloneList] = await Promise.all([
      listSessionsWithSummaries(ownerId, {
        classId: classFilter,
        attendanceDate: dateFilter || undefined,
        sessionType: sessionFilter,
      }),
      listStandaloneReports(ownerId, {
        attendanceDate: dateFilter || undefined,
        sessionType: sessionFilter,
      }),
    ]);
    setItems(rosterList);
    setStandaloneItems(standaloneList);
    setLoading(false);

    const requestedSessionId = searchParams.get('sessionId');
    if (requestedSessionId) {
      const match = rosterList.find((item) => item.session.id === requestedSessionId);
      if (match) {
        setActiveTab('roster');
        setViewingItem(match);
        setSearchParams({}, { replace: true });
      }
    }

    const requestedReportId = searchParams.get('reportId');
    if (requestedReportId) {
      const match = standaloneList.find((r) => r.id === requestedReportId);
      if (match) {
        setActiveTab('quick');
        setViewingStandalone(match);
        setSearchParams({}, { replace: true });
      }
    }
  }, [ownerId, classFilter, dateFilter, sessionFilter, searchParams, setSearchParams]);

  useEffect(() => {
    void loadRecords();
  }, [loadRecords]);

  // Close overflow menu on outside click or Escape
  useEffect(() => {
    if (!openMenuId) return;
    const close = () => setOpenMenuId(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close();
    };
    window.addEventListener('click', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('click', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [openMenuId]);

  const groupedByDate = useMemo(() => {
    const groups = new Map<string, SessionWithSummary[]>();
    for (const item of items) {
      const arr = groups.get(item.session.attendanceDate) ?? [];
      arr.push(item);
      groups.set(item.session.attendanceDate, arr);
    }
    return Array.from(groups.entries());
  }, [items]);

  const groupedStandaloneByDate = useMemo(() => {
    const groups = new Map<string, StandaloneAttendanceReport[]>();
    for (const r of standaloneItems) {
      const arr = groups.get(r.attendanceDate) ?? [];
      arr.push(r);
      groups.set(r.attendanceDate, arr);
    }
    return Array.from(groups.entries());
  }, [standaloneItems]);

  const buildRosterReport = (item: SessionWithSummary, template: TemplateStyle) =>
    formatAttendanceReport(
      {
        className: item.session.classNameSnapshot,
        semesterLabel: item.session.semesterSnapshot,
        attendanceDate: item.session.attendanceDate,
        sessionType: item.session.sessionType,
        dayOrder: item.session.dayOrder,
        odPolicy: item.session.odPolicySnapshot,
        students: item.records.map((r) => ({
          rollNumber: r.rollNumberSnapshot,
          studentName: r.studentNameSnapshot,
          status: r.attendanceStatus,
        })),
      },
      template,
    );

  const buildStandaloneReportText = (
    item: StandaloneAttendanceReport,
    template: TemplateStyle,
  ) =>
    formatAttendanceReport(
      {
        className: item.className,
        semesterLabel: item.semesterLabel,
        attendanceDate: item.attendanceDate,
        sessionType: item.sessionType,
        dayOrder: item.dayOrder,
        odPolicy: item.odPolicy,
        students: [
          ...item.absentees.map((s) => ({ ...s, status: 'ABSENT' as const })),
          ...item.odStudents.map((s) => ({ ...s, status: 'ON_DUTY' as const })),
        ],
        countsOverride: {
          onRoll: item.totalOnRoll,
          absentCount: item.absentCount,
          odCount: item.odCount,
          countOnly: item.countOnlyMode,
        },
      },
      template,
    );

  const handleCopyText = async (text: string) => {
    const ok = await copyReportText(text);
    showToast({
      message: ok ? 'Report copied to clipboard.' : 'Unable to copy to clipboard.',
      tone: ok ? 'success' : 'danger',
    });
  };

  const handleShareText = async (title: string, text: string) => {
    const res = await shareReportToWhatsApp({ title, text });
    showToast({ message: res.notice });
  };

  const handleDeleteRoster = async () => {
    if (!deletingItem) return;
    await deleteAttendanceSession(ownerId, deletingItem.session.id);
    setDeletingItem(null);
    await loadRecords();
    void triggerSync();
    showToast({ message: 'Attendance record deleted.' });
  };

  const handleDeleteStandalone = async () => {
    if (!deletingStandalone) return;
    await deleteStandaloneReport(ownerId, deletingStandalone.id);
    setDeletingStandalone(null);
    await loadRecords();
    showToast({ message: 'Quick report removed from personal history.' });
  };

  return (
    <div className="space-y-4">
      <header>
        <h1 className="text-xl sm:text-2xl font-bold tracking-tight">Attendance Records</h1>
        <p className="text-xs text-[var(--text-secondary)] mt-0.5">
          View, edit, or reshare saved attendance reports
        </p>
      </header>

      {/* Separate Roster-Linked Records vs Standalone Personal Quick Reports */}
      <div
        role="tablist"
        aria-label="Record type"
        className="grid grid-cols-2 p-1 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'roster'}
          data-testid="records-tab-roster"
          onClick={() => setActiveTab('roster')}
          className={`min-h-[40px] rounded-xl text-xs font-bold transition ${
            activeTab === 'roster'
              ? 'bg-[var(--rollio-forest)] text-white shadow-xs'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          Class Sessions ({items.length})
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'quick'}
          data-testid="records-tab-quick"
          onClick={() => setActiveTab('quick')}
          className={`min-h-[40px] rounded-xl text-xs font-bold transition ${
            activeTab === 'quick'
              ? 'bg-[var(--rollio-forest)] text-white shadow-xs'
              : 'text-[var(--text-secondary)]'
          }`}
        >
          Quick Reports ({standaloneItems.length})
        </button>
      </div>

      {/* Filters */}
      <section className="grid grid-cols-1 sm:grid-cols-3 gap-2 p-3 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
        {activeTab === 'roster' && (
          <select
            aria-label="Filter by class"
            value={classFilter}
            onChange={(e) => setClassFilter(e.target.value)}
            className="min-h-[42px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-medium"
          >
            <option value="ALL">All Classes</option>
            {classes.map((c) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        )}

        <div className="relative flex items-center">
          <input
            type="date"
            aria-label="Filter by date"
            value={dateFilter}
            onChange={(e) => setDateFilter(e.target.value)}
            className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-medium tabular-nums"
          />
          {dateFilter && (
            <button
              type="button"
              aria-label="Clear date filter"
              onClick={() => setDateFilter('')}
              className="absolute right-8 p-1 text-[var(--text-muted)]"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          )}
        </div>

        <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
          {(['ALL', 'FN', 'AN'] as const).map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => setSessionFilter(s)}
              className={`min-h-[34px] rounded-lg text-xs font-semibold transition ${
                sessionFilter === s
                  ? 'bg-[var(--rollio-forest)] text-white'
                  : 'text-[var(--text-secondary)]'
              }`}
            >
              {s === 'ALL' ? 'All' : s}
            </button>
          ))}
        </div>
      </section>

      {/* Tab Content */}
      {loading ? (
        <div className="p-8 text-center text-sm text-[var(--text-secondary)]">Loading records…</div>
      ) : activeTab === 'roster' ? (
        groupedByDate.length === 0 ? (
          <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-8 text-center space-y-3">
            <History className="w-9 h-9 mx-auto text-[var(--text-muted)]" />
            <div className="space-y-1 max-w-sm mx-auto">
              <h2 className="text-base font-semibold">No class attendance sessions</h2>
              <p className="text-xs text-[var(--text-secondary)]">
                Saved roster attendance sessions appear here grouped by date.
              </p>
            </div>
            <button
              type="button"
              onClick={() => navigate('/attendance?mode=tap')}
              className="min-h-[44px] px-5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold"
            >
              Mark Attendance
            </button>
          </div>
        ) : (
          <div className="space-y-5">
            {groupedByDate.map(([dateStr, daySessions]) => (
              <section key={dateStr} className="space-y-2">
                <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] px-1">
                  {dateStr === todayIso
                    ? `Today — ${formatFriendlyDate(dateStr)}`
                    : formatFriendlyDate(dateStr)}
                </h2>
                <div className="space-y-2.5">
                  {daySessions.map((item) => {
                    const { session, summary } = item;
                    const menuOpen = openMenuId === session.id;
                    return (
                      <div
                        key={session.id}
                        data-testid={`record-card-${session.id}`}
                        className="relative rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 shadow-[var(--shadow-xs)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-1 min-w-0">
                          <div className="flex items-center gap-2 flex-wrap">
                            <h3 className="text-base font-bold text-[var(--text-primary)]">
                              {session.classNameSnapshot}
                            </h3>
                            <span className="px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[11px] font-bold">
                              {session.sessionType}
                            </span>
                            {session.dayOrder && (
                              <span className="text-xs text-[var(--text-secondary)]">
                                Day {session.dayOrder}
                              </span>
                            )}
                          </div>

                          <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums pt-0.5">
                            <span className="text-[var(--state-confirmed-text)] font-semibold">
                              Present: {summary.present}
                            </span>
                            <span className="text-[var(--state-absent-text)] font-semibold">
                              Absent: {summary.absent}
                            </span>
                            <span className="text-[var(--state-od-text)] font-semibold">
                              OD: {summary.od}
                            </span>
                            <span className="text-[var(--text-secondary)] font-medium">
                              ({summary.attendancePercentage}%)
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <button
                            type="button"
                            onClick={() => {
                              setViewTemplate(preferences.preferredTemplate);
                              setViewingItem(item);
                            }}
                            aria-label="View record"
                            className="min-h-[42px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--bg-interactive-hover)]"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>View</span>
                          </button>

                          <button
                            type="button"
                            onClick={() =>
                              void handleShareText(
                                `${session.classNameSnapshot} (${formatDisplayDateDDMMYYYY(session.attendanceDate)} ${session.sessionType})`,
                                buildRosterReport(item, preferences.preferredTemplate),
                              )
                            }
                            aria-label="Reshare report"
                            className="min-h-[42px] px-3.5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--rollio-forest-hover)]"
                          >
                            <Share2 className="w-3.5 h-3.5" />
                            <span>Share</span>
                          </button>

                          <div className="relative">
                            <button
                              type="button"
                              aria-label="More record actions"
                              aria-expanded={menuOpen}
                              onClick={(e) => {
                                e.stopPropagation();
                                setOpenMenuId((curr) => (curr === session.id ? null : session.id));
                              }}
                              className="min-w-[42px] min-h-[42px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-secondary)] inline-flex items-center justify-center hover:bg-[var(--bg-interactive-hover)]"
                            >
                              <MoreVertical className="w-4 h-4" />
                            </button>

                            {menuOpen && (
                              <div
                                role="menu"
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 mt-1.5 w-44 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shadow-[var(--shadow-md)] py-1 z-30 animate-fade-enter"
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    navigate(
                                      `/attendance?mode=tap&classId=${session.classId}&date=${session.attendanceDate}&session=${session.sessionType}&editSessionId=${session.id}`,
                                    );
                                  }}
                                  className="w-full min-h-[42px] px-3.5 text-left text-xs font-medium flex items-center gap-2 hover:bg-[var(--bg-interactive-hover)]"
                                >
                                  <Edit3 className="w-3.5 h-3.5" />
                                  <span>Edit Attendance</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    void handleCopyText(
                                      buildRosterReport(item, preferences.preferredTemplate),
                                    );
                                  }}
                                  className="w-full min-h-[42px] px-3.5 text-left text-xs font-medium flex items-center gap-2 hover:bg-[var(--bg-interactive-hover)]"
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                  <span>Copy Message</span>
                                </button>
                                <div className="my-1 border-t border-[var(--border-subtle)]" />
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setOpenMenuId(null);
                                    setDeletingItem(item);
                                  }}
                                  className="w-full min-h-[42px] px-3.5 text-left text-xs font-semibold text-[var(--state-absent-text)] flex items-center gap-2 hover:bg-[var(--state-absent-bg)]"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                  <span>Delete Record</span>
                                </button>
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            ))}
          </div>
        )
      ) : groupedStandaloneByDate.length === 0 ? (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-8 text-center space-y-3">
          <FileText className="w-9 h-9 mx-auto text-[var(--text-muted)]" />
          <div className="space-y-1 max-w-sm mx-auto">
            <h2 className="text-base font-semibold">No saved quick reports</h2>
            <p className="text-xs text-[var(--text-secondary)]">
              Standalone Quick Formatter reports you save appear here without affecting student percentages.
            </p>
          </div>
          <button
            type="button"
            onClick={() => navigate('/attendance?mode=manual')}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold"
          >
            Open Quick Formatter
          </button>
        </div>
      ) : (
        <div className="space-y-5">
          {groupedStandaloneByDate.map(([dateStr, list]) => (
            <section key={dateStr} className="space-y-2">
              <h2 className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] px-1">
                {dateStr === todayIso
                  ? `Today — ${formatFriendlyDate(dateStr)}`
                  : formatFriendlyDate(dateStr)}
              </h2>
              <div className="space-y-2.5">
                {list.map((report) => (
                  <div
                    key={report.id}
                    data-testid={`standalone-record-card-${report.id}`}
                    className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 shadow-[var(--shadow-xs)] flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="text-base font-bold text-[var(--text-primary)]">
                          {report.className}
                        </h3>
                        <span className="px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-[11px] font-bold">
                          {report.sessionType}
                        </span>
                        <span className="px-2 py-0.5 rounded-md bg-[var(--rollio-mint-soft)] text-[var(--rollio-mint-text)] text-[10px] font-semibold">
                          Quick Report
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-3 text-xs tabular-nums pt-0.5">
                        <span className="text-[var(--state-confirmed-text)] font-semibold">
                          Present: {report.presentCount}/{report.totalOnRoll}
                        </span>
                        <span className="text-[var(--state-absent-text)] font-semibold">
                          Absent: {report.absentCount}
                        </span>
                        <span className="text-[var(--state-od-text)] font-semibold">
                          OD: {report.odCount}
                        </span>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => {
                          setViewTemplate(report.templateUsed);
                          setViewingStandalone(report);
                        }}
                        className="min-h-[42px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Eye className="w-3.5 h-3.5" />
                        <span>View</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          void handleShareText(
                            `${report.className} (${formatDisplayDateDDMMYYYY(report.attendanceDate)} ${report.sessionType})`,
                            buildStandaloneReportText(report, report.templateUsed),
                          )
                        }
                        className="min-h-[42px] px-3.5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                      >
                        <Share2 className="w-3.5 h-3.5" />
                        <span>Share</span>
                      </button>
                      <button
                        type="button"
                        aria-label="Delete quick report"
                        onClick={() => setDeletingStandalone(report)}
                        className="min-w-[42px] min-h-[42px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--state-absent-text)] inline-flex items-center justify-center hover:bg-[var(--state-absent-bg)]"
                      >
                        <Trash2 className="w-4 h-4" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ))}
        </div>
      )}

      {/* View & Reshare Roster Session Modal */}
      <ModalDialog
        open={viewingItem !== null}
        onClose={() => setViewingItem(null)}
        title={viewingItem ? `${viewingItem.session.classNameSnapshot} Report` : 'Report'}
        subtitle={
          viewingItem
            ? `${formatDisplayDateDDMMYYYY(viewingItem.session.attendanceDate)} (${viewingItem.session.sessionType})`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {viewingItem && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
              {(['college', 'professional', 'compact'] as const).map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => setViewTemplate(tpl)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold capitalize transition ${
                    viewTemplate === tpl
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {tpl}
                </button>
              ))}
            </div>

            <pre className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs font-mono whitespace-pre-wrap break-words max-h-72 overflow-y-auto select-all">
              {buildRosterReport(viewingItem, viewTemplate)}
            </pre>

            <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  const s = viewingItem.session;
                  setViewingItem(null);
                  navigate(
                    `/attendance?mode=tap&classId=${s.classId}&date=${s.attendanceDate}&session=${s.sessionType}&editSessionId=${s.id}`,
                  );
                }}
                className="min-h-[44px] px-3.5 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Edit3 className="w-4 h-4" />
                <span>Edit</span>
              </button>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    void handleCopyText(buildRosterReport(viewingItem, viewTemplate))
                  }
                  className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Copy className="w-4 h-4" />
                  <span>Copy</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    void handleShareText(
                      `${viewingItem.session.classNameSnapshot} (${formatDisplayDateDDMMYYYY(viewingItem.session.attendanceDate)} ${viewingItem.session.sessionType})`,
                      buildRosterReport(viewingItem, viewTemplate),
                    )
                  }
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
                >
                  <Share2 className="w-4 h-4" />
                  <span>Share to WhatsApp</span>
                </button>
              </div>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* View & Reshare Standalone Quick Report Modal */}
      <ModalDialog
        open={viewingStandalone !== null}
        onClose={() => setViewingStandalone(null)}
        title={viewingStandalone ? `${viewingStandalone.className} Quick Report` : 'Quick Report'}
        subtitle={
          viewingStandalone
            ? `${formatDisplayDateDDMMYYYY(viewingStandalone.attendanceDate)} (${viewingStandalone.sessionType})`
            : undefined
        }
        maxWidthClass="max-w-xl"
      >
        {viewingStandalone && (
          <div className="space-y-4">
            <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
              {(['college', 'professional', 'compact'] as const).map((tpl) => (
                <button
                  key={tpl}
                  type="button"
                  onClick={() => setViewTemplate(tpl)}
                  className={`min-h-[38px] rounded-lg text-xs font-semibold capitalize transition ${
                    viewTemplate === tpl
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {tpl}
                </button>
              ))}
            </div>

            <pre className="p-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs font-mono whitespace-pre-wrap break-words max-h-72 overflow-y-auto select-all">
              {buildStandaloneReportText(viewingStandalone, viewTemplate)}
            </pre>

            <div className="flex justify-end gap-2 pt-1">
              <button
                type="button"
                onClick={() =>
                  void handleCopyText(buildStandaloneReportText(viewingStandalone, viewTemplate))
                }
                className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Copy className="w-4 h-4" />
                <span>Copy</span>
              </button>
              <button
                type="button"
                onClick={() =>
                  void handleShareText(
                    `${viewingStandalone.className} (${formatDisplayDateDDMMYYYY(viewingStandalone.attendanceDate)} ${viewingStandalone.sessionType})`,
                    buildStandaloneReportText(viewingStandalone, viewTemplate),
                  )
                }
                className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Share2 className="w-4 h-4" />
                <span>Share to WhatsApp</span>
              </button>
            </div>
          </div>
        )}
      </ModalDialog>

      {/* Delete Confirmation Modal (Roster Session) */}
      <ModalDialog
        open={deletingItem !== null}
        onClose={() => setDeletingItem(null)}
        title="Delete attendance record?"
        subtitle={
          deletingItem
            ? `This will permanently delete ${deletingItem.session.classNameSnapshot} (${formatDisplayDateDDMMYYYY(deletingItem.session.attendanceDate)} ${deletingItem.session.sessionType}).`
            : undefined
        }
      >
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setDeletingItem(null)}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleDeleteRoster()}
            className="min-h-[44px] px-5 rounded-xl bg-red-600 text-white text-sm font-semibold"
          >
            Delete Record
          </button>
        </div>
      </ModalDialog>

      {/* Delete Confirmation Modal (Standalone Report) */}
      <ModalDialog
        open={deletingStandalone !== null}
        onClose={() => setDeletingStandalone(null)}
        title="Delete quick report?"
        subtitle={
          deletingStandalone
            ? `Remove saved report for ${deletingStandalone.className} (${formatDisplayDateDDMMYYYY(deletingStandalone.attendanceDate)} ${deletingStandalone.sessionType})?`
            : undefined
        }
      >
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setDeletingStandalone(null)}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleDeleteStandalone()}
            className="min-h-[44px] px-5 rounded-xl bg-red-600 text-white text-sm font-semibold"
          >
            Delete Report
          </button>
        </div>
      </ModalDialog>
    </div>
  );
};
