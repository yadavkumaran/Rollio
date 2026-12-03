import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { X, CheckCircle2, XCircle, Briefcase, History } from 'lucide-react';
import type { AttendanceStatus, FacultyClass, OdPolicy, RosterStudent } from '../domain/types';
import { computeStudentStats } from '../domain/attendance';
import { getStudentAttendanceHistory, type StudentHistoryItem } from '../data/repository';
import { formatDisplayDateDDMMYYYY } from '../domain/date';
import { useRollio } from '../context/RollioContext';

interface StudentDetailsSheetProps {
  student: RosterStudent | null;
  classInfo: FacultyClass | null;
  currentStatus: AttendanceStatus;
  odPolicy: OdPolicy;
  onClose: () => void;
  onSetStatus: (enrollmentId: string, status: AttendanceStatus) => void;
}

function getInitials(name: string): string {
  const parts = name.trim().split(/\s+/).filter(Boolean);
  if (parts.length === 0) return '?';
  if (parts.length === 1) return (parts[0] ?? '').slice(0, 2).toUpperCase();
  return `${parts[0]?.[0] ?? ''}${parts[parts.length - 1]?.[0] ?? ''}`.toUpperCase();
}

export const StudentDetailsSheet: React.FC<StudentDetailsSheetProps> = ({
  student,
  classInfo,
  currentStatus,
  odPolicy,
  onClose,
  onSetStatus,
}) => {
  const { ownerId } = useRollio();
  const [history, setHistory] = useState<StudentHistoryItem[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const [dragY, setDragY] = useState(0);
  const dragStartRef = useRef<number | null>(null);
  const closeButtonRef = useRef<HTMLButtonElement | null>(null);
  const previousFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    if (!student || !classInfo) return;
    previousFocusRef.current = document.activeElement as HTMLElement | null;
    setDragY(0);
    setLoadingHistory(true);
    getStudentAttendanceHistory(ownerId, classInfo.id, student.enrollmentId)
      .then((items) => setHistory(items))
      .finally(() => setLoadingHistory(false));

    // Focus close button for accessible focus management
    const id = window.setTimeout(() => closeButtonRef.current?.focus(), 40);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => {
      window.clearTimeout(id);
      window.removeEventListener('keydown', onKey);
      previousFocusRef.current?.focus?.();
    };
  }, [ownerId, student, classInfo, onClose]);

  if (!student || !classInfo) return null;

  const stats = computeStudentStats(history);

  const handleTouchStart = (e: React.TouchEvent) => {
    dragStartRef.current = e.touches[0]?.clientY ?? null;
  };
  const handleTouchMove = (e: React.TouchEvent) => {
    if (dragStartRef.current === null) return;
    const currentY = e.touches[0]?.clientY ?? dragStartRef.current;
    const delta = Math.max(0, currentY - dragStartRef.current);
    setDragY(delta);
  };
  const handleTouchEnd = () => {
    if (dragY > 90) {
      onClose();
    } else {
      setDragY(0);
    }
    dragStartRef.current = null;
  };

  const statusBadge = {
    PRESENT: {
      label: 'Present',
      cls: 'bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] border-[var(--state-confirmed-border)]',
    },
    ABSENT: {
      label: 'Absent',
      cls: 'bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] border-[var(--state-absent-border)]',
    },
    ON_DUTY: {
      label: 'On Duty (OD)',
      cls: 'bg-[var(--state-od-bg)] text-[var(--state-od-text)] border-[var(--state-od-border)]',
    },
  }[currentStatus];

  return createPortal(
    <div
      role="dialog"
      aria-modal="true"
      aria-label={`Student details for ${student.fullName}`}
      data-testid="student-details-sheet"
      className="fixed inset-0 z-50 flex items-end md:items-center justify-center bg-black/45 animate-fade-enter"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        style={{
          transform: dragY > 0 ? `translateY(${dragY}px)` : undefined,
        }}
        className="w-full max-w-lg bg-[var(--bg-surface)] text-[var(--text-primary)] rounded-t-3xl md:rounded-2xl border border-[var(--border-subtle)] shadow-[var(--shadow-sheet)] max-h-[88dvh] flex flex-col animate-sheet-enter pb-safe"
      >
        {/* Drag handle on mobile */}
        <div className="md:hidden flex justify-center pt-2.5 pb-1">
          <div className="w-10 h-1 rounded-full bg-[var(--border-strong)]" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 flex items-start justify-between gap-3 border-b border-[var(--border-subtle)]">
          <div className="flex items-center gap-3.5 min-w-0">
            {student.photoDataUrl ? (
              <img
                src={student.photoDataUrl}
                alt={student.fullName}
                className="w-12 h-12 rounded-2xl object-cover shrink-0 border border-[var(--border-subtle)]"
              />
            ) : (
              <div className="w-12 h-12 rounded-2xl bg-[var(--rollio-forest)] text-[var(--rollio-mint)] font-bold text-base flex items-center justify-center shrink-0">
                {getInitials(student.fullName)}
              </div>
            )}
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <span className="px-2 py-0.5 rounded-md bg-[var(--bg-subtle)] text-xs font-bold tabular-nums">
                  Roll Number: {student.rollNumber}
                </span>
                <span className={`px-2 py-0.5 rounded-full border text-[11px] font-semibold ${statusBadge.cls}`}>
                  {statusBadge.label}
                </span>
              </div>
              <h2 className="text-lg font-bold tracking-tight mt-1 truncate">
                {student.fullName}
              </h2>
              <p className="text-xs text-[var(--text-secondary)] truncate">
                {classInfo.name}
              </p>
              {student.registerNumber && (
                <p className="text-xs font-medium text-[var(--text-secondary)] tabular-nums mt-0.5">
                  Register Number: {student.registerNumber}
                </p>
              )}
            </div>
          </div>

          <button
            ref={closeButtonRef}
            type="button"
            onClick={onClose}
            aria-label="Close student details"
            className="min-w-[44px] min-h-[44px] -mr-2 -mt-1 flex items-center justify-center rounded-xl text-[var(--text-secondary)] hover:bg-[var(--bg-interactive-hover)] transition"
          >
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-5 overflow-y-auto">
          {/* Quick Status Actions */}
          <div>
            <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)] mb-2">
              Current Session Action
            </p>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => {
                  onSetStatus(student.enrollmentId, 'PRESENT');
                  onClose();
                }}
                className={`min-h-[46px] px-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  currentStatus === 'PRESENT'
                    ? 'bg-[var(--state-confirmed-bg)] border-[var(--state-confirmed-border)] text-[var(--state-confirmed-text)]'
                    : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)]'
                }`}
              >
                <CheckCircle2 className="w-4 h-4 shrink-0" />
                <span>Present</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetStatus(student.enrollmentId, 'ABSENT');
                  onClose();
                }}
                className={`min-h-[46px] px-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  currentStatus === 'ABSENT'
                    ? 'bg-[var(--state-absent-bg)] border-[var(--state-absent-border)] text-[var(--state-absent-text)]'
                    : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)]'
                }`}
              >
                <XCircle className="w-4 h-4 shrink-0" />
                <span>Absent</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  onSetStatus(student.enrollmentId, 'ON_DUTY');
                  onClose();
                }}
                className={`min-h-[46px] px-2 rounded-xl border text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
                  currentStatus === 'ON_DUTY'
                    ? 'bg-[var(--state-od-bg)] border-[var(--state-od-border)] text-[var(--state-od-text)]'
                    : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-primary)] hover:bg-[var(--bg-interactive-hover)]'
                }`}
              >
                <Briefcase className="w-4 h-4 shrink-0" />
                <span>Mark OD</span>
              </button>
            </div>
          </div>

          {/* Saved Attendance Stats */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between">
              <p className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
                Saved Attendance Record
              </p>
              {stats.percentage !== null && (
                <span className="text-xs font-bold tabular-nums text-[var(--rollio-forest)] dark:text-[var(--rollio-mint)]">
                  {stats.percentage}% overall
                </span>
              )}
            </div>

            {loadingHistory ? (
              <div className="p-4 rounded-xl bg-[var(--bg-app)] text-xs text-[var(--text-secondary)] text-center">
                Loading attendance history…
              </div>
            ) : stats.totalSessions === 0 ? (
              <div className="p-4 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-center space-y-1">
                <History className="w-5 h-5 mx-auto text-[var(--text-muted)]" />
                <p className="text-xs font-medium text-[var(--text-primary)]">
                  No saved attendance sessions yet
                </p>
                <p className="text-[11px] text-[var(--text-secondary)]">
                  Counts and attendance percentage will appear after you save sessions for this class.
                </p>
              </div>
            ) : (
              <>
                <div className="grid grid-cols-4 gap-2 text-center">
                  <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
                    <div className="text-base font-bold tabular-nums">{stats.totalSessions}</div>
                    <div className="text-[11px] text-[var(--text-secondary)]">Sessions</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--state-confirmed-bg)] border border-[var(--state-confirmed-border)] text-[var(--state-confirmed-text)]">
                    <div className="text-base font-bold tabular-nums">{stats.presentCount}</div>
                    <div className="text-[11px]">Present</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--state-absent-bg)] border border-[var(--state-absent-border)] text-[var(--state-absent-text)]">
                    <div className="text-base font-bold tabular-nums">{stats.absentCount}</div>
                    <div className="text-[11px]">Absent</div>
                  </div>
                  <div className="p-2.5 rounded-xl bg-[var(--state-od-bg)] border border-[var(--state-od-border)] text-[var(--state-od-text)]">
                    <div className="text-base font-bold tabular-nums">{stats.odCount}</div>
                    <div className="text-[11px]">OD</div>
                  </div>
                </div>

                <p className="text-[11px] text-[var(--text-muted)]">
                  Current OD policy:{' '}
                  {odPolicy === 'COUNT_AS_PRESENT'
                    ? 'OD counted toward attendance credit'
                    : 'OD excluded from credit'}
                </p>

                <div className="max-h-40 overflow-y-auto rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)]">
                  {history.slice(0, 10).map((item) => (
                    <div
                      key={item.sessionId}
                      className="px-3 py-2 flex items-center justify-between text-xs"
                    >
                      <span className="tabular-nums text-[var(--text-primary)] font-medium">
                        {formatDisplayDateDDMMYYYY(item.attendanceDate)} ({item.sessionType})
                      </span>
                      <span
                        className={`px-2 py-0.5 rounded-full text-[11px] font-semibold ${
                          item.status === 'ABSENT'
                            ? 'bg-[var(--state-absent-bg)] text-[var(--state-absent-text)]'
                            : item.status === 'ON_DUTY'
                              ? 'bg-[var(--state-od-bg)] text-[var(--state-od-text)]'
                              : 'bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)]'
                        }`}
                      >
                        {item.status === 'ON_DUTY'
                          ? 'OD'
                          : item.status === 'ABSENT'
                            ? 'Absent'
                            : 'Present'}
                      </span>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
};
