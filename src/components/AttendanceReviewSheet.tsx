import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  BookmarkCheck,
  Check,
  CheckCircle2,
  Copy,
  Edit3,
  MessageCircle,
} from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { formatAttendanceReport, type ReportStudentItem } from '../domain/formatter';
import { formatDisplayDateDDMMYYYY } from '../domain/date';
import { copyReportText, shareReportToWhatsApp } from '../utils/nativeShare';
import type {
  AttendanceSummary,
  OdPolicy,
  SemesterType,
  SessionType,
  TemplateStyle,
} from '../domain/types';

interface AttendanceReviewSheetProps {
  open: boolean;
  onClose: () => void;
  isStandalone: boolean;
  classNameLabel: string;
  semesterType: SemesterType;
  attendanceDate: string;
  sessionType: SessionType;
  dayOrder: number | null;
  odPolicy: OdPolicy;
  summary: AttendanceSummary;
  reportStudents: readonly ReportStudentItem[];
  countOnlyMode?: boolean;
  initialTemplate: TemplateStyle;
  onTemplateChange?: (template: TemplateStyle) => void;
  isSaved: boolean;
  saving: boolean;
  onSaveAttendance: (formattedMessage: string, templateUsed: TemplateStyle) => Promise<boolean>;
  onCopySuccess: () => void;
  onShareNotice?: (notice: string) => void;
}

const TEMPLATE_OPTIONS: { id: TemplateStyle; label: string }[] = [
  { id: 'college', label: 'College Format' },
  { id: 'professional', label: 'Professional' },
  { id: 'compact', label: 'Compact' },
];

export const AttendanceReviewSheet: React.FC<AttendanceReviewSheetProps> = ({
  open,
  onClose,
  isStandalone,
  classNameLabel,
  semesterType,
  attendanceDate,
  sessionType,
  dayOrder,
  odPolicy,
  summary,
  reportStudents,
  countOnlyMode = false,
  initialTemplate,
  onTemplateChange,
  isSaved,
  saving,
  onSaveAttendance,
  onCopySuccess,
  onShareNotice,
}) => {
  const [template, setTemplate] = useState<TemplateStyle>(initialTemplate);
  const [copied, setCopied] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [shareNote, setShareNote] = useState<string | null>(null);
  const actionLockRef = useRef(false);

  useEffect(() => {
    setTemplate(initialTemplate);
  }, [initialTemplate, open]);

  useEffect(() => {
    if (!open) {
      setActionError(null);
      setShareNote(null);
    }
  }, [open]);

  const absentees = useMemo(
    () => reportStudents.filter((s) => s.status === 'ABSENT'),
    [reportStudents],
  );
  const odStudents = useMemo(
    () => reportStudents.filter((s) => s.status === 'ON_DUTY'),
    [reportStudents],
  );

  const reportText = useMemo(
    () =>
      formatAttendanceReport(
        {
          className: classNameLabel,
          semesterLabel: `${semesterType} Sem`,
          attendanceDate,
          sessionType,
          dayOrder,
          odPolicy,
          students: reportStudents,
          countsOverride: isStandalone
            ? {
                onRoll: summary.onRoll,
                absentCount: summary.absent,
                odCount: summary.od,
                countOnly: countOnlyMode,
              }
            : undefined,
        },
        template,
      ),
    [
      classNameLabel,
      semesterType,
      attendanceDate,
      sessionType,
      dayOrder,
      odPolicy,
      reportStudents,
      isStandalone,
      summary.onRoll,
      summary.absent,
      summary.od,
      countOnlyMode,
      template,
    ],
  );

  const handleSelectTemplate = (next: TemplateStyle) => {
    setTemplate(next);
    onTemplateChange?.(next);
  };

  const ensureSaved = async (): Promise<boolean> => {
    setActionError(null);
    if (isSaved) return true;
    const ok = await onSaveAttendance(reportText, template);
    if (!ok) {
      setActionError('Unable to save attendance. Please check the entries and try again.');
    }
    return ok;
  };

  const triggerCopyFeedback = () => {
    setCopied(true);
    onCopySuccess();
    window.setTimeout(() => setCopied(false), 2000);
  };

  const handleSaveToRecords = async () => {
    if (actionLockRef.current || saving) return;
    actionLockRef.current = true;
    try {
      await ensureSaved();
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleCopyMessage = async () => {
    if (actionLockRef.current || saving) return;
    actionLockRef.current = true;
    try {
      const ok = await copyReportText(reportText);
      if (ok) triggerCopyFeedback();
      else setActionError('Could not access clipboard. Select the preview text to copy.');
    } finally {
      actionLockRef.current = false;
    }
  };

  const handleShareWhatsApp = async () => {
    if (actionLockRef.current || saving) return;
    actionLockRef.current = true;
    try {
      // Save roster-linked attendance transactionally before sharing
      if (!isStandalone && !isSaved) {
        const ok = await ensureSaved();
        if (!ok) return;
      }
    } finally {
      actionLockRef.current = false;
    }

    const res = await shareReportToWhatsApp({
      text: reportText,
      title: `${classNameLabel || 'Class'} Attendance (${formatDisplayDateDDMMYYYY(attendanceDate)} ${sessionType})`,
    });

    if (res.copied) {
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    }
    setShareNote(res.notice);
    onShareNotice?.(res.notice);
  };

  const displayTime = useMemo(
    () =>
      new Date().toLocaleTimeString([], {
        hour: '2-digit',
        minute: '2-digit',
      }),
    [open],
  );

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Message Preview"
      subtitle={`${classNameLabel || 'Quick Report'} • ${formatDisplayDateDDMMYYYY(attendanceDate)} (${sessionType})${
        dayOrder ? ` • Day Order ${dayOrder}` : ''
      }`}
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        {/* Summary Row */}
        <div className="grid grid-cols-4 gap-2 text-center">
          <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <div className="text-lg font-bold tabular-nums">{summary.onRoll}</div>
            <div className="text-[11px] text-[var(--text-secondary)]">On Roll</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--state-confirmed-bg)] border border-[var(--state-confirmed-border)] text-[var(--state-confirmed-text)]">
            <div className="text-lg font-bold tabular-nums">{summary.present}</div>
            <div className="text-[11px]">Present</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--state-absent-bg)] border border-[var(--state-absent-border)] text-[var(--state-absent-text)]">
            <div className="text-lg font-bold tabular-nums">{summary.absent}</div>
            <div className="text-[11px]">Absent</div>
          </div>
          <div className="p-2.5 rounded-xl bg-[var(--state-od-bg)] border border-[var(--state-od-border)] text-[var(--state-od-text)]">
            <div className="text-lg font-bold tabular-nums">{summary.od}</div>
            <div className="text-[11px]">OD</div>
          </div>
        </div>

        {summary.od > 0 && odPolicy === 'COUNT_AS_PRESENT' && (
          <p className="text-xs text-[var(--text-secondary)] text-center tabular-nums">
            Physical Present: <strong>{summary.present}</strong> • Academic Credit (incl. OD):{' '}
            <strong>{summary.creditedPresent}</strong> ({summary.attendancePercentage}%)
          </p>
        )}

        {/* Quick Verification Lists */}
        {!countOnlyMode && (
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 text-xs">
            <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
              <p className="font-semibold text-[var(--text-primary)] mb-0.5">
                Absentees ({absentees.length})
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {absentees.length === 0
                  ? 'Nil (Full attendance)'
                  : absentees
                      .map((s) => (s.studentName ? `${s.rollNumber} ${s.studentName}` : s.rollNumber))
                      .join(', ')}
              </p>
            </div>
            <div className="p-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
              <p className="font-semibold text-[var(--text-primary)] mb-0.5">
                On Duty ({odStudents.length})
              </p>
              <p className="text-[var(--text-secondary)] leading-relaxed">
                {odStudents.length === 0
                  ? 'Nil'
                  : odStudents
                      .map((s) => (s.studentName ? `${s.rollNumber} ${s.studentName}` : s.rollNumber))
                      .join(', ')}
              </p>
            </div>
          </div>
        )}

        {/* Template Selector & WhatsApp-Style Message Bubble Preview */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
              WhatsApp Preview
            </span>
            <span className="text-[11px] text-[var(--text-muted)]">
              {isStandalone ? 'Formatter preview' : 'Roster-verified'}
            </span>
          </div>

          <div className="grid grid-cols-3 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
            {TEMPLATE_OPTIONS.map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => handleSelectTemplate(opt.id)}
                className={`min-h-[38px] rounded-lg text-xs font-semibold transition ${
                  template === opt.id
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>

          {/* WhatsApp-style Bubble Canvas (No fake delivery ticks) */}
          <div className="rounded-2xl bg-[#EAE6DF] dark:bg-[#0B1410] p-3 sm:p-4 border border-[var(--border-subtle)]">
            <div className="ml-auto max-w-full rounded-2xl rounded-tr-sm bg-[#E1F7E9] dark:bg-[#143D2E] border border-[#C3E9D2] dark:border-[#245A45] px-3.5 py-2.5 shadow-[var(--shadow-xs)]">
              <pre
                data-testid="whatsapp-preview"
                className="text-xs font-sans whitespace-pre-wrap break-words max-h-60 overflow-y-auto leading-relaxed text-[#14201A] dark:text-[#EDF7F2] select-all"
              >
                {reportText}
              </pre>
              <div className="mt-1.5 flex items-center justify-end text-[10px] text-[#4C6658] dark:text-[#A4C4B4] tabular-nums">
                <span>Draft ready • {displayTime}</span>
              </div>
            </div>
          </div>
        </div>

        {actionError && (
          <div className="flex items-center gap-2 px-3 py-2.5 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] text-xs font-medium">
            <AlertCircle className="w-4 h-4 shrink-0" />
            <span>{actionError}</span>
          </div>
        )}

        {shareNote && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0 text-[var(--rollio-mint-text)]" />
            <span>{shareNote}</span>
          </div>
        )}

        {isSaved && (
          <div className="flex items-center gap-2 px-3 py-2 rounded-xl bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] text-xs font-medium">
            <CheckCircle2 className="w-4 h-4 shrink-0" />
            <span>
              {isStandalone
                ? 'Saved to personal reports. Individual student percentages unchanged.'
                : 'Attendance saved to Records. Ready to share.'}
            </span>
          </div>
        )}

        {/* Primary Share to WhatsApp + Secondary Copy / Save to Records / Edit */}
        <div className="space-y-2.5 pt-2 border-t border-[var(--border-subtle)]">
          <button
            type="button"
            disabled={saving}
            data-testid="save-and-share-btn"
            onClick={() => void handleShareWhatsApp()}
            className="w-full min-h-[48px] px-5 rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] text-white text-sm font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60 transition"
          >
            <MessageCircle className="w-4 h-4 text-[var(--rollio-mint)]" />
            <span>
              {saving
                ? 'Saving…'
                : !isStandalone && !isSaved
                  ? 'Save & Share to WhatsApp'
                  : 'Share to WhatsApp'}
            </span>
          </button>

          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-interactive-hover)]"
            >
              <Edit3 className="w-3.5 h-3.5" />
              <span>Edit</span>
            </button>

            <button
              type="button"
              disabled={saving}
              data-testid="copy-message-btn"
              onClick={() => void handleCopyMessage()}
              className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-interactive-hover)] disabled:opacity-50 transition"
            >
              {copied ? (
                <Check className="w-3.5 h-3.5 text-emerald-600" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
              <span>{copied ? 'Copied' : 'Copy Message'}</span>
            </button>

            <button
              type="button"
              disabled={saving || isSaved}
              data-testid="save-attendance-btn"
              onClick={() => void handleSaveToRecords()}
              className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold inline-flex items-center justify-center gap-1.5 hover:bg-[var(--bg-interactive-hover)] disabled:opacity-55 transition"
            >
              <BookmarkCheck className="w-3.5 h-3.5" />
              <span>{isSaved ? 'Saved' : 'Save to Records'}</span>
            </button>
          </div>
        </div>
      </div>
    </ModalDialog>
  );
};
