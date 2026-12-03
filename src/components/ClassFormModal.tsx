import React, { useEffect, useState } from 'react';
import { ChevronDown, ChevronUp } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import { createClass, updateClass } from '../data/repository';
import { useRollio } from '../context/RollioContext';
import type { FacultyClass, SemesterType, SessionType } from '../domain/types';

interface ClassFormModalProps {
  open: boolean;
  onClose: () => void;
  editingClass?: FacultyClass | null;
  onSaved?: (cls: FacultyClass) => void;
}

export const ClassFormModal: React.FC<ClassFormModalProps> = ({
  open,
  onClose,
  editingClass = null,
  onSaved,
}) => {
  const { ownerId, refreshClasses, updatePrefs, showToast } = useRollio();
  const [name, setName] = useState('');
  const [semesterType, setSemesterType] = useState<SemesterType>('Even');
  const [showAdvanced, setShowAdvanced] = useState(false);

  const [department, setDepartment] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [yearOfStudy, setYearOfStudy] = useState(2);
  const [section, setSection] = useState('A');
  const [semesterNumber, setSemesterNumber] = useState(4);
  const [sessionTypes, setSessionTypes] = useState<SessionType[]>(['FN', 'AN']);
  const [dayOrderCycle, setDayOrderCycle] = useState(6);
  const [description, setDescription] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    if (editingClass) {
      setName(editingClass.name);
      setSemesterType(editingClass.semesterType);
      setDepartment(editingClass.department);
      setAcademicYear(editingClass.academicYear);
      setYearOfStudy(editingClass.yearOfStudy);
      setSection(editingClass.section);
      setSemesterNumber(editingClass.semesterNumber);
      setSessionTypes(editingClass.sessionTypes);
      setDayOrderCycle(editingClass.dayOrderCycle);
      setDescription(editingClass.description);
      setShowAdvanced(Boolean(editingClass.department || editingClass.description));
    } else {
      setName('');
      setSemesterType('Even');
      setDepartment('');
      setAcademicYear('2026-2027');
      setYearOfStudy(2);
      setSection('A');
      setSemesterNumber(4);
      setSessionTypes(['FN', 'AN']);
      setDayOrderCycle(6);
      setDescription('');
      setShowAdvanced(false);
    }
    setError(null);
  }, [open, editingClass]);

  const toggleSession = (session: SessionType) => {
    setSessionTypes((prev) => {
      if (prev.includes(session)) {
        return prev.length > 1 ? prev.filter((s) => s !== session) : prev;
      }
      return [...prev, session];
    });
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    if (!name.trim()) {
      setError('Class name is required.');
      return;
    }

    setSubmitting(true);
    try {
      const payload = {
        name,
        department,
        academicYear,
        yearOfStudy,
        section,
        semesterNumber,
        semesterType,
        sessionTypes,
        dayOrderCycle,
        description,
      };
      const saved = editingClass
        ? await updateClass(ownerId, editingClass.id, payload)
        : await createClass(ownerId, payload);

      if (!editingClass) {
        await updatePrefs({ lastClassId: saved.id });
      }
      await refreshClasses();
      showToast({
        message: editingClass ? `Updated ${saved.name}` : `Created ${saved.name}`,
        tone: 'success',
      });
      onSaved?.(saved);
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to save class.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title={editingClass ? 'Edit Class' : 'Create New Class'}
      subtitle={
        editingClass
          ? 'Update class details and session settings'
          : 'Enter a class name to start adding students'
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label
            htmlFor="class-name-input"
            className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
          >
            Class Name <span className="text-red-500">*</span>
          </label>
          <input
            id="class-name-input"
            type="text"
            required
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="e.g. II AIML"
            className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
          />
        </div>

        <div>
          <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
            Semester
          </span>
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-[var(--bg-subtle)]">
            {(['Odd', 'Even'] as const).map((type) => (
              <button
                key={type}
                type="button"
                onClick={() => setSemesterType(type)}
                className={`min-h-[40px] rounded-lg text-xs font-semibold transition ${
                  semesterType === type
                    ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {type} Sem
              </button>
            ))}
          </div>
        </div>

        <button
          type="button"
          aria-expanded={showAdvanced}
          onClick={() => setShowAdvanced((v) => !v)}
          className="w-full min-h-[42px] px-3.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs font-semibold text-[var(--text-secondary)] flex items-center justify-between hover:bg-[var(--bg-interactive-hover)] transition"
        >
          <span>Advanced Options (Department, Year, Cycle)</span>
          {showAdvanced ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>

        {showAdvanced && (
          <div className="space-y-3.5 pt-1 animate-fade-enter">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="class-dept-input"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Department
                </label>
                <input
                  id="class-dept-input"
                  type="text"
                  value={department}
                  onChange={(e) => setDepartment(e.target.value)}
                  placeholder="e.g. AIML / CSE"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
                />
              </div>
              <div>
                <label
                  htmlFor="class-year-input"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Academic Year
                </label>
                <input
                  id="class-year-input"
                  type="text"
                  value={academicYear}
                  onChange={(e) => setAcademicYear(e.target.value)}
                  placeholder="2026-2027"
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
                />
              </div>
            </div>

            <div className="grid grid-cols-3 gap-3">
              <div>
                <label
                  htmlFor="class-study-year"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Year
                </label>
                <select
                  id="class-study-year"
                  value={yearOfStudy}
                  onChange={(e) => setYearOfStudy(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
                >
                  {[1, 2, 3, 4, 5].map((y) => (
                    <option key={y} value={y}>
                      Year {y}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label
                  htmlFor="class-section"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Section
                </label>
                <input
                  id="class-section"
                  type="text"
                  value={section}
                  onChange={(e) => setSection(e.target.value)}
                  placeholder="A"
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
                />
              </div>
              <div>
                <label
                  htmlFor="class-sem-num"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Semester No.
                </label>
                <select
                  id="class-sem-num"
                  value={semesterNumber}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setSemesterNumber(n);
                    setSemesterType(n % 2 === 0 ? 'Even' : 'Odd');
                  }}
                  className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
                >
                  {[1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map((s) => (
                    <option key={s} value={s}>
                      Sem {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <span className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                  Sessions
                </span>
                <div className="grid grid-cols-2 gap-1.5">
                  {(['FN', 'AN'] as const).map((sess) => {
                    const active = sessionTypes.includes(sess);
                    return (
                      <button
                        key={sess}
                        type="button"
                        onClick={() => toggleSession(sess)}
                        className={`min-h-[44px] rounded-xl text-xs font-semibold border transition ${
                          active
                            ? 'bg-[var(--rollio-mint-soft)] border-[var(--state-confirmed-border)] text-[var(--rollio-mint-text)]'
                            : 'bg-[var(--bg-app)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
                        }`}
                      >
                        {sess}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <label
                  htmlFor="class-day-cycle"
                  className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
                >
                  Day-Order Cycle
                </label>
                <select
                  id="class-day-cycle"
                  value={dayOrderCycle}
                  onChange={(e) => setDayOrderCycle(Number(e.target.value))}
                  className="w-full min-h-[44px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
                >
                  {[5, 6, 7, 8, 10].map((d) => (
                    <option key={d} value={d}>
                      {d}-Day Order Cycle
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label
                htmlFor="class-desc"
                className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5"
              >
                Description (Optional)
              </label>
              <textarea
                id="class-desc"
                rows={2}
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Advisor notes or room number"
                className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
              />
            </div>
          </div>
        )}

        {error && (
          <p className="text-xs font-medium text-[var(--state-absent-text)] bg-[var(--state-absent-bg)] p-3 rounded-xl">
            {error}
          </p>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-secondary)] hover:bg-[var(--bg-interactive-hover)] transition"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={submitting}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] text-white text-sm font-semibold transition disabled:opacity-60"
          >
            {submitting
              ? 'Saving…'
              : editingClass
                ? 'Save Changes'
                : 'Create & Add Students'}
          </button>
        </div>
      </form>
    </ModalDialog>
  );
};
