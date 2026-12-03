import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  ClipboardPaste,
  Eraser,
  Plus,
  UserCheck,
  X,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { Clipboard } from '@capacitor/clipboard';
import { normalizeRollKey } from '../domain/rollNumbers';
import {
  parseManualAttendanceInput,
  type ManualValidationState,
} from '../domain/manualParser';
import type { RosterStudent } from '../domain/types';

interface ManualAttendancePanelProps {
  roster: readonly RosterStudent[];
  hasLinkedClass: boolean;
  totalOnRoll: number;
  onTotalOnRollChange: (value: number) => void;
  absentInput: string;
  onAbsentInputChange: (value: string) => void;
  odInput: string;
  onOdInputChange: (value: string) => void;
  countOnlyMode: boolean;
  onCountOnlyModeChange: (next: boolean) => void;
  countOnlyAbsent: number;
  onCountOnlyAbsentChange: (value: number) => void;
  countOnlyOd: number;
  onCountOnlyOdChange: (value: number) => void;
  validation: ManualValidationState;
  onRemoveEntry: (list: 'absent' | 'od', rollNumber: string) => void;
  onResolveOverlap: (rollNumber: string, keepIn: 'absent' | 'od') => void;
  onAppendRosterStudent: (list: 'absent' | 'od', student: RosterStudent) => void;
  onShowNotice: (message: string) => void;
}

async function readClipboardText(): Promise<string> {
  if (Capacitor.isNativePlatform()) {
    try {
      const res = await Clipboard.read();
      if (typeof res.value === 'string') return res.value;
    } catch {
      // Fallback below
    }
  }
  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    try {
      return await navigator.clipboard.readText();
    } catch {
      return '';
    }
  }
  return '';
}

function getLastSearchFragment(raw: string): string {
  const parts = raw.split(/[\n,;]+/);
  const last = (parts[parts.length - 1] ?? '').trim();
  if (!last) return '';
  const words = last.split(/\s+/);
  return words[words.length - 1] ?? '';
}

export const ManualAttendancePanel: React.FC<ManualAttendancePanelProps> = ({
  roster,
  hasLinkedClass,
  totalOnRoll,
  onTotalOnRollChange,
  absentInput,
  onAbsentInputChange,
  odInput,
  onOdInputChange,
  countOnlyMode,
  onCountOnlyModeChange,
  countOnlyAbsent,
  onCountOnlyAbsentChange,
  countOnlyOd,
  onCountOnlyOdChange,
  validation,
  onRemoveEntry,
  onResolveOverlap,
  onAppendRosterStudent,
  onShowNotice,
}) => {
  const [activeField, setActiveField] = useState<'absent' | 'od' | null>(null);

  const selectedKeys = useMemo(() => {
    const set = new Set<string>();
    for (const e of validation.absent.entries) set.add(normalizeRollKey(e.rollNumber));
    for (const e of validation.od.entries) set.add(normalizeRollKey(e.rollNumber));
    return set;
  }, [validation]);

  const absentSuggestions = useMemo(() => {
    if (!hasLinkedClass || roster.length === 0 || activeField !== 'absent') return [];
    const q = getLastSearchFragment(absentInput).toLowerCase();
    if (!q) return [];
    return roster
      .filter(
        (s) =>
          !selectedKeys.has(normalizeRollKey(s.rollNumber)) &&
          (s.rollNumber.toLowerCase().includes(q) ||
            s.fullName.toLowerCase().includes(q) ||
            (s.registerNumber ?? '').toLowerCase().includes(q)),
      )
      .slice(0, 6);
  }, [hasLinkedClass, roster, activeField, absentInput, selectedKeys]);

  const odSuggestions = useMemo(() => {
    if (!hasLinkedClass || roster.length === 0 || activeField !== 'od') return [];
    const q = getLastSearchFragment(odInput).toLowerCase();
    if (!q) return [];
    return roster
      .filter(
        (s) =>
          !selectedKeys.has(normalizeRollKey(s.rollNumber)) &&
          (s.rollNumber.toLowerCase().includes(q) ||
            s.fullName.toLowerCase().includes(q) ||
            (s.registerNumber ?? '').toLowerCase().includes(q)),
      )
      .slice(0, 6);
  }, [hasLinkedClass, roster, activeField, odInput, selectedKeys]);

  const handlePaste = async (target: 'absent' | 'od') => {
    const pasted = await readClipboardText();
    if (!pasted.trim()) {
      onShowNotice('Clipboard is empty or blocked — paste directly inside the box.');
      return;
    }
    const curr = target === 'absent' ? absentInput.trim() : odInput.trim();
    const combined = curr ? `${curr}\n${pasted.trim()}` : pasted.trim();
    if (target === 'absent') onAbsentInputChange(combined);
    else onOdInputChange(combined);
    onShowNotice(`Pasted into ${target === 'absent' ? 'Absentees' : 'On-Duty'}`);
  };

  const replaceCurrentFragmentWithStudent = (
    list: 'absent' | 'od',
    student: RosterStudent,
  ) => {
    const current = list === 'absent' ? absentInput : odInput;
    const { tokens } = parseManualAttendanceInput(current);
    const fragment = getLastSearchFragment(current);
    const matchesExistingStudent = roster.some(
      (r) =>
        normalizeRollKey(r.rollNumber) === normalizeRollKey(fragment) ||
        (r.registerNumber && normalizeRollKey(r.registerNumber) === normalizeRollKey(fragment)),
    );

    if (fragment && !matchesExistingStudent) {
      const parts = current
        .split(/[\n,;]+/)
        .map((p) => p.trim())
        .filter(Boolean);
      if (parts.length > 0) {
        const dropped = parts.slice(0, -1);
        dropped.push(student.rollNumber);
        const next = dropped.join(', ');
        if (list === 'absent') onAbsentInputChange(next);
        else onOdInputChange(next);
        return;
      }
      const lastToken = tokens[tokens.length - 1];
      if (lastToken) {
        const cleanedTokens = tokens.slice(0, -1).map((t) => t.rollNumber);
        cleanedTokens.push(student.rollNumber);
        const next = cleanedTokens.join(', ');
        if (list === 'absent') onAbsentInputChange(next);
        else onOdInputChange(next);
        return;
      }
    }
    onAppendRosterStudent(list, student);
  };

  return (
    <div className="space-y-3" data-testid="manual-entry-panel">
      {/* Standalone Mode Strength & Optional Count-Only Controls */}
      {!hasLinkedClass && (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3.5 space-y-3 shadow-[var(--shadow-xs)]">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <label
                htmlFor="manual-total-on-roll"
                className="text-xs font-semibold text-[var(--text-secondary)]"
              >
                Total on Roll
              </label>
              <input
                id="manual-total-on-roll"
                data-testid="manual-total-on-roll"
                type="number"
                min={1}
                max={999}
                inputMode="numeric"
                value={Number.isFinite(totalOnRoll) && totalOnRoll > 0 ? totalOnRoll : ''}
                onChange={(e) => {
                  const val = Number.parseInt(e.target.value, 10);
                  onTotalOnRollChange(Number.isNaN(val) ? 0 : val);
                }}
                className="w-24 min-h-[40px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm font-bold tabular-nums focus:outline-none focus:border-[var(--border-focus)]"
              />
            </div>

            <label className="inline-flex items-center gap-2 text-xs font-medium text-[var(--text-secondary)] cursor-pointer select-none min-h-[40px]">
              <input
                type="checkbox"
                data-testid="manual-count-only-toggle"
                checked={countOnlyMode}
                onChange={(e) => onCountOnlyModeChange(e.target.checked)}
                className="w-4 h-4 accent-[var(--rollio-forest)] rounded cursor-pointer"
              />
              <span>Count-only report</span>
            </label>
          </div>

          {countOnlyMode && (
            <div className="grid grid-cols-2 gap-3 pt-1 border-t border-[var(--border-subtle)]">
              <div>
                <label
                  htmlFor="count-only-absent"
                  className="block text-xs font-medium text-[var(--state-absent-text)] mb-1"
                >
                  Absent Count
                </label>
                <input
                  id="count-only-absent"
                  type="number"
                  min={0}
                  max={999}
                  inputMode="numeric"
                  value={countOnlyAbsent}
                  onChange={(e) =>
                    onCountOnlyAbsentChange(Math.max(0, Number.parseInt(e.target.value || '0', 10) || 0))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--state-absent-border)] bg-[var(--state-absent-bg)]/40 text-sm font-bold tabular-nums"
                />
              </div>
              <div>
                <label
                  htmlFor="count-only-od"
                  className="block text-xs font-medium text-[var(--state-od-text)] mb-1"
                >
                  OD Count
                </label>
                <input
                  id="count-only-od"
                  type="number"
                  min={0}
                  max={999}
                  inputMode="numeric"
                  value={countOnlyOd}
                  onChange={(e) =>
                    onCountOnlyOdChange(Math.max(0, Number.parseInt(e.target.value || '0', 10) || 0))
                  }
                  className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--state-od-border)] bg-[var(--state-od-bg)]/40 text-sm font-bold tabular-nums"
                />
              </div>
              <p className="col-span-2 text-[11px] text-[var(--text-muted)]">
                Count-only mode marks individual roll number lists as &quot;Not supplied&quot; when counts are above zero.
              </p>
            </div>
          )}
        </div>
      )}

      {/* Strength Validation Error */}
      {validation.strengthError && (
        <div
          role="alert"
          data-testid="manual-strength-error"
          className="p-3 rounded-2xl bg-[var(--state-absent-bg)] border border-[var(--state-absent-border)] text-[var(--state-absent-text)] text-xs font-semibold flex items-start gap-2"
        >
          <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
          <span>{validation.strengthError}</span>
        </div>
      )}

      {/* Absent & OD Overlap Conflict Resolution */}
      {validation.overlappingRolls.length > 0 && (
        <div
          role="alert"
          data-testid="manual-overlap-alert"
          className="p-3.5 rounded-2xl bg-[var(--state-absent-bg)] border border-[var(--state-absent-border)] text-[var(--state-absent-text)] space-y-2 text-xs"
        >
          <div className="flex items-start gap-2 font-semibold">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Same student listed in both Absentees and On-Duty:{' '}
              {validation.overlappingRolls.join(', ')}
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {validation.overlappingRolls.map((roll) => (
              <div key={roll} className="inline-flex items-center gap-1.5 bg-[var(--bg-surface)] px-2.5 py-1.5 rounded-xl border border-[var(--state-absent-border)]">
                <span className="font-bold text-[var(--text-primary)]">{roll}:</span>
                <button
                  type="button"
                  onClick={() => onResolveOverlap(roll, 'absent')}
                  className="px-2 py-1 rounded-lg bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] font-semibold"
                >
                  Keep Absent
                </button>
                <button
                  type="button"
                  onClick={() => onResolveOverlap(roll, 'od')}
                  className="px-2 py-1 rounded-lg bg-[var(--state-od-bg)] text-[var(--state-od-text)] font-semibold"
                >
                  Keep OD
                </button>
              </div>
            ))}
          </div>
        </div>
      )}

      {!countOnlyMode && (
        <div className="grid grid-cols-1 gap-3">
          {/* SECTION 1: ABSENTEES */}
          <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--state-absent-border)]/70 p-3.5 sm:p-4 space-y-2.5 shadow-[var(--shadow-xs)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <span className="w-2.5 h-2.5 rounded-full bg-[var(--state-absent-badge)]" aria-hidden="true" />
                <label
                  htmlFor="manual-absentees-input"
                  className="text-xs font-bold uppercase tracking-wider text-[var(--state-absent-text)]"
                >
                  ABSENTEES ({validation.summary.absent})
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handlePaste('absent')}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1 hover:bg-[var(--bg-interactive-hover)]"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Paste</span>
                </button>
                {absentInput && (
                  <button
                    type="button"
                    aria-label="Clear absentees"
                    onClick={() => onAbsentInputChange('')}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1 hover:bg-[var(--bg-interactive-hover)]"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>

            <textarea
              id="manual-absentees-input"
              data-testid="manual-absentees-input"
              rows={4}
              value={absentInput}
              onFocus={() => setActiveField('absent')}
              onChange={(e) => onAbsentInputChange(e.target.value)}
              placeholder={
                hasLinkedClass
                  ? 'Type or paste roll no, register no (25AM012), or name'
                  : 'Type or paste e.g.\n4, 10, 14, L01\nOR\n4 Sathya sri\n10 Raskshan'
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm leading-relaxed focus:outline-none focus:border-[var(--border-focus)]"
            />

            {/* Roster Autocomplete Suggestions */}
            {absentSuggestions.length > 0 && (
              <div
                data-testid="manual-absent-suggestions"
                className="flex flex-wrap gap-1.5 pt-0.5"
              >
                {absentSuggestions.map((s) => (
                  <button
                    key={s.enrollmentId}
                    type="button"
                    onClick={() => replaceCurrentFragmentWithStudent('absent', s)}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--rollio-mint-soft)] border border-[var(--border-subtle)] text-xs font-medium inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3 text-[var(--rollio-mint-text)]" />
                    <strong className="tabular-nums">{s.rollNumber}</strong>
                    <span className="truncate max-w-[140px]">{s.fullName}</span>
                  </button>
                ))}
              </div>
            )}

            {/* Resolved Absentee Chips */}
            {validation.absent.entries.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5" data-testid="manual-absent-chips">
                {validation.absent.entries.map((entry) => (
                  <span
                    key={entry.key}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-[var(--state-absent-bg)] border border-[var(--state-absent-border)] text-[var(--state-absent-text)] text-xs font-semibold"
                  >
                    <span className="tabular-nums">{entry.rollNumber}</span>
                    {entry.studentName && (
                      <span className="font-normal opacity-90">{entry.studentName}</span>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove absentee ${entry.rollNumber}`}
                      onClick={() => onRemoveEntry('absent', entry.rollNumber)}
                      className="p-0.5 rounded hover:bg-black/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {/* Inline Absent Validation Badges */}
            {(validation.absent.duplicates.length > 0 ||
              validation.absent.unknownInRoster.length > 0 ||
              validation.absent.ambiguousInRoster.length > 0 ||
              validation.absent.invalidTokens.length > 0) && (
              <div className="space-y-1.5 text-xs pt-0.5" data-testid="manual-absent-errors">
                {validation.absent.unknownInRoster.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Unknown in class roster:{' '}
                      <strong>{validation.absent.unknownInRoster.join(', ')}</strong>
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {validation.absent.unknownInRoster.map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => onRemoveEntry('absent', u)}
                          className="px-2 py-0.5 rounded bg-[var(--bg-surface)] font-semibold border border-[var(--state-absent-border)]"
                        >
                          Remove {u}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {validation.absent.ambiguousInRoster.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--state-od-bg)] text-[var(--state-od-text)]">
                    Ambiguous roll number (include leading zeros):{' '}
                    <strong>{validation.absent.ambiguousInRoster.join(', ')}</strong>
                  </div>
                )}
                {validation.absent.duplicates.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--state-od-bg)] text-[var(--state-od-text)]">
                    Duplicate entries detected in Absentees:{' '}
                    <strong>{validation.absent.duplicates.join(', ')}</strong>
                  </div>
                )}
                {validation.absent.invalidTokens.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)]">
                    Invalid roll token(s):{' '}
                    <strong>{validation.absent.invalidTokens.join(', ')}</strong>
                  </div>
                )}
              </div>
            )}
          </section>

          {/* SECTION 2: ON-DUTY STUDENTS */}
          <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--state-od-border)]/80 p-3.5 sm:p-4 space-y-2.5 shadow-[var(--shadow-xs)]">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <UserCheck className="w-4 h-4 text-[var(--state-od-badge)]" aria-hidden="true" />
                <label
                  htmlFor="manual-od-input"
                  className="text-xs font-bold uppercase tracking-wider text-[var(--state-od-text)]"
                >
                  ON-DUTY STUDENTS ({validation.summary.od})
                </label>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => void handlePaste('od')}
                  className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-primary)] inline-flex items-center gap-1 hover:bg-[var(--bg-interactive-hover)]"
                >
                  <ClipboardPaste className="w-3.5 h-3.5" />
                  <span>Paste</span>
                </button>
                {odInput && (
                  <button
                    type="button"
                    aria-label="Clear OD students"
                    onClick={() => onOdInputChange('')}
                    className="min-h-[36px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-xs font-semibold text-[var(--text-secondary)] inline-flex items-center gap-1 hover:bg-[var(--bg-interactive-hover)]"
                  >
                    <Eraser className="w-3.5 h-3.5" />
                    <span>Clear</span>
                  </button>
                )}
              </div>
            </div>

            <textarea
              id="manual-od-input"
              data-testid="manual-od-input"
              rows={3}
              value={odInput}
              onFocus={() => setActiveField('od')}
              onChange={(e) => onOdInputChange(e.target.value)}
              placeholder={
                hasLinkedClass
                  ? 'Type or paste OD roll numbers (leave blank if Nil)'
                  : 'Leave empty for Nil, or paste OD roll numbers / names'
              }
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm leading-relaxed focus:outline-none focus:border-[var(--border-focus)]"
            />

            {odSuggestions.length > 0 && (
              <div
                data-testid="manual-od-suggestions"
                className="flex flex-wrap gap-1.5 pt-0.5"
              >
                {odSuggestions.map((s) => (
                  <button
                    key={s.enrollmentId}
                    type="button"
                    onClick={() => replaceCurrentFragmentWithStudent('od', s)}
                    className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-subtle)] hover:bg-[var(--state-od-bg)] border border-[var(--border-subtle)] text-xs font-medium inline-flex items-center gap-1"
                  >
                    <Plus className="w-3 h-3 text-[var(--state-od-badge)]" />
                    <strong className="tabular-nums">{s.rollNumber}</strong>
                    <span className="truncate max-w-[140px]">{s.fullName}</span>
                  </button>
                ))}
              </div>
            )}

            {validation.od.entries.length > 0 && (
              <div className="flex flex-wrap gap-1.5 pt-0.5" data-testid="manual-od-chips">
                {validation.od.entries.map((entry) => (
                  <span
                    key={entry.key}
                    className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-lg bg-[var(--state-od-bg)] border border-[var(--state-od-border)] text-[var(--state-od-text)] text-xs font-semibold"
                  >
                    <span className="tabular-nums">{entry.rollNumber}</span>
                    {entry.studentName && (
                      <span className="font-normal opacity-90">{entry.studentName}</span>
                    )}
                    <button
                      type="button"
                      aria-label={`Remove OD ${entry.rollNumber}`}
                      onClick={() => onRemoveEntry('od', entry.rollNumber)}
                      className="p-0.5 rounded hover:bg-black/10"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </span>
                ))}
              </div>
            )}

            {(validation.od.duplicates.length > 0 ||
              validation.od.unknownInRoster.length > 0 ||
              validation.od.ambiguousInRoster.length > 0 ||
              validation.od.invalidTokens.length > 0) && (
              <div className="space-y-1.5 text-xs pt-0.5" data-testid="manual-od-errors">
                {validation.od.unknownInRoster.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] flex flex-wrap items-center justify-between gap-2">
                    <span>
                      Unknown in class roster:{' '}
                      <strong>{validation.od.unknownInRoster.join(', ')}</strong>
                    </span>
                    <div className="flex flex-wrap gap-1">
                      {validation.od.unknownInRoster.map((u) => (
                        <button
                          key={u}
                          type="button"
                          onClick={() => onRemoveEntry('od', u)}
                          className="px-2 py-0.5 rounded bg-[var(--bg-surface)] font-semibold border border-[var(--state-absent-border)]"
                        >
                          Remove {u}
                        </button>
                      ))}
                    </div>
                  </div>
                )}
                {validation.od.ambiguousInRoster.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--state-od-bg)] text-[var(--state-od-text)]">
                    Ambiguous roll number:{' '}
                    <strong>{validation.od.ambiguousInRoster.join(', ')}</strong>
                  </div>
                )}
                {validation.od.duplicates.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--state-od-bg)] text-[var(--state-od-text)]">
                    Duplicate entries detected in OD:{' '}
                    <strong>{validation.od.duplicates.join(', ')}</strong>
                  </div>
                )}
                {validation.od.invalidTokens.length > 0 && (
                  <div className="p-2.5 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)]">
                    Invalid roll token(s):{' '}
                    <strong>{validation.od.invalidTokens.join(', ')}</strong>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}
    </div>
  );
};
