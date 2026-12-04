import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useNavigate, useSearchParams } from 'react-router-dom';
import {
  AlertCircle,
  CheckCheck,
  ChevronRight,
  Info,
  ListPlus,
  RotateCcw,
  Search,
  Undo2,
  X,
} from 'lucide-react';
import { useRollio } from '../context/RollioContext';
import {
  deleteManualQuickDraft,
  finalizeAttendanceSession,
  findSessionForSlot,
  getCalendarEntryForDate,
  getClassById,
  getDraft,
  getManualQuickDraft,
  getSessionWithRecords,
  listRoster,
  makeDraftId,
  saveDraft,
  saveManualQuickDraft,
  saveStandaloneReport,
} from '../data/repository';
import {
  computeRosterSummary,
  toggleAttendanceTap,
} from '../domain/attendance';
import {
  getCurrentDateInTimezone,
  suggestSessionType,
} from '../domain/date';
import {
  removeRollFromManualInput,
  validateManualAttendanceState,
} from '../domain/manualParser';
import { compareRollNumbers, normalizeRollKey } from '../domain/rollNumbers';
import type {
  AttendanceSession,
  AttendanceStatus,
  EntryMode,
  FacultyClass,
  RosterStudent,
  SemesterType,
  SessionType,
  TemplateStyle,
} from '../domain/types';
import { formatAttendanceReport, type ReportStudentItem } from '../domain/formatter';
import { RollNumberTile } from '../components/RollNumberTile';
import { StudentDetailsSheet } from '../components/StudentDetailsSheet';
import { BulkRollEntryModal } from '../components/BulkRollEntryModal';
import { AttendanceReviewSheet } from '../components/AttendanceReviewSheet';
import { ManualAttendancePanel } from '../components/ManualAttendancePanel';
import { ClassFormModal } from '../components/ClassFormModal';
import { triggerHaptic } from '../utils/haptics';

export const STANDALONE_CLASS_ID = '__standalone__';

interface UndoEntry {
  statuses: Record<string, AttendanceStatus>;
  label: string;
}

function serializeRosterStatusesToInputs(
  statusMap: Readonly<Record<string, AttendanceStatus>>,
  rosterList: readonly RosterStudent[],
): { absentText: string; odText: string } {
  const abs: RosterStudent[] = [];
  const od: RosterStudent[] = [];
  for (const student of rosterList) {
    const st = statusMap[student.enrollmentId];
    if (st === 'ABSENT') abs.push(student);
    else if (st === 'ON_DUTY') od.push(student);
  }
  abs.sort((a, b) => compareRollNumbers(a.rollNumber, b.rollNumber));
  od.sort((a, b) => compareRollNumbers(a.rollNumber, b.rollNumber));
  return {
    absentText: abs.map((s) => s.rollNumber).join(', '),
    odText: od.map((s) => s.rollNumber).join(', '),
  };
}

function mergeUnresolvedTokens(resolvedText: string, extraTokens: readonly string[]): string {
  if (extraTokens.length === 0) return resolvedText;
  const parts = resolvedText ? [resolvedText, ...extraTokens] : [...extraTokens];
  return parts.join(', ');
}

export const AttendancePage: React.FC = () => {
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const {
    ownerId,
    preferences,
    classes,
    classesLoaded,
    rollMigrationConflicts,
    updatePrefs,
    triggerSync,
    showToast,
  } = useRollio();

  const urlMode = searchParams.get('mode') as EntryMode | null;
  const urlClassId = searchParams.get('classId');
  const editSessionIdParam = searchParams.get('editSessionId');

  const initialMode: EntryMode =
    urlMode === 'manual' || urlMode === 'tap'
      ? urlMode
      : classes.length === 0
        ? 'manual'
        : preferences.preferredEntryMode ?? 'tap';

  const initialClassId =
    urlClassId ??
    (urlMode === 'manual'
      ? STANDALONE_CLASS_ID
      : preferences.lastClassId ?? classes[0]?.id ?? STANDALONE_CLASS_ID);

  const initialDate =
    searchParams.get('date') ?? getCurrentDateInTimezone(preferences.timezone);
  const initialSession =
    (searchParams.get('session') as SessionType | null) ??
    suggestSessionType(
      preferences.timezone,
      preferences.defaultSession,
      preferences.sessionTimings,
    );

  const [entryMode, setEntryMode] = useState<EntryMode>(initialMode);
  const [selectedClassId, setSelectedClassId] = useState<string>(initialClassId);
  const [attendanceDate, setAttendanceDate] = useState<string>(initialDate);
  const [sessionType, setSessionType] = useState<SessionType>(initialSession);
  const [dayOrder, setDayOrder] = useState<number | null>(null);
  const [calendarNote, setCalendarNote] = useState<string | null>(null);

  // Roster-linked state
  const [classInfo, setClassInfo] = useState<FacultyClass | null>(null);
  const [roster, setRoster] = useState<RosterStudent[]>([]);
  const [loadingRoster, setLoadingRoster] = useState(false);
  const [markingMode, setMarkingMode] = useState<'ABSENT' | 'ON_DUTY'>('ABSENT');
  const [statuses, setStatuses] = useState<Record<string, AttendanceStatus>>({});
  const [undoStack, setUndoStack] = useState<UndoEntry[]>([]);
  const [existingSlotSession, setExistingSlotSession] = useState<AttendanceSession | null>(null);
  const [editingSessionId, setEditingSessionId] = useState<string | null>(editSessionIdParam);
  const [savedFlag, setSavedFlag] = useState(false);
  const [saving, setSaving] = useState(false);

  // Shared / Manual entry text & standalone metadata
  const [manualClassName, setManualClassName] = useState('');
  const [manualSemester, setManualSemester] = useState<SemesterType>('Even');
  const [manualTotalOnRoll, setManualTotalOnRoll] = useState<number>(65);
  const [absentInput, setAbsentInput] = useState('');
  const [odInput, setOdInput] = useState('');
  const [countOnlyMode, setCountOnlyMode] = useState(false);
  const [countOnlyAbsent, setCountOnlyAbsent] = useState(0);
  const [countOnlyOd, setCountOnlyOd] = useState(0);
  const [standaloneSaved, setStandaloneSaved] = useState(false);

  // Modals & sheets
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');
  const [bulkOpen, setBulkOpen] = useState(false);
  const [reviewOpen, setReviewOpen] = useState(false);
  const [detailStudent, setDetailStudent] = useState<RosterStudent | null>(null);
  const [createClassOpen, setCreateClassOpen] = useState(false);

  const statusesRef = useRef(statuses);
  statusesRef.current = statuses;
  const markingModeRef = useRef(markingMode);
  markingModeRef.current = markingMode;
  const hapticsRef = useRef(preferences.hapticsEnabled);
  hapticsRef.current = preferences.hapticsEnabled;
  const savingLockRef = useRef(false);

  const isStandalone = selectedClassId === STANDALONE_CLASS_ID || !selectedClassId;
  const hasLinkedRoster = !isStandalone && roster.length > 0;

  // Respond cleanly to explicit route query param navigation (e.g. from Home shortcuts)
  useEffect(() => {
    const paramMode = searchParams.get('mode') as EntryMode | null;
    const paramClass = searchParams.get('classId');
    const paramEdit = searchParams.get('editSessionId');
    if (paramMode === 'manual' || paramMode === 'tap') {
      setEntryMode(paramMode);
    }
    if (paramClass) {
      setSelectedClassId(paramClass);
    } else if (paramMode === 'manual') {
      setSelectedClassId(STANDALONE_CLASS_ID);
    }
    if (paramEdit) {
      setEditingSessionId(paramEdit);
    }
  }, [searchParams]);

  // Keep selectedClassId valid once classes load
  useEffect(() => {
    if (!classesLoaded) return;
    if (selectedClassId === STANDALONE_CLASS_ID) return;
    if (!selectedClassId || !classes.some((c) => c.id === selectedClassId)) {
      if (entryMode === 'manual') {
        setSelectedClassId(STANDALONE_CLASS_ID);
      } else {
        const fallback =
          (preferences.lastClassId && classes.some((c) => c.id === preferences.lastClassId)
            ? preferences.lastClassId
            : classes[0]?.id) ?? STANDALONE_CLASS_ID;
        setSelectedClassId(fallback);
      }
    }
  }, [classesLoaded, classes, selectedClassId, preferences.lastClassId, entryMode]);

  // Remember last used class when a real class is chosen
  useEffect(() => {
    if (selectedClassId && selectedClassId !== STANDALONE_CLASS_ID && preferences.lastClassId !== selectedClassId) {
      void updatePrefs({ lastClassId: selectedClassId });
    }
  }, [selectedClassId, preferences.lastClassId, updatePrefs]);

  // Load Standalone Quick Formatter draft when entering standalone mode
  useEffect(() => {
    if (!isStandalone) return;
    let cancelled = false;
    setClassInfo(null);
    setRoster([]);
    setExistingSlotSession(null);
    setLoadingRoster(false);
    setStatuses({});

    getManualQuickDraft(ownerId).then((draft) => {
      if (cancelled || !draft) return;
      setManualClassName(draft.className);
      setManualSemester(draft.semesterType);
      if (!searchParams.get('date')) setAttendanceDate(draft.attendanceDate);
      if (!searchParams.get('session')) setSessionType(draft.sessionType);
      setDayOrder(draft.dayOrder);
      setManualTotalOnRoll(draft.totalOnRoll);
      setAbsentInput(draft.absentInput);
      setOdInput(draft.odInput);
      setCountOnlyMode(draft.countOnlyMode);
      setCountOnlyAbsent(draft.countOnlyAbsent);
      setCountOnlyOd(draft.countOnlyOd);
      setStandaloneSaved(false);
    });

    return () => {
      cancelled = true;
    };
  }, [isStandalone, ownerId, searchParams]);

  // Persist standalone quick draft automatically
  useEffect(() => {
    if (!isStandalone) return;
    const timer = window.setTimeout(() => {
      void saveManualQuickDraft(ownerId, {
        classId: null,
        className: manualClassName,
        semesterType: manualSemester,
        attendanceDate,
        sessionType,
        dayOrder,
        totalOnRoll: manualTotalOnRoll,
        absentInput,
        odInput,
        countOnlyMode,
        countOnlyAbsent,
        countOnlyOd,
      });
    }, 120);
    return () => window.clearTimeout(timer);
  }, [
    isStandalone,
    ownerId,
    manualClassName,
    manualSemester,
    attendanceDate,
    sessionType,
    dayOrder,
    manualTotalOnRoll,
    absentInput,
    odInput,
    countOnlyMode,
    countOnlyAbsent,
    countOnlyOd,
  ]);

  // Load class, roster, academic calendar, existing slot, or draft when a real class is selected
  useEffect(() => {
    if (isStandalone || !classesLoaded) return;

    let cancelled = false;
    setLoadingRoster(true);

    const loadAll = async () => {
      const [cls, activeRoster, calEntry, draft, existingSlot] = await Promise.all([
        getClassById(ownerId, selectedClassId),
        listRoster(ownerId, selectedClassId, false),
        getCalendarEntryForDate(ownerId, selectedClassId, attendanceDate),
        getDraft(ownerId, selectedClassId, attendanceDate, sessionType),
        findSessionForSlot(ownerId, selectedClassId, attendanceDate, sessionType),
      ]);

      if (cancelled) return;
      setClassInfo(cls);
      setRoster(activeRoster);
      setExistingSlotSession(existingSlot);
      if (cls) {
        setManualClassName(cls.name);
        setManualSemester(cls.semesterType);
        setManualTotalOnRoll(activeRoster.length);
      }

      if (calEntry) {
        if (!calEntry.isWorkingDay) {
          setCalendarNote('Marked as non-working day in academic calendar');
          setDayOrder(null);
        } else {
          setCalendarNote(null);
          setDayOrder(calEntry.dayOrder);
        }
      } else {
        setCalendarNote('Not in academic calendar — confirm day order');
        setDayOrder(draft?.dayOrder ?? null);
      }

      if (editSessionIdParam && existingSlot && existingSlot.id === editSessionIdParam) {
        const full = await getSessionWithRecords(ownerId, existingSlot.id);
        if (!cancelled && full) {
          const map: Record<string, AttendanceStatus> = {};
          for (const r of full.records) {
            if (r.attendanceStatus !== 'PRESENT') {
              map[r.enrollmentId] = r.attendanceStatus;
            }
          }
          setStatuses(map);
          const serialized = serializeRosterStatusesToInputs(map, activeRoster);
          setAbsentInput(serialized.absentText);
          setOdInput(serialized.odText);
          setDayOrder(full.session.dayOrder);
          setEditingSessionId(full.session.id);
          setSavedFlag(true);
          setUndoStack([]);
          setLoadingRoster(false);
          return;
        }
      }

      if (draft) {
        setStatuses(draft.statusesByEnrollmentId);
        const serialized = serializeRosterStatusesToInputs(draft.statusesByEnrollmentId, activeRoster);
        setAbsentInput(serialized.absentText);
        setOdInput(serialized.odText);
        if (draft.dayOrder !== null) setDayOrder(draft.dayOrder);
        setEditingSessionId(draft.editingSessionId);
        setSavedFlag(false);
      } else {
        setStatuses({});
        setAbsentInput('');
        setOdInput('');
        setEditingSessionId(null);
        setSavedFlag(false);
      }
      setUndoStack([]);
      setLoadingRoster(false);
    };

    void loadAll();
    return () => {
      cancelled = true;
    };
  }, [isStandalone, classesLoaded, ownerId, selectedClassId, attendanceDate, sessionType, editSessionIdParam]);

  // Unified validation for Manual Entry (both linked-roster and standalone)
  const manualValidation = useMemo(
    () =>
      validateManualAttendanceState({
        absentInput,
        odInput,
        totalOnRoll: hasLinkedRoster ? roster.length : manualTotalOnRoll,
        odPolicy: preferences.odPolicy,
        roster: hasLinkedRoster ? roster : null,
        countOnlyMode: !hasLinkedRoster && countOnlyMode,
        countOnlyAbsent,
        countOnlyOd,
      }),
    [
      absentInput,
      odInput,
      hasLinkedRoster,
      roster,
      manualTotalOnRoll,
      preferences.odPolicy,
      countOnlyMode,
      countOnlyAbsent,
      countOnlyOd,
    ],
  );

  // Sync manual inputs -> shared roster statuses when editing in Manual Mode
  const syncManualInputsToRosterStatuses = useCallback(
    (nextAbsentText: string, nextOdText: string) => {
      if (!hasLinkedRoster) return;
      const result = validateManualAttendanceState({
        absentInput: nextAbsentText,
        odInput: nextOdText,
        totalOnRoll: roster.length,
        odPolicy: preferences.odPolicy,
        roster,
      });

      const nextStatuses: Record<string, AttendanceStatus> = {};
      for (const entry of result.od.entries) {
        if (entry.enrollmentId) {
          nextStatuses[entry.enrollmentId] = 'ON_DUTY';
        }
      }
      for (const entry of result.absent.entries) {
        if (entry.enrollmentId) {
          nextStatuses[entry.enrollmentId] = 'ABSENT';
        }
      }

      setStatuses(nextStatuses);
      setSavedFlag(false);
      void saveDraft({
        id: makeDraftId(ownerId, selectedClassId, attendanceDate, sessionType),
        ownerId,
        classId: selectedClassId,
        attendanceDate,
        sessionType,
        dayOrder,
        statusesByEnrollmentId: nextStatuses,
        editingSessionId,
        updatedAt: new Date().toISOString(),
      });
    },
    [
      hasLinkedRoster,
      roster,
      preferences.odPolicy,
      ownerId,
      selectedClassId,
      attendanceDate,
      sessionType,
      dayOrder,
      editingSessionId,
    ],
  );

  // Persist local roster draft automatically
  const persistRosterDraft = useCallback(
    (
      nextStatuses: Record<string, AttendanceStatus>,
      nextDayOrder: number | null,
      editId: string | null,
    ) => {
      if (isStandalone || roster.length === 0) return;
      void saveDraft({
        id: makeDraftId(ownerId, selectedClassId, attendanceDate, sessionType),
        ownerId,
        classId: selectedClassId,
        attendanceDate,
        sessionType,
        dayOrder: nextDayOrder,
        statusesByEnrollmentId: nextStatuses,
        editingSessionId: editId,
        updatedAt: new Date().toISOString(),
      });
    },
    [isStandalone, ownerId, selectedClassId, attendanceDate, sessionType, roster.length],
  );

  const syncRosterStatusesToManualTexts = useCallback(
    (nextStatuses: Record<string, AttendanceStatus>) => {
      if (!hasLinkedRoster) return;
      const serialized = serializeRosterStatusesToInputs(nextStatuses, roster);
      const extraAbs = [
        ...manualValidation.absent.unknownInRoster,
        ...manualValidation.absent.ambiguousInRoster,
      ];
      const extraOd = [
        ...manualValidation.od.unknownInRoster,
        ...manualValidation.od.ambiguousInRoster,
      ];
      setAbsentInput(mergeUnresolvedTokens(serialized.absentText, extraAbs));
      setOdInput(mergeUnresolvedTokens(serialized.odText, extraOd));
    },
    [hasLinkedRoster, roster, manualValidation],
  );

  const applyStatuses = useCallback(
    (next: Record<string, AttendanceStatus>, label: string) => {
      const prev = statusesRef.current;
      statusesRef.current = next;
      setUndoStack((stack) => [...stack.slice(-29), { statuses: prev, label }]);
      setStatuses(next);
      setSavedFlag(false);
      syncRosterStatusesToManualTexts(next);
      persistRosterDraft(next, dayOrder, editingSessionId);
    },
    [dayOrder, editingSessionId, persistRosterDraft, syncRosterStatusesToManualTexts],
  );

  const handleTileTap = useCallback(
    (enrollmentId: string) => {
      triggerHaptic(hapticsRef.current, 'tap');
      const currentMap = statusesRef.current;
      const current = currentMap[enrollmentId] ?? 'PRESENT';
      const nextStatus = toggleAttendanceTap(current, markingModeRef.current);
      const nextMap = { ...currentMap };
      if (nextStatus === 'PRESENT') {
        delete nextMap[enrollmentId];
      } else {
        nextMap[enrollmentId] = nextStatus;
      }
      applyStatuses(nextMap, 'Tap');
    },
    [applyStatuses],
  );

  const handleTileLongPress = useCallback((student: RosterStudent) => {
    triggerHaptic(hapticsRef.current, 'longPress');
    setDetailStudent(student);
  }, []);

  const handleSetStudentStatus = useCallback(
    (enrollmentId: string, status: AttendanceStatus) => {
      triggerHaptic(hapticsRef.current, 'tap');
      const nextMap = { ...statusesRef.current };
      if (status === 'PRESENT') delete nextMap[enrollmentId];
      else nextMap[enrollmentId] = status;
      applyStatuses(nextMap, 'Set status');
    },
    [applyStatuses],
  );

  const handleUndo = useCallback(() => {
    setUndoStack((stack) => {
      if (stack.length === 0) return stack;
      const last = stack[stack.length - 1];
      if (!last) return stack;
      setStatuses(last.statuses);
      setSavedFlag(false);
      syncRosterStatusesToManualTexts(last.statuses);
      persistRosterDraft(last.statuses, dayOrder, editingSessionId);
      return stack.slice(0, -1);
    });
  }, [dayOrder, editingSessionId, persistRosterDraft, syncRosterStatusesToManualTexts]);

  const handleMarkAllPresent = () => {
    if (Object.keys(statuses).length === 0) return;
    const prev = { ...statuses };
    applyStatuses({}, 'Mark all present');
    showToast({
      message: 'Marked all students present',
      actionLabel: 'Undo',
      onAction: () => {
        setStatuses(prev);
        syncRosterStatusesToManualTexts(prev);
        persistRosterDraft(prev, dayOrder, editingSessionId);
      },
    });
  };

  const handleSwitchEntryMode = (nextMode: EntryMode) => {
    if (nextMode === entryMode) return;
    setEntryMode(nextMode);
    void updatePrefs({ preferredEntryMode: nextMode });
    if (hasLinkedRoster) {
      if (nextMode === 'manual') {
        syncRosterStatusesToManualTexts(statuses);
      } else {
        syncManualInputsToRosterStatuses(absentInput, odInput);
      }
    }
  };

  const handleAbsentInputChange = (val: string) => {
    setAbsentInput(val);
    setStandaloneSaved(false);
    if (hasLinkedRoster) {
      syncManualInputsToRosterStatuses(val, odInput);
    }
  };

  const handleOdInputChange = (val: string) => {
    setOdInput(val);
    setStandaloneSaved(false);
    if (hasLinkedRoster) {
      syncManualInputsToRosterStatuses(absentInput, val);
    }
  };

  const handleRemoveManualEntry = (list: 'absent' | 'od', rollNumber: string) => {
    if (list === 'absent') {
      handleAbsentInputChange(removeRollFromManualInput(absentInput, rollNumber));
    } else {
      handleOdInputChange(removeRollFromManualInput(odInput, rollNumber));
    }
  };

  const handleResolveOverlap = (rollNumber: string, keepIn: 'absent' | 'od') => {
    if (keepIn === 'absent') {
      const nextOd = removeRollFromManualInput(odInput, rollNumber);
      setOdInput(nextOd);
      setStandaloneSaved(false);
      if (hasLinkedRoster) syncManualInputsToRosterStatuses(absentInput, nextOd);
    } else {
      const nextAbsent = removeRollFromManualInput(absentInput, rollNumber);
      setAbsentInput(nextAbsent);
      setStandaloneSaved(false);
      if (hasLinkedRoster) syncManualInputsToRosterStatuses(nextAbsent, odInput);
    }
    showToast({ message: `Kept ${rollNumber} in ${keepIn === 'absent' ? 'Absentees' : 'On-Duty'}.` });
  };

  const handleAppendRosterStudent = (list: 'absent' | 'od', student: RosterStudent) => {
    const curr = (list === 'absent' ? absentInput : odInput).trim();
    const existingTokens = curr ? curr.split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean) : [];
    if (existingTokens.some((t) => normalizeRollKey(t) === normalizeRollKey(student.rollNumber))) {
      return;
    }
    const next = curr ? `${curr}, ${student.rollNumber}` : student.rollNumber;
    if (list === 'absent') handleAbsentInputChange(next);
    else handleOdInputChange(next);
  };

  const handleLoadExistingSession = async () => {
    if (!existingSlotSession) return;
    const full = await getSessionWithRecords(ownerId, existingSlotSession.id);
    if (!full) return;
    const map: Record<string, AttendanceStatus> = {};
    for (const r of full.records) {
      if (r.attendanceStatus !== 'PRESENT') {
        map[r.enrollmentId] = r.attendanceStatus;
      }
    }
    setStatuses(map);
    const serialized = serializeRosterStatusesToInputs(map, roster);
    setAbsentInput(serialized.absentText);
    setOdInput(serialized.odText);
    setDayOrder(full.session.dayOrder);
    setEditingSessionId(full.session.id);
    setSavedFlag(true);
    setSearchParams({
      mode: entryMode,
      classId: selectedClassId,
      date: attendanceDate,
      session: sessionType,
      editSessionId: full.session.id,
    });
    showToast({ message: 'Loaded saved session for editing' });
  };

  const handleSaveFromReview = async (
    formattedMessage: string,
    templateUsed: TemplateStyle,
  ): Promise<boolean> => {
    if (savingLockRef.current) return false;
    savingLockRef.current = true;
    setSaving(true);
    try {
      if (isStandalone) {
        await saveStandaloneReport(ownerId, {
          className: manualClassName.trim() || 'Class',
          semesterLabel: `${manualSemester} Sem`,
          attendanceDate,
          sessionType,
          dayOrder,
          odPolicy: preferences.odPolicy,
          totalOnRoll: manualValidation.summary.onRoll,
          presentCount: manualValidation.summary.present,
          absentCount: manualValidation.summary.absent,
          odCount: manualValidation.summary.od,
          creditedPresent: manualValidation.summary.creditedPresent,
          attendancePercentage: manualValidation.summary.attendancePercentage,
          countOnlyMode,
          absentees: manualValidation.absent.entries.map((e) => ({
            rollNumber: e.rollNumber,
            studentName: e.studentName,
          })),
          odStudents: manualValidation.od.entries.map((e) => ({
            rollNumber: e.rollNumber,
            studentName: e.studentName,
          })),
          templateUsed,
          formattedMessage,
        });
        await deleteManualQuickDraft(ownerId);
        setStandaloneSaved(true);
        triggerHaptic(preferences.hapticsEnabled, 'success');
        showToast({ message: 'Saved to personal reports.', tone: 'success' });
        return true;
      }

      if (!classInfo || roster.length === 0) return false;
      const { session } = await finalizeAttendanceSession({
        ownerId,
        sessionId: editingSessionId ?? existingSlotSession?.id ?? null,
        classInfo,
        attendanceDate,
        sessionType,
        dayOrder,
        odPolicy: preferences.odPolicy,
        roster,
        statusesByEnrollmentId: statuses,
      });
      setExistingSlotSession(session);
      setEditingSessionId(session.id);
      setSavedFlag(true);
      triggerHaptic(preferences.hapticsEnabled, 'success');
      showToast({ message: 'Attendance saved successfully.', tone: 'success' });
      void triggerSync();
      return true;
    } catch (err) {
      showToast({
        message: err instanceof Error ? err.message : 'Unable to save attendance.',
        tone: 'danger',
      });
      return false;
    } finally {
      setSaving(false);
      savingLockRef.current = false;
    }
  };

  const handleOpenPreview = async () => {
    if (isStandalone && manualValidation.hasBlockingErrors) {
      showToast({ message: 'Fix the highlighted entry errors before generating.', tone: 'danger' });
      return;
    }
    if (hasLinkedRoster && manualValidation.hasBlockingErrors) {
      showToast({ message: 'Resolve conflicting or unknown roll numbers first.', tone: 'danger' });
      return;
    }

    // Optional automatic save of standalone quick reports when enabled in Settings
    if (isStandalone && preferences.autoSaveManualReports && !standaloneSaved) {
      const reportStudents: ReportStudentItem[] = [
        ...manualValidation.absent.entries.map((e) => ({
          rollNumber: e.rollNumber,
          studentName: e.studentName,
          status: 'ABSENT' as const,
        })),
        ...manualValidation.od.entries.map((e) => ({
          rollNumber: e.rollNumber,
          studentName: e.studentName,
          status: 'ON_DUTY' as const,
        })),
      ];
      const msg = formatAttendanceReport(
        {
          className: manualClassName.trim() || 'Class',
          semesterLabel: `${manualSemester} Sem`,
          attendanceDate,
          sessionType,
          dayOrder,
          odPolicy: preferences.odPolicy,
          students: reportStudents,
          countsOverride: {
            onRoll: manualValidation.summary.onRoll,
            absentCount: manualValidation.summary.absent,
            odCount: manualValidation.summary.od,
            countOnly: countOnlyMode,
          },
        },
        preferences.preferredTemplate,
      );
      await handleSaveFromReview(msg, preferences.preferredTemplate);
    }

    setReviewOpen(true);
  };

  const rosterSummary = useMemo(
    () => computeRosterSummary(roster, statuses, preferences.odPolicy),
    [roster, statuses, preferences.odPolicy],
  );

  const activeSummary = isStandalone ? manualValidation.summary : rosterSummary;

  const filteredRoster = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return roster;
    return roster.filter(
      (s) =>
        s.rollNumber.toLowerCase().includes(q) ||
        s.fullName.toLowerCase().includes(q) ||
        (s.registerNumber ?? '').toLowerCase().includes(q),
    );
  }, [roster, searchQuery]);

  const reportStudents = useMemo<ReportStudentItem[]>(() => {
    if (isStandalone) {
      return [
        ...manualValidation.absent.entries.map((e) => ({
          rollNumber: e.rollNumber,
          studentName: e.studentName,
          status: 'ABSENT' as const,
        })),
        ...manualValidation.od.entries.map((e) => ({
          rollNumber: e.rollNumber,
          studentName: e.studentName,
          status: 'ON_DUTY' as const,
        })),
      ];
    }
    return roster.map((s) => ({
      rollNumber: s.rollNumber,
      studentName: s.fullName,
      status: statuses[s.enrollmentId] ?? 'PRESENT',
    }));
  }, [isStandalone, manualValidation, roster, statuses]);

  const showDuplicateBanner =
    !isStandalone && existingSlotSession !== null && editingSessionId !== existingSlotSession.id;

  const reviewBlocked =
    manualValidation.hasBlockingErrors ||
    (!isStandalone && roster.length === 0);

  return (
    <div className="space-y-3">
      <h1 className="sr-only">
        Attendance — {isStandalone ? manualClassName || 'Quick Formatter' : classInfo?.name ?? ''}
      </h1>

      {/* Unified Entry Mode Segmented Control: Tap Roll Numbers | Manual Entry */}
      <div
        role="tablist"
        aria-label="Attendance entry mode"
        className="grid grid-cols-2 p-1 rounded-2xl bg-[var(--bg-subtle)] border border-[var(--border-subtle)]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={entryMode === 'tap'}
          data-testid="tab-tap-mode"
          onClick={() => handleSwitchEntryMode('tap')}
          className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition ${
            entryMode === 'tap'
              ? 'bg-[var(--rollio-forest)] text-white shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Tap Roll Numbers
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={entryMode === 'manual'}
          data-testid="tab-manual-mode"
          onClick={() => handleSwitchEntryMode('manual')}
          className={`min-h-[42px] rounded-xl text-xs sm:text-sm font-bold transition ${
            entryMode === 'manual'
              ? 'bg-[var(--rollio-forest)] text-white shadow-xs'
              : 'text-[var(--text-secondary)] hover:text-[var(--text-primary)]'
          }`}
        >
          Manual Entry
        </button>
      </div>

      {/* Shared Compact Metadata Header */}
      <section className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-3 sm:p-3.5 shadow-[var(--shadow-xs)] space-y-2.5">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0 flex-1">
            <select
              aria-label="Select class or quick report"
              data-testid="attendance-class-select"
              value={selectedClassId}
              onChange={(e) => {
                setSelectedClassId(e.target.value);
                setEditingSessionId(null);
                setStandaloneSaved(false);
              }}
              className="min-h-[40px] max-w-[230px] px-2.5 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)] text-xs sm:text-sm font-bold text-[var(--text-primary)] truncate"
            >
              <option value={STANDALONE_CLASS_ID}>Quick Report (No Roster)</option>
              {classes.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.name} ({c.studentCount})
                </option>
              ))}
            </select>

            {!isStandalone && classInfo && (
              <span className="px-2 py-0.5 rounded-lg bg-[var(--bg-subtle)] text-[11px] font-medium text-[var(--text-secondary)] shrink-0">
                {classInfo.semesterType} Sem
              </span>
            )}
          </div>

          {/* FN / AN Segmented Switch */}
          <div
            role="group"
            aria-label="Session type"
            className="grid grid-cols-2 p-0.5 rounded-xl bg-[var(--bg-subtle)] shrink-0"
          >
            {(['FN', 'AN'] as const).map((sess) => (
              <button
                key={sess}
                type="button"
                onClick={() => {
                  setSessionType(sess);
                  setEditingSessionId(null);
                  setStandaloneSaved(false);
                }}
                className={`min-h-[34px] px-2.5 rounded-lg text-xs font-bold transition ${
                  sessionType === sess
                    ? 'bg-[var(--rollio-forest)] text-white shadow-xs'
                    : 'text-[var(--text-secondary)]'
                }`}
              >
                {sess}
              </button>
            ))}
          </div>
        </div>

        {/* Standalone class name & semester inputs when No Roster is selected */}
        {isStandalone && (
          <div className="grid grid-cols-1 sm:grid-cols-[1fr_auto] gap-2">
            <input
              type="text"
              aria-label="Class name"
              data-testid="manual-class-name-input"
              value={manualClassName}
              onChange={(e) => {
                setManualClassName(e.target.value);
                setStandaloneSaved(false);
              }}
              placeholder="Class Name (e.g. II AIML)"
              className="min-h-[40px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm font-semibold focus:outline-none focus:border-[var(--border-focus)]"
            />
            <div className="grid grid-cols-2 gap-1 p-0.5 rounded-xl bg-[var(--bg-subtle)] shrink-0">
              {(['Odd', 'Even'] as const).map((sem) => (
                <button
                  key={sem}
                  type="button"
                  onClick={() => {
                    setManualSemester(sem);
                    setStandaloneSaved(false);
                  }}
                  className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition ${
                    manualSemester === sem
                      ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                      : 'text-[var(--text-secondary)]'
                  }`}
                >
                  {sem} Sem
                </button>
              ))}
            </div>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <input
            type="date"
            aria-label="Attendance date"
            value={attendanceDate}
            onChange={(e) => {
              setAttendanceDate(e.target.value);
              setEditingSessionId(null);
              setStandaloneSaved(false);
            }}
            className="min-h-[38px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-semibold tabular-nums"
          />

          <select
            aria-label="Day order"
            data-testid="attendance-day-order-select"
            value={dayOrder === null ? '' : String(dayOrder)}
            onChange={(e) => {
              const val = e.target.value === '' ? null : Number(e.target.value);
              setDayOrder(val);
              setStandaloneSaved(false);
              persistRosterDraft(statuses, val, editingSessionId);
            }}
            className={`min-h-[38px] px-2.5 rounded-xl border text-xs font-semibold ${
              dayOrder === null
                ? 'border-[var(--state-od-border)] bg-[var(--state-od-bg)] text-[var(--state-od-text)]'
                : 'border-[var(--border-subtle)] bg-[var(--bg-app)] text-[var(--text-primary)]'
            }`}
          >
            <option value="">Day order (optional)</option>
            {Array.from({ length: classInfo?.dayOrderCycle ?? 6 }, (_, i) => i + 1).map((d) => (
              <option key={d} value={d}>
                Day order: {d}
              </option>
            ))}
          </select>

          {!isStandalone && calendarNote && dayOrder === null && (
            <span className="text-[11px] text-[var(--text-muted)]">{calendarNote}</span>
          )}
        </div>
      </section>

      {/* Duplicate Session Guard Banner */}
      {showDuplicateBanner && (
        <div className="p-3.5 rounded-2xl bg-[var(--state-od-bg)] border border-[var(--state-od-border)] text-[var(--state-od-text)] flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
          <div className="flex items-start gap-2.5 text-xs">
            <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold">
                Attendance already saved for this date & {sessionType} session
              </p>
              <p className="opacity-90 mt-0.5">
                Open the existing record to edit it instead of creating a duplicate.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => void handleLoadExistingSession()}
            className="min-h-[40px] px-3.5 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold shrink-0"
          >
            Edit Saved Session
          </button>
        </div>
      )}

      {/* Unresolved Manual Entry Warning when in Tap Mode */}
      {entryMode === 'tap' && hasLinkedRoster && manualValidation.hasBlockingErrors && (
        <div className="p-3 rounded-2xl bg-[var(--state-od-bg)] border border-[var(--state-od-border)] text-[var(--state-od-text)] flex items-center justify-between gap-2 text-xs">
          <span>
            Some manual roll entries need attention before saving or sharing.
          </span>
          <button
            type="button"
            onClick={() => handleSwitchEntryMode('manual')}
            className="px-3 py-1.5 rounded-lg bg-[var(--rollio-forest)] text-white font-semibold shrink-0"
          >
            Resolve in Manual Entry
          </button>
        </div>
      )}

      {/* Main Responsive Workspace: Entry Surface on Left + Desktop Summary Panel on Right */}
      <div className="grid grid-cols-1 md:grid-cols-[1fr_290px] lg:grid-cols-[1fr_320px] gap-4 items-start">
        <div className="space-y-3 min-w-0">
          {/* Shared Live Attendance Summary Strip */}
          <div className="sticky top-0 z-20 bg-[var(--bg-app)]/95 backdrop-blur-sm py-1 space-y-2">
            <div
              data-testid="live-summary"
              className="grid grid-cols-4 gap-1.5 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-2 text-center shadow-[var(--shadow-xs)]"
            >
              <div className="py-1">
                <div data-testid="count-on-roll" className="text-base sm:text-lg font-bold tabular-nums leading-tight">
                  {activeSummary.onRoll}
                </div>
                <div className="text-[10px] sm:text-[11px] font-medium text-[var(--text-secondary)]">
                  On Roll
                </div>
              </div>
              <div
                className={`py-1 rounded-xl ${
                  activeSummary.present < 0
                    ? 'bg-[var(--state-absent-bg)] text-[var(--state-absent-text)]'
                    : 'bg-[var(--state-confirmed-bg)]/60 text-[var(--state-confirmed-text)]'
                }`}
              >
                <div data-testid="count-present" className="text-base sm:text-lg font-bold tabular-nums leading-tight">
                  {activeSummary.present}
                </div>
                <div className="text-[10px] sm:text-[11px] font-medium">
                  Present
                </div>
              </div>
              <div className="py-1 rounded-xl bg-[var(--state-absent-bg)]/75 text-[var(--state-absent-text)]">
                <div data-testid="count-absent" className="text-base sm:text-lg font-bold tabular-nums leading-tight">
                  {activeSummary.absent}
                </div>
                <div className="text-[10px] sm:text-[11px] font-medium">
                  Absent
                </div>
              </div>
              <div className="py-1 rounded-xl bg-[var(--state-od-bg)]/80 text-[var(--state-od-text)]">
                <div data-testid="count-od" className="text-base sm:text-lg font-bold tabular-nums leading-tight">
                  {activeSummary.od}
                </div>
                <div className="text-[10px] sm:text-[11px] font-medium">
                  OD
                </div>
              </div>
            </div>

            {/* Mode A (Tap) Quick Toolbar */}
            {entryMode === 'tap' && hasLinkedRoster && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center justify-between gap-1.5">
                  <div
                    role="group"
                    aria-label="Tap marking mode"
                    className="inline-grid grid-cols-2 p-0.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] shrink-0"
                  >
                    <button
                      type="button"
                      data-testid="mode-absent"
                      onClick={() => {
                        markingModeRef.current = 'ABSENT';
                        setMarkingMode('ABSENT');
                      }}
                      className={`min-h-[38px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition ${
                        markingMode === 'ABSENT'
                          ? 'bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] shadow-xs'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Tap: Absent
                    </button>
                    <button
                      type="button"
                      data-testid="mode-od"
                      onClick={() => {
                        markingModeRef.current = 'ON_DUTY';
                        setMarkingMode('ON_DUTY');
                      }}
                      className={`min-h-[38px] px-2.5 sm:px-3 rounded-lg text-xs font-semibold transition ${
                        markingMode === 'ON_DUTY'
                          ? 'bg-[var(--state-od-bg)] text-[var(--state-od-text)] shadow-xs'
                          : 'text-[var(--text-secondary)]'
                      }`}
                    >
                      Tap: OD
                    </button>
                  </div>

                  <div className="flex items-center gap-1 sm:gap-1.5">
                    <button
                      type="button"
                      onClick={handleUndo}
                      disabled={undoStack.length === 0}
                      aria-label="Undo last change"
                      title="Undo"
                      className="min-w-[38px] min-h-[38px] px-2 sm:px-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium inline-flex items-center justify-center gap-1 disabled:opacity-40 hover:bg-[var(--bg-interactive-hover)]"
                    >
                      <Undo2 className="w-4 h-4" />
                      <span className="hidden sm:inline">Undo</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setBulkOpen(true)}
                      aria-label="Bulk roll number entry"
                      title="Bulk entry"
                      className="min-w-[38px] min-h-[38px] px-2 sm:px-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium inline-flex items-center justify-center gap-1 hover:bg-[var(--bg-interactive-hover)]"
                    >
                      <ListPlus className="w-4 h-4" />
                      <span className="hidden sm:inline">Bulk</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setSearchOpen((v) => !v);
                        if (searchOpen) setSearchQuery('');
                      }}
                      aria-label="Search students"
                      title="Search"
                      className={`min-w-[38px] min-h-[38px] px-2 sm:px-2.5 rounded-xl border text-xs font-medium inline-flex items-center justify-center gap-1 ${
                        searchOpen
                          ? 'bg-[var(--rollio-mint-soft)] border-[var(--state-confirmed-border)] text-[var(--rollio-mint-text)]'
                          : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] hover:bg-[var(--bg-interactive-hover)]'
                      }`}
                    >
                      <Search className="w-4 h-4" />
                    </button>

                    <button
                      type="button"
                      onClick={handleMarkAllPresent}
                      disabled={Object.keys(statuses).length === 0}
                      aria-label="Reset all to present"
                      title="Mark all present"
                      className="min-w-[38px] min-h-[38px] px-2 sm:px-2.5 rounded-xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-xs font-medium inline-flex items-center justify-center gap-1 disabled:opacity-40 hover:bg-[var(--bg-interactive-hover)]"
                    >
                      <RotateCcw className="w-4 h-4" />
                    </button>
                  </div>
                </div>

                {searchOpen && (
                  <div className="space-y-2">
                    <div className="relative">
                      <Search className="w-4 h-4 text-[var(--text-muted)] absolute left-3 top-1/2 -translate-y-1/2" />
                      <input
                        type="search"
                        autoFocus
                        value={searchQuery}
                        onChange={(e) => setSearchQuery(e.target.value)}
                        placeholder="Find roll no, register no (e.g. 25AM012), or student name…"
                        className="w-full min-h-[42px] pl-9 pr-9 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-sm focus:outline-none focus:border-[var(--border-focus)]"
                      />
                      {searchQuery && (
                        <button
                          type="button"
                          aria-label="Clear search"
                          onClick={() => setSearchQuery('')}
                          className="absolute right-2 top-1/2 -translate-y-1/2 p-1.5 text-[var(--text-muted)]"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      )}
                    </div>

                    {searchQuery.trim().length > 0 && filteredRoster.length > 0 && (
                      <div className="max-h-36 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] divide-y divide-[var(--border-subtle)]">
                        {filteredRoster.slice(0, 8).map((s) => (
                          <div
                            key={s.enrollmentId}
                            className="px-3 py-1.5 flex items-center justify-between gap-2 text-xs"
                          >
                            <span className="truncate">
                              <strong className="tabular-nums mr-1.5">{s.rollNumber}</strong>
                              {s.fullName}
                            </span>
                            <button
                              type="button"
                              onClick={() => setDetailStudent(s)}
                              className="min-h-[34px] px-2.5 rounded-lg bg-[var(--bg-subtle)] text-[var(--text-primary)] font-semibold inline-flex items-center gap-1 shrink-0 hover:bg-[var(--bg-interactive-hover)]"
                            >
                              <Info className="w-3.5 h-3.5" />
                              <span>Details</span>
                            </button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}
          </div>

          {/* MODE VIEW: Manual Entry OR Tap Roll Numbers */}
          {entryMode === 'manual' ? (
            <ManualAttendancePanel
              roster={roster}
              hasLinkedClass={hasLinkedRoster}
              totalOnRoll={manualTotalOnRoll}
              onTotalOnRollChange={(v) => {
                setManualTotalOnRoll(v);
                setStandaloneSaved(false);
              }}
              absentInput={absentInput}
              onAbsentInputChange={handleAbsentInputChange}
              odInput={odInput}
              onOdInputChange={handleOdInputChange}
              countOnlyMode={countOnlyMode}
              onCountOnlyModeChange={(v) => {
                setCountOnlyMode(v);
                setStandaloneSaved(false);
              }}
              countOnlyAbsent={countOnlyAbsent}
              onCountOnlyAbsentChange={(v) => {
                setCountOnlyAbsent(v);
                setStandaloneSaved(false);
              }}
              countOnlyOd={countOnlyOd}
              onCountOnlyOdChange={(v) => {
                setCountOnlyOd(v);
                setStandaloneSaved(false);
              }}
              validation={manualValidation}
              onRemoveEntry={handleRemoveManualEntry}
              onResolveOverlap={handleResolveOverlap}
              onAppendRosterStudent={handleAppendRosterStudent}
              onShowNotice={(msg) => showToast({ message: msg })}
            />
          ) : loadingRoster ? (
            <div className="p-8 text-center text-sm text-[var(--text-secondary)]">
              Loading roll numbers…
            </div>
          ) : isStandalone ? (
            <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 text-center space-y-3">
              <p className="text-sm font-semibold">Select a class roster to tap roll numbers</p>
              <p className="text-xs text-[var(--text-secondary)] max-w-sm mx-auto">
                Tap Roll Numbers uses your imported student list. You can create a class now or switch to Manual Entry with zero setup.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateClassOpen(true)}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold"
                >
                  Create Class
                </button>
                <button
                  type="button"
                  onClick={() => handleSwitchEntryMode('manual')}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs font-semibold"
                >
                  Use Manual Entry
                </button>
              </div>
            </div>
          ) : roster.length === 0 ? (
            <div className="rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-6 text-center space-y-3">
              <p className="text-sm font-semibold">No active students in {classInfo?.name}</p>
              <p className="text-xs text-[var(--text-secondary)]">
                Import students to tap roll numbers, or switch to Manual Entry.
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                {classInfo && (
                  <button
                    type="button"
                    onClick={() => navigate(`/classes/${classInfo.id}`)}
                    className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] text-white text-xs font-semibold"
                  >
                    Manage Roster
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => handleSwitchEntryMode('manual')}
                  className="min-h-[44px] px-4 rounded-xl bg-[var(--bg-subtle)] text-[var(--text-primary)] text-xs font-semibold"
                >
                  Switch to Manual Entry
                </button>
              </div>
            </div>
          ) : (
            <>
              {rollMigrationConflicts.some((c) => c.classId === selectedClassId) && (
                <div className="rounded-xl border border-[var(--state-od-border)] bg-[var(--state-od-bg)] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs text-[var(--state-od-text)]">
                  <span>Some roll numbers need manual review (duplicate or custom register format).</span>
                  <button
                    type="button"
                    onClick={() => navigate(`/classes/${selectedClassId}`)}
                    className="min-h-[32px] px-2.5 rounded-lg bg-[var(--rollio-forest)] text-white font-semibold shrink-0"
                  >
                    Fix Rolls
                  </button>
                </div>
              )}
              <div
                data-testid="roll-grid"
                className={`grid ${
                  preferences.showNamesInGrid
                    ? 'grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5'
                    : preferences.gridDensity === 'compact'
                      ? 'grid-cols-5 sm:grid-cols-6 md:grid-cols-8 gap-2'
                      : 'grid-cols-5 sm:grid-cols-6 md:grid-cols-7 lg:grid-cols-8 gap-2.5 sm:gap-3'
                }`}
              >
                {filteredRoster.map((student) => (
                  <RollNumberTile
                    key={student.enrollmentId}
                    student={student}
                    status={statuses[student.enrollmentId] ?? 'PRESENT'}
                    showName={preferences.showNamesInGrid}
                    density={preferences.gridDensity ?? 'comfortable'}
                    onTap={handleTileTap}
                    onLongPress={handleTileLongPress}
                  />
                ))}
              </div>
              <div className="flex items-center justify-center gap-2 pt-1 text-[11px] text-[var(--text-muted)]">
                <span>
                  Tap to mark {markingMode === 'ABSENT' ? 'Absent' : 'OD'} • Hold tile for details
                </span>
                <button
                  type="button"
                  onClick={() => setSearchOpen(true)}
                  className="underline font-medium text-[var(--text-secondary)]"
                >
                  Student lookup
                </button>
              </div>
            </>
          )}
        </div>

        {/* Desktop Side Panel */}
        <aside className="hidden md:block sticky top-6 rounded-2xl bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-4 space-y-4 shadow-[var(--shadow-xs)]">
          <div>
            <h2 className="text-sm font-bold text-[var(--text-primary)]">Session Summary</h2>
            <p className="text-xs text-[var(--text-secondary)] mt-0.5 truncate">
              {isStandalone ? manualClassName || 'Quick Formatter' : classInfo?.name} • {sessionType}
            </p>
          </div>

          <div className="space-y-2 text-xs">
            <div className="flex justify-between py-1.5 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-secondary)]">Total on roll</span>
              <span className="font-bold tabular-nums">{activeSummary.onRoll}</span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-secondary)]">Physically Present</span>
              <span className="font-bold tabular-nums text-[var(--state-confirmed-text)]">
                {activeSummary.present}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-secondary)]">Absent</span>
              <span className="font-bold tabular-nums text-[var(--state-absent-text)]">
                {activeSummary.absent}
              </span>
            </div>
            <div className="flex justify-between py-1.5 border-b border-[var(--border-subtle)]">
              <span className="text-[var(--text-secondary)]">On Duty (OD)</span>
              <span className="font-bold tabular-nums text-[var(--state-od-text)]">
                {activeSummary.od}
              </span>
            </div>
            <div className="flex justify-between py-1.5">
              <span className="text-[var(--text-secondary)]">
                {activeSummary.od > 0 && preferences.odPolicy === 'COUNT_AS_PRESENT'
                  ? 'Credited (incl. OD)'
                  : 'Attendance'}
              </span>
              <span className="font-bold tabular-nums">
                {activeSummary.creditedPresent}/{activeSummary.onRoll} ({activeSummary.attendancePercentage}%)
              </span>
            </div>
          </div>

          <div className="space-y-2">
            {!isStandalone && roster.length > 0 && (
              <button
                type="button"
                onClick={handleMarkAllPresent}
                disabled={Object.keys(statuses).length === 0}
                className="w-full min-h-[42px] px-3 rounded-xl border border-[var(--border-subtle)] text-xs font-semibold flex items-center justify-center gap-1.5 hover:bg-[var(--bg-interactive-hover)] disabled:opacity-45"
              >
                <CheckCheck className="w-4 h-4" />
                <span>Mark All Present</span>
              </button>
            )}
            <button
              type="button"
              disabled={reviewBlocked}
              data-testid="review-attendance-desktop"
              onClick={() => void handleOpenPreview()}
              className="w-full min-h-[48px] px-4 rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] text-white text-sm font-semibold flex items-center justify-center gap-1.5 disabled:opacity-50 transition"
            >
              <span>{entryMode === 'manual' ? 'Generate Message' : 'Review & Generate'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </aside>
      </div>

      {/* Mobile Sticky Bottom Action Area */}
      {(isStandalone || roster.length > 0) && (
        <div className="md:hidden fixed inset-x-0 bottom-[calc(60px+env(safe-area-inset-bottom,0px))] z-30 px-3 py-2 bg-[var(--bg-surface)]/95 backdrop-blur-sm border-t border-[var(--border-subtle)] shadow-[var(--shadow-sm)]">
          <div className="flex items-center justify-between gap-3 max-w-lg mx-auto">
            <div className="flex items-center gap-3 text-xs tabular-nums">
              <div>
                <span className="text-[var(--text-muted)]">Abs: </span>
                <strong className="text-[var(--state-absent-text)] text-sm">{activeSummary.absent}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">OD: </span>
                <strong className="text-[var(--state-od-text)] text-sm">{activeSummary.od}</strong>
              </div>
              <div>
                <span className="text-[var(--text-muted)]">Pres: </span>
                <strong className="text-[var(--state-confirmed-text)] text-sm">{activeSummary.present}</strong>
              </div>
            </div>

            <button
              type="button"
              disabled={reviewBlocked}
              data-testid="review-attendance-mobile"
              onClick={() => void handleOpenPreview()}
              className="min-h-[44px] px-4 rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-1.5 disabled:opacity-50 transition"
            >
              <span>{entryMode === 'manual' ? 'Generate Message' : 'Review & Share'}</span>
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
        </div>
      )}

      {/* Long-Press Student Details Bottom Sheet */}
      <StudentDetailsSheet
        student={detailStudent}
        classInfo={classInfo}
        currentStatus={
          detailStudent ? (statuses[detailStudent.enrollmentId] ?? 'PRESENT') : 'PRESENT'
        }
        odPolicy={preferences.odPolicy}
        onClose={() => setDetailStudent(null)}
        onSetStatus={handleSetStudentStatus}
      />

      {/* Bulk Roll Entry Modal */}
      <BulkRollEntryModal
        open={bulkOpen}
        onClose={() => setBulkOpen(false)}
        roster={roster}
        onApply={(ids, status) => {
          const next = { ...statuses };
          for (const id of ids) {
            if (status === 'PRESENT') delete next[id];
            else next[id] = status;
          }
          applyStatuses(next, 'Bulk entry');
          showToast({ message: `Updated ${ids.length} students`, tone: 'success' });
        }}
      />

      {/* Message Preview & Share Sheet */}
      <AttendanceReviewSheet
        open={reviewOpen}
        onClose={() => setReviewOpen(false)}
        isStandalone={isStandalone}
        classNameLabel={isStandalone ? manualClassName.trim() || 'Class' : classInfo?.name ?? 'Class'}
        semesterType={isStandalone ? manualSemester : classInfo?.semesterType ?? 'Even'}
        attendanceDate={attendanceDate}
        sessionType={sessionType}
        dayOrder={dayOrder}
        odPolicy={preferences.odPolicy}
        summary={activeSummary}
        reportStudents={reportStudents}
        countOnlyMode={isStandalone && countOnlyMode}
        initialTemplate={preferences.preferredTemplate}
        onTemplateChange={(tpl) => void updatePrefs({ preferredTemplate: tpl })}
        isSaved={isStandalone ? standaloneSaved : savedFlag}
        saving={saving}
        onSaveAttendance={handleSaveFromReview}
        onCopySuccess={() =>
          showToast({ message: 'Attendance report copied to clipboard.', tone: 'success' })
        }
        onShareNotice={(notice) => showToast({ message: notice })}
      />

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
