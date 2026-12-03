import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import {
  AlertTriangle,
  ArrowLeft,
  CalendarDays,
  Copy,
  Edit3,
  Archive,
  Plus,
  Search,
  Upload,
  UserPlus,
  RotateCcw,
} from 'lucide-react';
import {
  addStudentToClass,
  archiveClass,
  archiveEnrollment,
  duplicateClassConfig,
  getClassById,
  listRoster,
  restoreEnrollment,
  updateRosterStudent,
} from '../data/repository';
import { useRollio } from '../context/RollioContext';
import { extractRollNumberFromRegister } from '../domain/rollNumbers';
import type { FacultyClass, RosterStudent } from '../domain/types';
import { ClassFormModal } from '../components/ClassFormModal';
import { StudentImportModal } from '../components/StudentImportModal';
import { AcademicCalendarModal } from '../components/AcademicCalendarModal';
import { ModalDialog } from '../components/ModalDialog';

export const ClassDetailPage: React.FC = () => {
  const { classId } = useParams<{ classId: string }>();
  const navigate = useNavigate();
  const { ownerId, refreshClasses, rollMigrationConflicts, showToast } = useRollio();

  const [classInfo, setClassInfo] = useState<FacultyClass | null>(null);
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [showArchived, setShowArchived] = useState(false);
  const [search, setSearch] = useState('');
  const [loading, setLoading] = useState(true);

  const [editClassOpen, setEditClassOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [calendarOpen, setCalendarOpen] = useState(false);

  const [studentModalOpen, setStudentModalOpen] = useState(false);
  const [editingStudent, setEditingStudent] = useState<RosterStudent | null>(null);
  const [rollNumber, setRollNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [registerNumber, setRegisterNumber] = useState('');
  const [studentError, setStudentError] = useState<string | null>(null);

  const [confirmArchiveClass, setConfirmArchiveClass] = useState(false);

  const loadData = useCallback(async () => {
    if (!classId) return;
    setLoading(true);
    const [cls, list] = await Promise.all([
      getClassById(ownerId, classId),
      listRoster(ownerId, classId, showArchived),
    ]);
    setClassInfo(cls);
    setRoster(list);
    setLoading(false);
  }, [ownerId, classId, showArchived]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const activeRoster = useMemo(() => roster.filter((r) => r.leftAt === null), [roster]);
  const filteredRoster = useMemo(() => {
    const q = search.trim().toLowerCase();
    if (!q) return roster;
    return roster.filter(
      (s) =>
        s.rollNumber.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        (s.registerNumber ?? '').toLowerCase().includes(q),
    );
  }, [roster, search]);

  const openAddStudent = () => {
    setEditingStudent(null);
    setRollNumber('');
    setFullName('');
    setRegisterNumber('');
    setStudentError(null);
    setStudentModalOpen(true);
  };

  const openEditStudent = (student: RosterStudent) => {
    setEditingStudent(student);
    setRollNumber(student.rollNumber);
    setFullName(student.fullName);
    setRegisterNumber(student.registerNumber ?? '');
    setStudentError(null);
    setStudentModalOpen(true);
  };

  const handleSaveStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!classId) return;
    setStudentError(null);
    try {
      if (editingStudent) {
        await updateRosterStudent(ownerId, editingStudent.enrollmentId, {
          rollNumber,
          fullName,
          registerNumber: registerNumber || null,
        });
        showToast({ message: `Updated ${rollNumber} ${fullName}`, tone: 'success' });
      } else {
        await addStudentToClass(ownerId, classId, {
          rollNumber,
          fullName,
          registerNumber: registerNumber || null,
        });
        showToast({ message: `Added ${rollNumber} ${fullName}`, tone: 'success' });
      }
      await loadData();
      await refreshClasses();
      setStudentModalOpen(false);
    } catch (err) {
      setStudentError(err instanceof Error ? err.message : 'Unable to save student.');
    }
  };

  const handleDuplicate = async () => {
    if (!classInfo) return;
    const copy = await duplicateClassConfig(ownerId, classInfo.id);
    await refreshClasses();
    showToast({ message: `Duplicated configuration as "${copy.name}"`, tone: 'success' });
    navigate(`/classes/${copy.id}`);
  };

  const handleArchiveClass = async () => {
    if (!classInfo) return;
    await archiveClass(ownerId, classInfo.id);
    await refreshClasses();
    showToast({ message: `Archived ${classInfo.name}` });
    navigate('/');
  };

  const classConflicts = useMemo(
    () => rollMigrationConflicts.filter((c) => c.classId === classId),
    [rollMigrationConflicts, classId],
  );

  if (loading) {
    return <div className="p-8 text-center text-sm text-[var(--text-secondary)]">Loading class…</div>;
  }

  if (!classInfo) {
    return (
      <div className="p-8 text-center space-y-3">
        <p className="text-sm text-[var(--text-secondary)]">Class not found.</p>
        <button
          type="button"
          onClick={() => navigate('/')}
          className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-sm font-semibold"
        >
          Back to Home
        </button>
      </div>
    );
  }

  return (
    <div className="space-y-5">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-start gap-3">
          <button
            type="button"
            onClick={() => navigate(-1)}
            aria-label="Go back"
            className="min-w-[44px] min-h-[44px] rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] flex items-center justify-center hover:bg-[var(--bg-interactive-hover)] transition shrink-0"
          >
            <ArrowLeft className="w-5 h-5" />
          </button>
          <div>
            <h1 className="text-xl sm:text-2xl font-bold tracking-tight text-[var(--text-primary)]">
              {classInfo.name}
            </h1>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5">
              {classInfo.semesterType} Sem (Sem {classInfo.semesterNumber}) •{' '}
              <span className="tabular-nums font-semibold">{activeRoster.length}</span> active
              students
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => navigate(`/attendance?classId=${classInfo.id}`)}
            className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold hover:bg-[var(--rollio-forest-hover)] transition"
          >
            Mark Attendance
          </button>
          <button
            type="button"
            onClick={() => setEditClassOpen(true)}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-interactive-hover)]"
          >
            <Edit3 className="w-4 h-4" />
            <span>Edit</span>
          </button>
          <button
            type="button"
            onClick={() => setCalendarOpen(true)}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-interactive-hover)]"
          >
            <CalendarDays className="w-4 h-4" />
            <span>Calendar</span>
          </button>
          <button
            type="button"
            onClick={() => void handleDuplicate()}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-medium inline-flex items-center gap-1.5 hover:bg-[var(--bg-interactive-hover)]"
          >
            <Copy className="w-4 h-4" />
            <span>Duplicate</span>
          </button>
          <button
            type="button"
            onClick={() => setConfirmArchiveClass(true)}
            className="min-h-[44px] px-3 rounded-xl border border-[var(--state-absent-border)] bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] text-xs font-medium inline-flex items-center gap-1.5"
          >
            <Archive className="w-4 h-4" />
            <span>Archive</span>
          </button>
        </div>
      </div>

      {/* Conflict Banner for ambiguous or duplicate derived roll numbers */}
      {classConflicts.length > 0 && (
        <div
          data-testid="roll-migration-conflicts-banner"
          className="rounded-2xl border border-[var(--state-od-border)] bg-[var(--state-od-bg)] p-4 space-y-2.5 text-xs text-[var(--state-od-text)]"
        >
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-bold text-sm">
                {classConflicts.length} roll number{classConflicts.length === 1 ? '' : 's'} require manual review
              </p>
              <p className="mt-0.5 opacity-90">
                Duplicate or unrecognized register number formats were kept untouched so no records are overwritten.
              </p>
            </div>
          </div>
          <div className="space-y-1.5">
            {classConflicts.map((c) => {
              const targetStudent = roster.find((r) => r.enrollmentId === c.enrollmentId);
              return (
                <div
                  key={c.enrollmentId}
                  className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-[var(--bg-surface)] text-[var(--text-primary)] border border-[var(--border-subtle)]"
                >
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{c.fullName}</p>
                    <p className="text-[11px] text-[var(--text-secondary)] truncate tabular-nums">
                      Reg: {c.registerNumber} • Current: {c.currentRollNumber} (
                      {c.reason === 'duplicate'
                        ? `derived "${c.suggestedRollNumber}" collides with another student`
                        : 'unrecognized format'}
                      )
                    </p>
                  </div>
                  {targetStudent && (
                    <button
                      type="button"
                      onClick={() => openEditStudent(targetStudent)}
                      className="min-h-[34px] px-3 rounded-lg bg-[var(--rollio-forest)] text-white font-semibold shrink-0"
                    >
                      Fix Roll
                    </button>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Roster Toolbar */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="relative flex-1 max-w-md">
          <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3.5 top-1/2 -translate-y-1/2" />
          <input
            type="search"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            placeholder="Search roll number, name, or register no."
            className="w-full min-h-[44px] pl-10 pr-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
          />
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] mr-2 cursor-pointer min-h-[44px]">
            <input
              type="checkbox"
              checked={showArchived}
              onChange={(e) => setShowArchived(e.target.checked)}
            />
            <span>Show archived</span>
          </label>
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="min-h-[44px] px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--bg-interactive-hover)]"
          >
            <Upload className="w-4 h-4" />
            <span>Import CSV / Excel / Paste</span>
          </button>
          <button
            type="button"
            onClick={openAddStudent}
            className="min-h-[44px] px-3.5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center gap-1.5 hover:bg-[var(--rollio-forest-hover)]"
          >
            <UserPlus className="w-4 h-4" />
            <span>Add Student</span>
          </button>
        </div>
      </div>

      {/* Student Roster List */}
      {filteredRoster.length === 0 ? (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-8 text-center space-y-3">
          <p className="text-sm font-medium text-[var(--text-primary)]">
            {roster.length === 0 ? 'No students in this class yet' : 'No matching students'}
          </p>
          <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
            Import students from CSV/Excel, paste a roll list, or add them individually.
          </p>
          {roster.length === 0 && (
            <div className="flex justify-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => setImportOpen(true)}
                className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold inline-flex items-center gap-1.5"
              >
                <Plus className="w-4 h-4" />
                <span>Import Roster</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] overflow-hidden">
          {filteredRoster.map((student) => {
            const isArchived = student.leftAt !== null;
            return (
              <div
                key={student.enrollmentId}
                className={`px-4 py-3 flex items-center justify-between gap-3 ${
                  isArchived ? 'opacity-60' : ''
                }`}
              >
                <div className="flex items-center gap-3 min-w-0">
                  <span className="min-w-[44px] h-9 px-2 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold text-sm tabular-nums flex items-center justify-center shrink-0">
                    {student.rollNumber}
                  </span>
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-[var(--text-primary)] truncate">
                      {student.fullName}
                    </p>
                    {student.registerNumber && (
                      <p className="text-xs text-[var(--text-muted)] tabular-nums truncate">
                        Reg: {student.registerNumber}
                      </p>
                    )}
                  </div>
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={() => openEditStudent(student)}
                    aria-label={`Edit ${student.fullName}`}
                    className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[var(--text-secondary)] hover:bg-[var(--bg-interactive-hover)]"
                  >
                    <Edit3 className="w-4 h-4" />
                  </button>
                  {isArchived ? (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await restoreEnrollment(ownerId, student.enrollmentId);
                          await loadData();
                          await refreshClasses();
                          showToast({ message: `Restored ${student.rollNumber}`, tone: 'success' });
                        } catch (err) {
                          showToast({
                            message: err instanceof Error ? err.message : 'Cannot restore student',
                            tone: 'danger',
                          });
                        }
                      }}
                      aria-label={`Restore ${student.fullName}`}
                      className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[var(--state-confirmed-text)] hover:bg-[var(--state-confirmed-bg)]"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        await archiveEnrollment(ownerId, student.enrollmentId);
                        await loadData();
                        await refreshClasses();
                        showToast({ message: `Archived ${student.rollNumber} ${student.fullName}` });
                      }}
                      aria-label={`Archive ${student.fullName}`}
                      className="min-w-[44px] min-h-[44px] rounded-xl flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--state-absent-text)] hover:bg-[var(--state-absent-bg)]"
                    >
                      <Archive className="w-4 h-4" />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* Modals */}
      <ClassFormModal
        open={editClassOpen}
        onClose={() => setEditClassOpen(false)}
        editingClass={classInfo}
        onSaved={(updated) => setClassInfo(updated)}
      />

      <StudentImportModal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        classId={classInfo.id}
        existingRollNumbers={activeRoster.map((r) => r.rollNumber)}
        onImported={async () => {
          await loadData();
          await refreshClasses();
        }}
      />

      <AcademicCalendarModal
        open={calendarOpen}
        onClose={() => setCalendarOpen(false)}
        classInfo={classInfo}
      />

      <ModalDialog
        open={studentModalOpen}
        onClose={() => setStudentModalOpen(false)}
        title={editingStudent ? 'Edit Student' : 'Add Student'}
      >
        <form onSubmit={handleSaveStudent} className="space-y-4">
          <div className="grid grid-cols-3 gap-3">
            <div>
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Roll No. <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={rollNumber}
                onChange={(e) => setRollNumber(e.target.value)}
                placeholder="01 or L01"
                className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm tabular-nums"
              />
            </div>
            <div className="col-span-2">
              <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
                Student Name <span className="text-red-500">*</span>
              </label>
              <input
                type="text"
                required
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                placeholder="Preserve exact capitalization"
                className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm"
              />
            </div>
          </div>
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Register Number (Optional)
            </label>
            <input
              type="text"
              value={registerNumber}
              onChange={(e) => {
                const nextReg = e.target.value;
                setRegisterNumber(nextReg);
                if (!editingStudent && !rollNumber.trim()) {
                  const res = extractRollNumberFromRegister(nextReg);
                  if (res.recognized && res.rollNumber) {
                    setRollNumber(res.rollNumber);
                  }
                }
              }}
              placeholder="e.g. 25AM012 or 25AML01"
              className="w-full min-h-[44px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm tabular-nums"
            />
          </div>
          {studentError && (
            <p className="text-xs font-medium text-[var(--state-absent-text)] bg-[var(--state-absent-bg)] p-3 rounded-xl">
              {studentError}
            </p>
          )}
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setStudentModalOpen(false)}
              className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-5 rounded-xl bg-[var(--rollio-forest)] text-white text-sm font-semibold"
            >
              {editingStudent ? 'Save Student' : 'Add Student'}
            </button>
          </div>
        </form>
      </ModalDialog>

      <ModalDialog
        open={confirmArchiveClass}
        onClose={() => setConfirmArchiveClass(false)}
        title="Archive this class?"
        subtitle="Archived classes are hidden from active selection, while historical records remain preserved."
      >
        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            onClick={() => setConfirmArchiveClass(false)}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleArchiveClass()}
            className="min-h-[44px] px-5 rounded-xl bg-red-600 text-white text-sm font-semibold"
          >
            Archive Class
          </button>
        </div>
      </ModalDialog>
    </div>
  );
};
