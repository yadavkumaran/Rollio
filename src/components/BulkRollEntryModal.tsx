import React, { useMemo, useState } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { matchBulkRollNumbers } from '../domain/rollNumbers';
import type { AttendanceStatus, RosterStudent } from '../domain/types';

interface BulkRollEntryModalProps {
  open: boolean;
  onClose: () => void;
  roster: readonly RosterStudent[];
  onApply: (enrollmentIds: string[], targetStatus: AttendanceStatus) => void;
}

export const BulkRollEntryModal: React.FC<BulkRollEntryModalProps> = ({
  open,
  onClose,
  roster,
  onApply,
}) => {
  const [input, setInput] = useState('');
  const [targetStatus, setTargetStatus] = useState<'ABSENT' | 'ON_DUTY'>('ABSENT');

  const result = useMemo(() => {
    if (!input.trim()) return null;
    return matchBulkRollNumbers(input, roster);
  }, [input, roster]);

  const handleApply = () => {
    if (!result || result.matched.length === 0) return;
    onApply(
      result.matched.map((m) => m.enrollmentId),
      targetStatus,
    );
    setInput('');
    onClose();
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Bulk Roll Number Entry"
      subtitle="Enter short rolls, register numbers, or names (e.g. 4, 25AM012, L01, Abrnna)"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-subtle)]">
          <button
            type="button"
            onClick={() => setTargetStatus('ABSENT')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
              targetStatus === 'ABSENT'
                ? 'bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] shadow-xs'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            Mark as Absent
          </button>
          <button
            type="button"
            onClick={() => setTargetStatus('ON_DUTY')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
              targetStatus === 'ON_DUTY'
                ? 'bg-[var(--state-od-bg)] text-[var(--state-od-text)] shadow-xs'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            Mark as On Duty (OD)
          </button>
        </div>

        <div>
          <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Roll Numbers
          </label>
          <textarea
            rows={3}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            placeholder="4, 10, 14, 15, 23, 34, 35, 43, L01"
            className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm font-mono focus:outline-none focus:border-[var(--border-focus)]"
          />
        </div>

        {result && (
          <div className="space-y-2.5 text-xs">
            <div className="flex flex-wrap gap-2">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {result.matched.length} matched
              </span>
              {result.unmatched.length > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Unmatched: {result.unmatched.join(', ')}
                </span>
              )}
              {result.ambiguous.length > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--state-od-bg)] text-[var(--state-od-text)] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  Ambiguous: {result.ambiguous.join(', ')}
                </span>
              )}
              {result.duplicates.length > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--bg-subtle)] text-[var(--text-secondary)] font-medium">
                  Duplicate inputs: {result.duplicates.join(', ')}
                </span>
              )}
            </div>

            {result.matched.length > 0 && (
              <div className="max-h-32 overflow-y-auto rounded-xl border border-[var(--border-subtle)] p-2.5 bg-[var(--bg-app)] flex flex-wrap gap-1.5">
                {result.matched.map((s) => (
                  <span
                    key={s.enrollmentId}
                    className="px-2 py-0.5 rounded-md bg-[var(--bg-surface)] border border-[var(--border-subtle)] tabular-nums"
                  >
                    {s.rollNumber} {s.fullName}
                  </span>
                ))}
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-1">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!result || result.matched.length === 0}
            onClick={handleApply}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--rollio-forest)] text-white text-sm font-semibold disabled:opacity-50"
          >
            Apply ({result?.matched.length ?? 0})
          </button>
        </div>
      </div>
    </ModalDialog>
  );
};
