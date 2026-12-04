import { db } from './db';
import { DEFAULT_SESSION_TIMINGS, DEFAULT_TIMEZONE } from '../domain/date';
import {
  compareRollNumbers,
  extractRollNumbersForBatch,
  looksLikeFullRegisterNumber,
  normalizeRollKey,
  sortByRollNumber,
  type RollExtractionOptions,
} from '../domain/rollNumbers';
import { computeRecordsSummary } from '../domain/attendance';
import type {
  AcademicCalendarEntry,
  AttendanceDraft,
  AttendanceRecord,
  AttendanceSession,
  AttendanceStatus,
  AttendanceSummary,
  ClassEnrollment,
  FacultyClass,
  ManualQuickDraft,
  OdPolicy,
  RosterStudent,
  SessionType,
  StandaloneAttendanceReport,
  Student,
  SyncQueueItem,
  UserPreferences,
} from '../domain/types';

export const LOCAL_OWNER_ID = 'local';

export function createUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, (c) => {
    const r = (Math.random() * 16) | 0;
    const v = c === 'x' ? r : (r & 0x3) | 0x8;
    return v.toString(16);
  });
}

function nowIso(): string {
  return new Date().toISOString();
}

export function makeDraftId(
  ownerId: string,
  classId: string,
  attendanceDate: string,
  sessionType: SessionType,
): string {
  return `${ownerId}:${classId}:${attendanceDate}:${sessionType}`;
}

export function defaultPreferences(ownerId: string): UserPreferences {
  return {
    ownerId,
    theme: 'system',
    timezone: DEFAULT_TIMEZONE,
    defaultSession: 'AUTO',
    sessionTimings: { ...DEFAULT_SESSION_TIMINGS },
    preferredTemplate: 'college',
    hapticsEnabled: true,
    odPolicy: 'COUNT_AS_PRESENT',
    showNamesInGrid: false,
    gridDensity: 'comfortable',
    reducedMotion: false,
    preferredEntryMode: 'tap',
    autoSaveManualReports: false,
    lastClassId: null,
    onboardingCompleted: false,
    cloudSyncEnabled: ownerId !== LOCAL_OWNER_ID,
    updatedAt: nowIso(),
  };
}

async function enqueueSync(
  ownerId: string,
  entityType: SyncQueueItem['entityType'],
  entityId: string,
  payload: unknown,
): Promise<void> {
  if (ownerId === LOCAL_OWNER_ID) return;
  const prefs = await getPreferences(ownerId);
  if (!prefs.cloudSyncEnabled) return;

  const existing = await db.syncQueue
    .where('ownerId')
    .equals(ownerId)
    .filter((item) => item.entityType === entityType && item.entityId === entityId)
    .first();

  const ts = nowIso();
  if (existing) {
    await db.syncQueue.update(existing.id, {
      payload,
      updatedAt: ts,
      lastError: null,
    });
  } else {
    await db.syncQueue.add({
      id: createUuid(),
      ownerId,
      entityType,
      entityId,
      payload,
      attempts: 0,
      lastError: null,
      createdAt: ts,
      updatedAt: ts,
    });
  }
}

/* ---------------- Preferences ---------------- */

export async function getPreferences(ownerId: string): Promise<UserPreferences> {
  const existing = await db.preferences.get(ownerId);
  if (existing) return existing;
  const defaults = defaultPreferences(ownerId);
  await db.preferences.put(defaults);
  return defaults;
}

export async function updatePreferences(
  ownerId: string,
  patch: Partial<Omit<UserPreferences, 'ownerId'>>,
): Promise<UserPreferences> {
  const current = await getPreferences(ownerId);
  const next: UserPreferences = {
    ...current,
    ...patch,
    ownerId,
    updatedAt: nowIso(),
  };
  await db.preferences.put(next);
  await enqueueSync(ownerId, 'preferences', ownerId, next);
  return next;
}

/* ---------------- Classes ---------------- */

export interface ClassWithCount extends FacultyClass {
  studentCount: number;
}

export async function listClasses(
  ownerId: string,
  includeArchived: boolean = false,
): Promise<ClassWithCount[]> {
  const all = await db.classes.where('ownerId').equals(ownerId).toArray();
  const filtered = includeArchived ? all : all.filter((c) => c.archivedAt === null);

  const enrollments = await db.enrollments.where('ownerId').equals(ownerId).toArray();
  const countByClass = new Map<string, number>();
  for (const e of enrollments) {
    if (e.leftAt === null) {
      countByClass.set(e.classId, (countByClass.get(e.classId) ?? 0) + 1);
    }
  }

  return filtered
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((c) => ({
      ...c,
      studentCount: countByClass.get(c.id) ?? 0,
    }));
}

export async function getClassById(ownerId: string, classId: string): Promise<FacultyClass | null> {
  const cls = await db.classes.get(classId);
  if (!cls || cls.ownerId !== ownerId) return null;
  return cls;
}

export interface CreateClassInput {
  name: string;
  department?: string;
  academicYear?: string;
  yearOfStudy?: number;
  section?: string;
  semesterNumber?: number;
  semesterType?: 'Odd' | 'Even';
  sessionTypes?: SessionType[];
  dayOrderCycle?: number;
  description?: string;
  isDemo?: boolean;
}

export async function createClass(ownerId: string, input: CreateClassInput): Promise<FacultyClass> {
  const name = input.name.trim();
  if (!name) throw new Error('Class name is required.');

  const ts = nowIso();
  const cls: FacultyClass = {
    id: createUuid(),
    ownerId,
    name,
    department: (input.department ?? '').trim(),
    academicYear: (input.academicYear ?? '').trim(),
    yearOfStudy: input.yearOfStudy ?? 1,
    section: (input.section ?? '').trim(),
    semesterNumber: input.semesterNumber ?? 1,
    semesterType: input.semesterType ?? 'Even',
    sessionTypes: input.sessionTypes && input.sessionTypes.length > 0 ? input.sessionTypes : ['FN', 'AN'],
    dayOrderCycle: input.dayOrderCycle ?? 6,
    description: (input.description ?? '').trim(),
    isDemo: input.isDemo ?? false,
    archivedAt: null,
    createdAt: ts,
    updatedAt: ts,
  };

  await db.classes.add(cls);
  await enqueueSync(ownerId, 'class', cls.id, cls);
  return cls;
}

export async function updateClass(
  ownerId: string,
  classId: string,
  patch: Partial<CreateClassInput>,
): Promise<FacultyClass> {
  const existing = await getClassById(ownerId, classId);
  if (!existing) throw new Error('Class not found.');

  const updated: FacultyClass = {
    ...existing,
    ...patch,
    name: patch.name !== undefined ? patch.name.trim() : existing.name,
    department: patch.department !== undefined ? patch.department.trim() : existing.department,
    academicYear: patch.academicYear !== undefined ? patch.academicYear.trim() : existing.academicYear,
    section: patch.section !== undefined ? patch.section.trim() : existing.section,
    description: patch.description !== undefined ? patch.description.trim() : existing.description,
    updatedAt: nowIso(),
  };

  if (!updated.name) throw new Error('Class name cannot be empty.');
  await db.classes.put(updated);
  await enqueueSync(ownerId, 'class', updated.id, updated);
  return updated;
}

export async function archiveClass(ownerId: string, classId: string): Promise<void> {
  const existing = await getClassById(ownerId, classId);
  if (!existing) throw new Error('Class not found.');
  const updated: FacultyClass = {
    ...existing,
    archivedAt: nowIso(),
    updatedAt: nowIso(),
  };
  await db.classes.put(updated);
  await enqueueSync(ownerId, 'class', updated.id, updated);
}

export async function restoreClass(ownerId: string, classId: string): Promise<void> {
  const existing = await getClassById(ownerId, classId);
  if (!existing) throw new Error('Class not found.');
  const updated: FacultyClass = {
    ...existing,
    archivedAt: null,
    updatedAt: nowIso(),
  };
  await db.classes.put(updated);
  await enqueueSync(ownerId, 'class', updated.id, updated);
}

export async function duplicateClassConfig(
  ownerId: string,
  sourceClassId: string,
  newName?: string,
): Promise<FacultyClass> {
  const source = await getClassById(ownerId, sourceClassId);
  if (!source) throw new Error('Source class not found.');

  return createClass(ownerId, {
    name: newName?.trim() || `${source.name} (Copy)`,
    department: source.department,
    academicYear: source.academicYear,
    yearOfStudy: source.yearOfStudy,
    section: source.section,
    semesterNumber: source.semesterNumber,
    semesterType: source.semesterType,
    sessionTypes: [...source.sessionTypes],
    dayOrderCycle: source.dayOrderCycle,
    description: source.description,
  });
}

/* ---------------- Students & Roster ---------------- */

export async function listRoster(
  ownerId: string,
  classId: string,
  includeArchived: boolean = false,
): Promise<RosterStudent[]> {
  const enrollments = await db.enrollments
    .where('[ownerId+classId]')
    .equals([ownerId, classId])
    .toArray();

  const relevant = includeArchived ? enrollments : enrollments.filter((e) => e.leftAt === null);
  if (relevant.length === 0) return [];

  const studentIds = relevant.map((e) => e.studentId);
  const students = await db.students.bulkGet(studentIds);
  const studentMap = new Map<string, Student>();
  for (const s of students) {
    if (s && s.ownerId === ownerId) {
      studentMap.set(s.id, s);
    }
  }

  const roster: RosterStudent[] = [];
  for (const e of relevant) {
    const s = studentMap.get(e.studentId);
    if (!s) continue;
    roster.push({
      enrollmentId: e.id,
      studentId: s.id,
      classId: e.classId,
      rollNumber: e.rollNumber,
      fullName: s.fullName,
      registerNumber: s.registerNumber,
      photoDataUrl: s.photoDataUrl ?? null,
      enrolledAt: e.enrolledAt,
      leftAt: e.leftAt,
    });
  }

  return sortByRollNumber(roster);
}

export interface AddStudentInput {
  rollNumber: string;
  fullName: string;
  registerNumber?: string | null;
  isDemo?: boolean;
}

export async function addStudentToClass(
  ownerId: string,
  classId: string,
  input: AddStudentInput,
): Promise<RosterStudent> {
  const cls = await getClassById(ownerId, classId);
  if (!cls) throw new Error('Class not found.');

  const rollNumber = input.rollNumber.trim();
  const fullName = input.fullName.trim();
  const registerNumber = input.registerNumber?.trim() || null;

  if (!rollNumber) throw new Error('Roll number is required.');
  if (!fullName) throw new Error('Student name is required.');

  const activeRoster = await listRoster(ownerId, classId, false);
  const key = normalizeRollKey(rollNumber);
  if (activeRoster.some((r) => normalizeRollKey(r.rollNumber) === key)) {
    throw new Error(`Roll number "${rollNumber}" already exists in ${cls.name}.`);
  }

  const ts = nowIso();
  const student: Student = {
    id: createUuid(),
    ownerId,
    fullName,
    registerNumber,
    isDemo: input.isDemo ?? false,
    createdAt: ts,
    updatedAt: ts,
  };
  const enrollment: ClassEnrollment = {
    id: createUuid(),
    ownerId,
    classId,
    studentId: student.id,
    rollNumber,
    enrolledAt: ts,
    leftAt: null,
    createdAt: ts,
    updatedAt: ts,
  };

  await db.transaction('rw', db.students, db.enrollments, async () => {
    await db.students.add(student);
    await db.enrollments.add(enrollment);
  });

  await enqueueSync(ownerId, 'student', student.id, student);
  await enqueueSync(ownerId, 'enrollment', enrollment.id, enrollment);

  return {
    enrollmentId: enrollment.id,
    studentId: student.id,
    classId,
    rollNumber,
    fullName,
    registerNumber,
    photoDataUrl: null,
    enrolledAt: ts,
    leftAt: null,
  };
}

export async function importStudentsBatch(
  ownerId: string,
  classId: string,
  rows: readonly AddStudentInput[],
): Promise<{ importedCount: number; skippedRolls: string[] }> {
  const cls = await getClassById(ownerId, classId);
  if (!cls) throw new Error('Class not found.');

  const activeRoster = await listRoster(ownerId, classId, false);
  const seenKeys = new Set(activeRoster.map((r) => normalizeRollKey(r.rollNumber)));

  const studentsToAdd: Student[] = [];
  const enrollmentsToAdd: ClassEnrollment[] = [];
  const skippedRolls: string[] = [];
  const ts = nowIso();

  for (const row of rows) {
    const rollNumber = row.rollNumber.trim();
    const fullName = row.fullName.trim();
    const registerNumber = row.registerNumber?.trim() || null;

    if (!rollNumber || !fullName) continue;
    const key = normalizeRollKey(rollNumber);
    if (seenKeys.has(key)) {
      skippedRolls.push(rollNumber);
      continue;
    }
    seenKeys.add(key);

    const studentId = createUuid();
    studentsToAdd.push({
      id: studentId,
      ownerId,
      fullName,
      registerNumber,
      isDemo: row.isDemo ?? false,
      createdAt: ts,
      updatedAt: ts,
    });
    enrollmentsToAdd.push({
      id: createUuid(),
      ownerId,
      classId,
      studentId,
      rollNumber,
      enrolledAt: ts,
      leftAt: null,
      createdAt: ts,
      updatedAt: ts,
    });
  }

  if (studentsToAdd.length > 0) {
    await db.transaction('rw', db.students, db.enrollments, async () => {
      await db.students.bulkAdd(studentsToAdd);
      await db.enrollments.bulkAdd(enrollmentsToAdd);
    });

    for (const s of studentsToAdd) {
      await enqueueSync(ownerId, 'student', s.id, s);
    }
    for (const e of enrollmentsToAdd) {
      await enqueueSync(ownerId, 'enrollment', e.id, e);
    }
  }

  return { importedCount: studentsToAdd.length, skippedRolls };
}

export async function updateRosterStudent(
  ownerId: string,
  enrollmentId: string,
  patch: { rollNumber: string; fullName: string; registerNumber: string | null },
): Promise<void> {
  const enrollment = await db.enrollments.get(enrollmentId);
  if (!enrollment || enrollment.ownerId !== ownerId) {
    throw new Error('Enrollment record not found.');
  }
  const student = await db.students.get(enrollment.studentId);
  if (!student || student.ownerId !== ownerId) {
    throw new Error('Student record not found.');
  }

  const rollNumber = patch.rollNumber.trim();
  const fullName = patch.fullName.trim();
  const registerNumber = patch.registerNumber?.trim() || null;

  if (!rollNumber) throw new Error('Roll number cannot be empty.');
  if (!fullName) throw new Error('Student name cannot be empty.');

  if (normalizeRollKey(rollNumber) !== normalizeRollKey(enrollment.rollNumber)) {
    const activeRoster = await listRoster(ownerId, enrollment.classId, false);
    if (
      activeRoster.some(
        (r) => r.enrollmentId !== enrollmentId && normalizeRollKey(r.rollNumber) === normalizeRollKey(rollNumber),
      )
    ) {
      throw new Error(`Roll number "${rollNumber}" is already assigned in this class.`);
    }
  }

  const ts = nowIso();
  const updatedStudent: Student = {
    ...student,
    fullName,
    registerNumber,
    updatedAt: ts,
  };
  const updatedEnrollment: ClassEnrollment = {
    ...enrollment,
    rollNumber,
    updatedAt: ts,
  };

  await db.transaction('rw', db.students, db.enrollments, async () => {
    await db.students.put(updatedStudent);
    await db.enrollments.put(updatedEnrollment);
  });

  await enqueueSync(ownerId, 'student', updatedStudent.id, updatedStudent);
  await enqueueSync(ownerId, 'enrollment', updatedEnrollment.id, updatedEnrollment);
}

export async function archiveEnrollment(ownerId: string, enrollmentId: string): Promise<void> {
  const enrollment = await db.enrollments.get(enrollmentId);
  if (!enrollment || enrollment.ownerId !== ownerId) throw new Error('Enrollment not found.');
  const updated: ClassEnrollment = {
    ...enrollment,
    leftAt: nowIso(),
    updatedAt: nowIso(),
  };
  await db.enrollments.put(updated);
  await enqueueSync(ownerId, 'enrollment', updated.id, updated);
}

export async function restoreEnrollment(ownerId: string, enrollmentId: string): Promise<void> {
  const enrollment = await db.enrollments.get(enrollmentId);
  if (!enrollment || enrollment.ownerId !== ownerId) throw new Error('Enrollment not found.');

  const activeRoster = await listRoster(ownerId, enrollment.classId, false);
  if (activeRoster.some((r) => normalizeRollKey(r.rollNumber) === normalizeRollKey(enrollment.rollNumber))) {
    throw new Error(`Roll number "${enrollment.rollNumber}" is already taken by an active student.`);
  }

  const updated: ClassEnrollment = {
    ...enrollment,
    leftAt: null,
    updatedAt: nowIso(),
  };
  await db.enrollments.put(updated);
  await enqueueSync(ownerId, 'enrollment', updated.id, updated);
}

/* ---------------- Academic Calendar ---------------- */

export async function listCalendarEntries(
  ownerId: string,
  classId: string,
): Promise<AcademicCalendarEntry[]> {
  const entries = await db.calendar
    .where('[ownerId+classId+calendarDate]')
    .between([ownerId, classId, ''], [ownerId, classId, '\uffff'])
    .toArray();
  return entries.sort((a, b) => b.calendarDate.localeCompare(a.calendarDate));
}

export async function getCalendarEntryForDate(
  ownerId: string,
  classId: string,
  calendarDate: string,
): Promise<AcademicCalendarEntry | null> {
  const entry = await db.calendar
    .where('[ownerId+classId+calendarDate]')
    .equals([ownerId, classId, calendarDate])
    .first();
  return entry ?? null;
}

export async function upsertCalendarEntry(
  ownerId: string,
  classId: string,
  calendarDate: string,
  isWorkingDay: boolean,
  dayOrder: number | null,
): Promise<AcademicCalendarEntry> {
  const existing = await getCalendarEntryForDate(ownerId, classId, calendarDate);
  const ts = nowIso();
  const entry: AcademicCalendarEntry = {
    id: existing?.id ?? createUuid(),
    ownerId,
    classId,
    calendarDate,
    isWorkingDay,
    dayOrder: isWorkingDay ? dayOrder : null,
    createdAt: existing?.createdAt ?? ts,
    updatedAt: ts,
  };
  await db.calendar.put(entry);
  await enqueueSync(ownerId, 'calendar', entry.id, entry);
  return entry;
}

export async function deleteCalendarEntry(ownerId: string, entryId: string): Promise<void> {
  const existing = await db.calendar.get(entryId);
  if (!existing || existing.ownerId !== ownerId) return;
  await db.calendar.delete(entryId);
}

/* ---------------- Drafts ---------------- */

export async function getDraft(
  ownerId: string,
  classId: string,
  attendanceDate: string,
  sessionType: SessionType,
): Promise<AttendanceDraft | null> {
  const id = makeDraftId(ownerId, classId, attendanceDate, sessionType);
  const draft = await db.drafts.get(id);
  return draft ?? null;
}

export async function saveDraft(draft: AttendanceDraft): Promise<void> {
  await db.drafts.put({
    ...draft,
    updatedAt: nowIso(),
  });
}

export async function deleteDraft(
  ownerId: string,
  classId: string,
  attendanceDate: string,
  sessionType: SessionType,
): Promise<void> {
  const id = makeDraftId(ownerId, classId, attendanceDate, sessionType);
  await db.drafts.delete(id);
}

export async function listDrafts(ownerId: string): Promise<AttendanceDraft[]> {
  const drafts = await db.drafts.where('ownerId').equals(ownerId).toArray();
  return drafts
    .filter((d) => Object.keys(d.statusesByEnrollmentId).length > 0)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
}

/* ---------------- Standalone Quick Formatter Drafts & Personal Reports ---------------- */

export function makeManualQuickDraftId(ownerId: string): string {
  return `${ownerId}:quick-formatter`;
}

export async function getManualQuickDraft(ownerId: string): Promise<ManualQuickDraft | null> {
  const draft = await db.manualDrafts.get(makeManualQuickDraftId(ownerId));
  return draft ?? null;
}

export async function saveManualQuickDraft(
  ownerId: string,
  draft: Omit<ManualQuickDraft, 'id' | 'ownerId' | 'updatedAt'>,
): Promise<ManualQuickDraft> {
  const next: ManualQuickDraft = {
    ...draft,
    id: makeManualQuickDraftId(ownerId),
    ownerId,
    updatedAt: nowIso(),
  };
  await db.manualDrafts.put(next);
  return next;
}

export async function deleteManualQuickDraft(ownerId: string): Promise<void> {
  await db.manualDrafts.delete(makeManualQuickDraftId(ownerId));
}

export async function saveStandaloneReport(
  ownerId: string,
  input: Omit<StandaloneAttendanceReport, 'id' | 'ownerId' | 'createdAt' | 'updatedAt'>,
): Promise<StandaloneAttendanceReport> {
  const ts = nowIso();
  const report: StandaloneAttendanceReport = {
    ...input,
    id: createUuid(),
    ownerId,
    createdAt: ts,
    updatedAt: ts,
  };
  await db.manualReports.put(report);
  return report;
}

export async function listStandaloneReports(
  ownerId: string,
  filters?: {
    attendanceDate?: string;
    sessionType?: SessionType | 'ALL';
  },
): Promise<StandaloneAttendanceReport[]> {
  let reports = await db.manualReports.where('ownerId').equals(ownerId).toArray();
  if (filters?.attendanceDate) {
    reports = reports.filter((r) => r.attendanceDate === filters.attendanceDate);
  }
  if (filters?.sessionType && filters.sessionType !== 'ALL') {
    reports = reports.filter((r) => r.sessionType === filters.sessionType);
  }
  return reports.sort((a, b) => {
    const dateDiff = b.attendanceDate.localeCompare(a.attendanceDate);
    if (dateDiff !== 0) return dateDiff;
    return b.createdAt.localeCompare(a.createdAt);
  });
}

export async function deleteStandaloneReport(ownerId: string, reportId: string): Promise<void> {
  const existing = await db.manualReports.get(reportId);
  if (!existing || existing.ownerId !== ownerId) return;
  await db.manualReports.delete(reportId);
}

/* ---------------- Attendance Sessions & Records ---------------- */

export async function findSessionForSlot(
  ownerId: string,
  classId: string,
  attendanceDate: string,
  sessionType: SessionType,
): Promise<AttendanceSession | null> {
  const found = await db.sessions
    .where('[ownerId+classId+attendanceDate+sessionType]')
    .equals([ownerId, classId, attendanceDate, sessionType])
    .first();
  return found ?? null;
}

export interface FinalizeSessionInput {
  ownerId: string;
  sessionId?: string | null;
  classInfo: FacultyClass;
  attendanceDate: string;
  sessionType: SessionType;
  dayOrder: number | null;
  odPolicy: OdPolicy;
  roster: readonly RosterStudent[];
  statusesByEnrollmentId: Readonly<Record<string, AttendanceStatus>>;
}

export async function finalizeAttendanceSession(
  input: FinalizeSessionInput,
): Promise<{ session: AttendanceSession; records: AttendanceRecord[] }> {
  const { ownerId, classInfo, attendanceDate, sessionType, dayOrder, odPolicy, roster } = input;
  if (roster.length === 0) {
    throw new Error('Cannot save attendance for an empty class roster.');
  }

  const ts = nowIso();
  const existingSlot = await findSessionForSlot(ownerId, classInfo.id, attendanceDate, sessionType);
  if (existingSlot && input.sessionId && existingSlot.id !== input.sessionId) {
    throw new Error(
      `An attendance session for ${classInfo.name} on ${attendanceDate} (${sessionType}) already exists.`,
    );
  }

  const sessionId = existingSlot?.id ?? input.sessionId ?? createUuid();
  const expectedRevision = existingSlot?.syncState === 'synced' ? (existingSlot.revision ?? 1) : null;
  const session: AttendanceSession = {
    id: sessionId,
    ownerId,
    classId: classInfo.id,
    attendanceDate,
    sessionType,
    dayOrder,
    sessionStatus: 'FINALIZED',
    semesterSnapshot: `${classInfo.semesterType} Sem`,
    classNameSnapshot: classInfo.name,
    odPolicySnapshot: odPolicy,
    finalizedAt: ts,
    revision: existingSlot?.revision ?? 1,
    syncState: ownerId === LOCAL_OWNER_ID ? 'local' : 'pending',
    syncError: null,
    createdAt: existingSlot?.createdAt ?? ts,
    updatedAt: ts,
  };

  const existingRecords = await db.records.where('sessionId').equals(sessionId).toArray();
  const existingByEnrollment = new Map(existingRecords.map((r) => [r.enrollmentId, r]));

  const records: AttendanceRecord[] = roster.map((student) => {
    const prev = existingByEnrollment.get(student.enrollmentId);
    return {
      id: prev?.id ?? createUuid(),
      ownerId,
      sessionId,
      enrollmentId: student.enrollmentId,
      studentNameSnapshot: student.fullName,
      rollNumberSnapshot: student.rollNumber,
      attendanceStatus: input.statusesByEnrollmentId[student.enrollmentId] ?? 'PRESENT',
      createdAt: prev?.createdAt ?? ts,
      updatedAt: ts,
    };
  });

  await db.transaction('rw', db.sessions, db.records, db.drafts, async () => {
    await db.sessions.put(session);
    await db.records.where('sessionId').equals(sessionId).delete();
    await db.records.bulkAdd(records);
    await db.drafts.delete(makeDraftId(ownerId, classInfo.id, attendanceDate, sessionType));
  });

  await enqueueSync(ownerId, 'session', session.id, { session, records, expectedRevision });

  return { session, records };
}

export interface SessionWithSummary {
  session: AttendanceSession;
  records: AttendanceRecord[];
  summary: AttendanceSummary;
}

export async function listSessionsWithSummaries(
  ownerId: string,
  filters?: {
    classId?: string;
    attendanceDate?: string;
    sessionType?: SessionType | 'ALL';
  },
): Promise<SessionWithSummary[]> {
  let sessions = await db.sessions.where('ownerId').equals(ownerId).toArray();

  if (filters?.classId && filters.classId !== 'ALL') {
    sessions = sessions.filter((s) => s.classId === filters.classId);
  }
  if (filters?.attendanceDate) {
    sessions = sessions.filter((s) => s.attendanceDate === filters.attendanceDate);
  }
  if (filters?.sessionType && filters.sessionType !== 'ALL') {
    sessions = sessions.filter((s) => s.sessionType === filters.sessionType);
  }

  sessions.sort((a, b) => {
    const dateDiff = b.attendanceDate.localeCompare(a.attendanceDate);
    if (dateDiff !== 0) return dateDiff;
    if (a.sessionType !== b.sessionType) return a.sessionType === 'AN' ? -1 : 1;
    return b.updatedAt.localeCompare(a.updatedAt);
  });

  if (sessions.length === 0) return [];

  const sessionIds = sessions.map((s) => s.id);
  const allRecords = await db.records.where('sessionId').anyOf(sessionIds).toArray();
  const recordsBySession = new Map<string, AttendanceRecord[]>();
  for (const r of allRecords) {
    const arr = recordsBySession.get(r.sessionId) ?? [];
    arr.push(r);
    recordsBySession.set(r.sessionId, arr);
  }

  return sessions.map((session) => {
    const recs = (recordsBySession.get(session.id) ?? []).sort((a, b) =>
      compareRollNumbers(a.rollNumberSnapshot, b.rollNumberSnapshot),
    );
    return {
      session,
      records: recs,
      summary: computeRecordsSummary(recs, session.odPolicySnapshot),
    };
  });
}

export async function getSessionWithRecords(
  ownerId: string,
  sessionId: string,
): Promise<SessionWithSummary | null> {
  const session = await db.sessions.get(sessionId);
  if (!session || session.ownerId !== ownerId) return null;
  const records = (await db.records.where('sessionId').equals(sessionId).toArray()).sort((a, b) =>
    compareRollNumbers(a.rollNumberSnapshot, b.rollNumberSnapshot),
  );
  return {
    session,
    records,
    summary: computeRecordsSummary(records, session.odPolicySnapshot),
  };
}

export async function deleteAttendanceSession(ownerId: string, sessionId: string): Promise<void> {
  const existing = await db.sessions.get(sessionId);
  if (!existing || existing.ownerId !== ownerId) return;

  await db.transaction('rw', db.sessions, db.records, async () => {
    await db.records.where('sessionId').equals(sessionId).delete();
    await db.sessions.delete(sessionId);
  });

  await enqueueSync(ownerId, 'delete_session', sessionId, { id: sessionId });
}

export interface StudentHistoryItem {
  sessionId: string;
  attendanceDate: string;
  sessionType: SessionType;
  dayOrder: number | null;
  status: AttendanceStatus;
  odPolicy: OdPolicy;
}

export async function getStudentAttendanceHistory(
  ownerId: string,
  classId: string,
  enrollmentId: string,
): Promise<StudentHistoryItem[]> {
  const records = await db.records
    .where('enrollmentId')
    .equals(enrollmentId)
    .filter((r) => r.ownerId === ownerId)
    .toArray();

  if (records.length === 0) return [];

  const sessionIds = records.map((r) => r.sessionId);
  const sessions = await db.sessions.bulkGet(sessionIds);
  const sessionMap = new Map<string, AttendanceSession>();
  for (const s of sessions) {
    if (s && s.ownerId === ownerId && s.classId === classId) {
      sessionMap.set(s.id, s);
    }
  }

  const items: StudentHistoryItem[] = [];
  for (const r of records) {
    const s = sessionMap.get(r.sessionId);
    if (!s) continue;
    items.push({
      sessionId: s.id,
      attendanceDate: s.attendanceDate,
      sessionType: s.sessionType,
      dayOrder: s.dayOrder,
      status: r.attendanceStatus,
      odPolicy: s.odPolicySnapshot,
    });
  }

  return items.sort((a, b) => {
    const dateDiff = b.attendanceDate.localeCompare(a.attendanceDate);
    if (dateDiff !== 0) return dateDiff;
    return a.sessionType === 'AN' ? -1 : 1;
  });
}

/* ---------------- Local-to-Account Migration & Sync Status ---------------- */

export async function countLocalRecords(): Promise<{
  classes: number;
  students: number;
  sessions: number;
}> {
  const [classes, students, sessions] = await Promise.all([
    db.classes.where('ownerId').equals(LOCAL_OWNER_ID).count(),
    db.students.where('ownerId').equals(LOCAL_OWNER_ID).count(),
    db.sessions.where('ownerId').equals(LOCAL_OWNER_ID).count(),
  ]);
  return { classes, students, sessions };
}

export async function getStorageOverview(ownerId: string): Promise<{
  classes: number;
  students: number;
  sessions: number;
  drafts: number;
  manualReports: number;
}> {
  const [classes, students, sessions, drafts, manualReports] = await Promise.all([
    db.classes.where('ownerId').equals(ownerId).count(),
    db.students.where('ownerId').equals(ownerId).count(),
    db.sessions.where('ownerId').equals(ownerId).count(),
    db.drafts.where('ownerId').equals(ownerId).count(),
    db.manualReports.where('ownerId').equals(ownerId).count(),
  ]);
  return { classes, students, sessions, drafts, manualReports };
}

export async function getPendingSyncCount(ownerId: string): Promise<number> {
  if (ownerId === LOCAL_OWNER_ID) return 0;
  return db.syncQueue.where('ownerId').equals(ownerId).count();
}

export async function migrateLocalDataToAccount(targetOwnerId: string): Promise<{
  migratedClasses: number;
  migratedSessions: number;
}> {
  if (!targetOwnerId || targetOwnerId === LOCAL_OWNER_ID) {
    throw new Error('Valid authenticated user ID is required for migration.');
  }

  const [localClasses, localStudents, localEnrollments, localSessions, localRecords, localCalendar] =
    await Promise.all([
      db.classes.where('ownerId').equals(LOCAL_OWNER_ID).toArray(),
      db.students.where('ownerId').equals(LOCAL_OWNER_ID).toArray(),
      db.enrollments.where('ownerId').equals(LOCAL_OWNER_ID).toArray(),
      db.sessions.where('ownerId').equals(LOCAL_OWNER_ID).toArray(),
      db.records.where('ownerId').equals(LOCAL_OWNER_ID).toArray(),
      db.calendar.where('ownerId').equals(LOCAL_OWNER_ID).toArray(),
    ]);

  if (localClasses.length === 0 && localSessions.length === 0) {
    return { migratedClasses: 0, migratedSessions: 0 };
  }

  const ts = nowIso();
  const classIdMap = new Map<string, string>();
  const studentIdMap = new Map<string, string>();
  const enrollmentIdMap = new Map<string, string>();

  const existingTargetClasses = await db.classes.where('ownerId').equals(targetOwnerId).toArray();
  const existingTargetSessions = await db.sessions.where('ownerId').equals(targetOwnerId).toArray();

  let migratedClasses = 0;
  let migratedSessions = 0;

  await db.transaction(
    'rw',
    [db.classes, db.students, db.enrollments, db.sessions, db.records, db.calendar, db.drafts, db.syncQueue],
    async () => {
      for (const c of localClasses) {
        const dup = existingTargetClasses.find(
          (tc) =>
            tc.id === c.id ||
            (tc.name.toLowerCase() === c.name.toLowerCase() &&
              tc.semesterType === c.semesterType &&
              tc.academicYear === c.academicYear),
        );
        if (dup) {
          classIdMap.set(c.id, dup.id);
        } else {
          const newId = c.id;
          classIdMap.set(c.id, newId);
          const migrated: FacultyClass = { ...c, id: newId, ownerId: targetOwnerId, updatedAt: ts };
          await db.classes.put(migrated);
          migratedClasses += 1;
          await db.syncQueue.add({
            id: createUuid(),
            ownerId: targetOwnerId,
            entityType: 'class',
            entityId: migrated.id,
            payload: migrated,
            attempts: 0,
            lastError: null,
            createdAt: ts,
            updatedAt: ts,
          });
        }
      }

      for (const s of localStudents) {
        studentIdMap.set(s.id, s.id);
        const existingStudent = await db.students.get(s.id);
        if (!existingStudent || existingStudent.ownerId === LOCAL_OWNER_ID) {
          const migrated: Student = { ...s, ownerId: targetOwnerId, updatedAt: ts };
          await db.students.put(migrated);
          await db.syncQueue.add({
            id: createUuid(),
            ownerId: targetOwnerId,
            entityType: 'student',
            entityId: migrated.id,
            payload: migrated,
            attempts: 0,
            lastError: null,
            createdAt: ts,
            updatedAt: ts,
          });
        }
      }

      for (const e of localEnrollments) {
        const mappedClassId = classIdMap.get(e.classId) ?? e.classId;
        const existingInClass = await db.enrollments
          .where('[ownerId+classId]')
          .equals([targetOwnerId, mappedClassId])
          .toArray();
        const dup = existingInClass.find(
          (te) =>
            te.id === e.id ||
            (te.leftAt === null && normalizeRollKey(te.rollNumber) === normalizeRollKey(e.rollNumber)),
        );
        if (dup) {
          enrollmentIdMap.set(e.id, dup.id);
        } else {
          enrollmentIdMap.set(e.id, e.id);
          const migrated: ClassEnrollment = {
            ...e,
            ownerId: targetOwnerId,
            classId: mappedClassId,
            updatedAt: ts,
          };
          await db.enrollments.put(migrated);
          await db.syncQueue.add({
            id: createUuid(),
            ownerId: targetOwnerId,
            entityType: 'enrollment',
            entityId: migrated.id,
            payload: migrated,
            attempts: 0,
            lastError: null,
            createdAt: ts,
            updatedAt: ts,
          });
        }
      }

      for (const sess of localSessions) {
        const mappedClassId = classIdMap.get(sess.classId) ?? sess.classId;
        const dup = existingTargetSessions.find(
          (tsess) =>
            tsess.id === sess.id ||
            (tsess.classId === mappedClassId &&
              tsess.attendanceDate === sess.attendanceDate &&
              tsess.sessionType === sess.sessionType),
        );
        if (dup) continue;

        const sessionRecords = localRecords
          .filter((r) => r.sessionId === sess.id)
          .map((r) => ({
            ...r,
            ownerId: targetOwnerId,
            enrollmentId: enrollmentIdMap.get(r.enrollmentId) ?? r.enrollmentId,
            updatedAt: ts,
          }));

        const migratedSession: AttendanceSession = {
          ...sess,
          ownerId: targetOwnerId,
          classId: mappedClassId,
          syncState: 'pending',
          updatedAt: ts,
        };

        await db.sessions.put(migratedSession);
        if (sessionRecords.length > 0) {
          await db.records.bulkPut(sessionRecords);
        }
        migratedSessions += 1;

        await db.syncQueue.add({
          id: createUuid(),
          ownerId: targetOwnerId,
          entityType: 'session',
          entityId: migratedSession.id,
          payload: { session: migratedSession, records: sessionRecords },
          attempts: 0,
          lastError: null,
          createdAt: ts,
          updatedAt: ts,
        });
      }

      for (const cal of localCalendar) {
        const mappedClassId = classIdMap.get(cal.classId) ?? cal.classId;
        const migratedCal: AcademicCalendarEntry = {
          ...cal,
          ownerId: targetOwnerId,
          classId: mappedClassId,
          updatedAt: ts,
        };
        await db.calendar.put(migratedCal);
        await db.syncQueue.add({
          id: createUuid(),
          ownerId: targetOwnerId,
          entityType: 'calendar',
          entityId: migratedCal.id,
          payload: migratedCal,
          attempts: 0,
          lastError: null,
          createdAt: ts,
          updatedAt: ts,
        });
      }

      // Clean up migrated local records so they aren't re-migrated repeatedly
      await db.records.where('ownerId').equals(LOCAL_OWNER_ID).delete();
      await db.sessions.where('ownerId').equals(LOCAL_OWNER_ID).delete();
      await db.enrollments.where('ownerId').equals(LOCAL_OWNER_ID).delete();
      await db.students.where('ownerId').equals(LOCAL_OWNER_ID).delete();
      await db.classes.where('ownerId').equals(LOCAL_OWNER_ID).delete();
      await db.calendar.where('ownerId').equals(LOCAL_OWNER_ID).delete();
      await db.drafts.where('ownerId').equals(LOCAL_OWNER_ID).delete();
    },
  );

  return { migratedClasses, migratedSessions };
}

/* ---------------- Demo Data (Explicitly Labeled & Removable) ---------------- */

export async function seedDemoClass(ownerId: string): Promise<FacultyClass> {
  const cls = await createClass(ownerId, {
    name: 'II AIML (Demo)',
    department: 'Artificial Intelligence & Machine Learning',
    academicYear: '2026-2027',
    yearOfStudy: 2,
    section: 'A',
    semesterNumber: 4,
    semesterType: 'Even',
    sessionTypes: ['FN', 'AN'],
    dayOrderCycle: 6,
    description: 'Explicitly labeled demo class with 65 sample roll numbers. Removable anytime.',
    isDemo: true,
  });

  const sampleNames = [
    'Aarav Kumar', 'Aditi Sharma', 'Akash Verma', 'Sathya sri', 'Ananya Iyer',
    'Arjun Nair', 'Bharath Raj', 'Charan Teja', 'Deepika Devi', 'Raskshan',
    'Divya Bharathi', 'Gokul Nath', 'Harini Krishnan', 'Mohanapriya', 'Mayakrishnan',
    'Janani S', 'Kavin M', 'Keerthana R', 'Lakshmi Narayanan', 'Madhan Kumar',
    'Monika V', 'Naveen Prasad', 'AKARSHANA', 'Nithya Shree', 'Pavithra K',
    'Pradeep Raj', 'Praveen Kumar', 'Priya Dharshini', 'Rahul Dev', 'Ranjith S',
    'Revathi M', 'Rohan Das', 'Rohini P', 'KARTHIKEYAN', 'Nithish',
    'Sakthivel A', 'Sandhya R', 'Sanjay K', 'Santhosh M', 'Saranya V',
    'Sathish Kumar', 'Shalini N', 'Kirushanth', 'Sneha R', 'Srinath V',
    'Subashini K', 'Sudharsan P', 'Surya Prakash', 'Swathi M', 'Tamilselvan',
    'Tharun Raj', 'Udhaya Kumar', 'Vaishnavi S', 'Varun Karthik', 'Vigneshwaran',
    'Vijayalakshmi', 'Vikram Aditya', 'Vinothini R', 'Vishal K', 'Yamini S',
    'Yogeshwar R', 'Yuvaraj M', 'Zoya Fathima',
  ];

  const rows: AddStudentInput[] = [];
  for (let i = 1; i <= 63; i += 1) {
    const roll = String(i).padStart(2, '0');
    rows.push({
      rollNumber: roll,
      fullName: sampleNames[i - 1] ?? `Demo Student ${roll}`,
      registerNumber: `24AIML${String(i).padStart(3, '0')}`,
      isDemo: true,
    });
  }
  rows.push({ rollNumber: 'L01', fullName: 'Abrnna (Demo)', registerNumber: '24AIMLL01', isDemo: true });
  rows.push({ rollNumber: 'L02', fullName: 'Dinesh Lateral (Demo)', registerNumber: '24AIMLL02', isDemo: true });

  await importStudentsBatch(ownerId, cls.id, rows);
  await updatePreferences(ownerId, { lastClassId: cls.id });
  return cls;
}

export async function removeAllDemoData(ownerId: string): Promise<number> {
  const demoClasses = await db.classes
    .where('ownerId')
    .equals(ownerId)
    .filter((c) => Boolean(c.isDemo))
    .toArray();

  if (demoClasses.length === 0) return 0;
  const demoClassIds = demoClasses.map((c) => c.id);

  await db.transaction(
    'rw',
    [db.classes, db.students, db.enrollments, db.sessions, db.records, db.drafts, db.calendar],
    async () => {
      for (const classId of demoClassIds) {
        const sessions = await db.sessions.where('classId').equals(classId).toArray();
        for (const s of sessions) {
          await db.records.where('sessionId').equals(s.id).delete();
        }
        await db.sessions.where('classId').equals(classId).delete();
        await db.enrollments.where('classId').equals(classId).delete();
        await db.drafts.where('classId').equals(classId).delete();
        await db.calendar.where('classId').equals(classId).delete();
        await db.classes.delete(classId);
      }
      await db.students
        .where('ownerId')
        .equals(ownerId)
        .filter((s) => Boolean(s.isDemo))
        .delete();
    },
  );

  return demoClasses.length;
}

/* ---------------- Local Backup & Export ---------------- */

export async function exportLocalBackupJson(ownerId: string): Promise<string> {
  const [classes, students, enrollments, sessions, records, calendar, preferences, manualReports] =
    await Promise.all([
      db.classes.where('ownerId').equals(ownerId).toArray(),
      db.students.where('ownerId').equals(ownerId).toArray(),
      db.enrollments.where('ownerId').equals(ownerId).toArray(),
      db.sessions.where('ownerId').equals(ownerId).toArray(),
      db.records.where('ownerId').equals(ownerId).toArray(),
      db.calendar.where('ownerId').equals(ownerId).toArray(),
      getPreferences(ownerId),
      db.manualReports.where('ownerId').equals(ownerId).toArray(),
    ]);

  return JSON.stringify(
    {
      app: 'Rollio',
      version: 1,
      exportedAt: nowIso(),
      data: {
        classes,
        students,
        enrollments,
        sessions,
        records,
        calendar,
        preferences,
        manualReports,
      },
    },
    null,
    2,
  );
}

export async function importLocalBackupJson(ownerId: string, rawJson: string): Promise<{
  classes: number;
  sessions: number;
}> {
  if (!rawJson || rawJson.length > 10_000_000) {
    throw new Error('Backup file is empty or exceeds maximum allowed size (10 MB).');
  }

  let parsed: {
    app?: unknown;
    version?: unknown;
    data?: {
      classes?: unknown[];
      students?: unknown[];
      enrollments?: unknown[];
      sessions?: unknown[];
      records?: unknown[];
      calendar?: unknown[];
      manualReports?: unknown[];
    };
  };

  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Backup file is not valid JSON.');
  }

  if (parsed?.app !== 'Rollio' || typeof parsed.data !== 'object' || parsed.data === null) {
    throw new Error('Invalid Rollio backup file format.');
  }

  const rawClasses = Array.isArray(parsed.data.classes) ? parsed.data.classes : [];
  const rawStudents = Array.isArray(parsed.data.students) ? parsed.data.students : [];
  const rawEnrollments = Array.isArray(parsed.data.enrollments) ? parsed.data.enrollments : [];
  const rawSessions = Array.isArray(parsed.data.sessions) ? parsed.data.sessions : [];
  const rawRecords = Array.isArray(parsed.data.records) ? parsed.data.records : [];
  const rawCalendar = Array.isArray(parsed.data.calendar) ? parsed.data.calendar : [];
  const rawManualReports = Array.isArray(parsed.data.manualReports) ? parsed.data.manualReports : [];

  // Validate and remap any primary keys that belong to a different account so untrusted backups cannot overwrite other accounts
  const classIdMap = new Map<string, string>();
  const studentIdMap = new Map<string, string>();
  const enrollmentIdMap = new Map<string, string>();
  const sessionIdMap = new Map<string, string>();

  const validStatuses = new Set(['PRESENT', 'ABSENT', 'ON_DUTY']);
  const validSessions = new Set(['FN', 'AN']);
  const validOdPolicies = new Set(['COUNT_AS_PRESENT', 'EXCLUDE_FROM_CREDIT']);

  const classes: FacultyClass[] = [];
  for (const item of rawClasses) {
    const c = item as Partial<FacultyClass>;
    if (!c || typeof c.id !== 'string' || typeof c.name !== 'string' || !c.name.trim()) {
      throw new Error('Invalid class entry in backup.');
    }
    const existing = await db.classes.get(c.id);
    const safeId = existing && existing.ownerId !== ownerId ? createUuid() : c.id;
    classIdMap.set(c.id, safeId);
    classes.push({
      id: safeId,
      ownerId,
      name: c.name.trim(),
      department: typeof c.department === 'string' ? c.department : '',
      academicYear: typeof c.academicYear === 'string' ? c.academicYear : '',
      yearOfStudy: typeof c.yearOfStudy === 'number' ? c.yearOfStudy : 1,
      section: typeof c.section === 'string' ? c.section : '',
      semesterNumber: typeof c.semesterNumber === 'number' ? c.semesterNumber : 1,
      semesterType: c.semesterType === 'Odd' ? 'Odd' : 'Even',
      sessionTypes: Array.isArray(c.sessionTypes) ? c.sessionTypes : ['FN', 'AN'],
      dayOrderCycle: typeof c.dayOrderCycle === 'number' ? c.dayOrderCycle : 6,
      description: typeof c.description === 'string' ? c.description : '',
      isDemo: Boolean(c.isDemo),
      archivedAt: typeof c.archivedAt === 'string' ? c.archivedAt : null,
      createdAt: typeof c.createdAt === 'string' ? c.createdAt : nowIso(),
      updatedAt: nowIso(),
    });
  }

  const students: Student[] = [];
  for (const item of rawStudents) {
    const s = item as Partial<Student>;
    if (!s || typeof s.id !== 'string' || typeof s.fullName !== 'string' || !s.fullName.trim()) {
      throw new Error('Invalid student entry in backup.');
    }
    const existing = await db.students.get(s.id);
    const safeId = existing && existing.ownerId !== ownerId ? createUuid() : s.id;
    studentIdMap.set(s.id, safeId);
    students.push({
      id: safeId,
      ownerId,
      fullName: s.fullName.trim(),
      registerNumber: typeof s.registerNumber === 'string' ? s.registerNumber : null,
      isDemo: Boolean(s.isDemo),
      createdAt: typeof s.createdAt === 'string' ? s.createdAt : nowIso(),
      updatedAt: nowIso(),
    });
  }

  const enrollments: ClassEnrollment[] = [];
  for (const item of rawEnrollments) {
    const e = item as Partial<ClassEnrollment>;
    if (
      !e ||
      typeof e.id !== 'string' ||
      typeof e.classId !== 'string' ||
      typeof e.studentId !== 'string' ||
      typeof e.rollNumber !== 'string' ||
      !e.rollNumber.trim()
    ) {
      throw new Error('Invalid enrollment entry in backup.');
    }
    const mappedClassId = classIdMap.get(e.classId) ?? e.classId;
    const mappedStudentId = studentIdMap.get(e.studentId) ?? e.studentId;
    const existing = await db.enrollments.get(e.id);
    const safeId = existing && existing.ownerId !== ownerId ? createUuid() : e.id;
    enrollmentIdMap.set(e.id, safeId);
    enrollments.push({
      id: safeId,
      ownerId,
      classId: mappedClassId,
      studentId: mappedStudentId,
      rollNumber: e.rollNumber.trim(),
      enrolledAt: typeof e.enrolledAt === 'string' ? e.enrolledAt : nowIso(),
      leftAt: typeof e.leftAt === 'string' ? e.leftAt : null,
      createdAt: typeof e.createdAt === 'string' ? e.createdAt : nowIso(),
      updatedAt: nowIso(),
    });
  }

  const sessions: AttendanceSession[] = [];
  for (const item of rawSessions) {
    const s = item as Partial<AttendanceSession>;
    if (
      !s ||
      typeof s.id !== 'string' ||
      typeof s.classId !== 'string' ||
      typeof s.attendanceDate !== 'string' ||
      !validSessions.has(String(s.sessionType))
    ) {
      throw new Error('Invalid attendance session entry in backup.');
    }
    const existing = await db.sessions.get(s.id);
    const safeId = existing && existing.ownerId !== ownerId ? createUuid() : s.id;
    sessionIdMap.set(s.id, safeId);
    sessions.push({
      id: safeId,
      ownerId,
      classId: classIdMap.get(s.classId) ?? s.classId,
      attendanceDate: s.attendanceDate,
      sessionType: s.sessionType as SessionType,
      dayOrder: typeof s.dayOrder === 'number' ? s.dayOrder : null,
      sessionStatus: 'FINALIZED',
      semesterSnapshot: typeof s.semesterSnapshot === 'string' ? s.semesterSnapshot : 'Even Sem',
      classNameSnapshot: typeof s.classNameSnapshot === 'string' ? s.classNameSnapshot : 'Class',
      odPolicySnapshot: validOdPolicies.has(String(s.odPolicySnapshot))
        ? (s.odPolicySnapshot as OdPolicy)
        : 'COUNT_AS_PRESENT',
      finalizedAt: typeof s.finalizedAt === 'string' ? s.finalizedAt : nowIso(),
      revision: typeof s.revision === 'number' ? s.revision : 1,
      syncState: ownerId === LOCAL_OWNER_ID ? 'local' : 'pending',
      syncError: null,
      createdAt: typeof s.createdAt === 'string' ? s.createdAt : nowIso(),
      updatedAt: nowIso(),
    });
  }

  const records: AttendanceRecord[] = [];
  for (const item of rawRecords) {
    const r = item as Partial<AttendanceRecord>;
    if (
      !r ||
      typeof r.id !== 'string' ||
      typeof r.sessionId !== 'string' ||
      typeof r.enrollmentId !== 'string' ||
      !validStatuses.has(String(r.attendanceStatus))
    ) {
      throw new Error('Invalid attendance record entry in backup.');
    }
    const existing = await db.records.get(r.id);
    const safeId = existing && existing.ownerId !== ownerId ? createUuid() : r.id;
    records.push({
      id: safeId,
      ownerId,
      sessionId: sessionIdMap.get(r.sessionId) ?? r.sessionId,
      enrollmentId: enrollmentIdMap.get(r.enrollmentId) ?? r.enrollmentId,
      studentNameSnapshot: typeof r.studentNameSnapshot === 'string' ? r.studentNameSnapshot : '',
      rollNumberSnapshot: typeof r.rollNumberSnapshot === 'string' ? r.rollNumberSnapshot : '',
      attendanceStatus: r.attendanceStatus as AttendanceStatus,
      createdAt: typeof r.createdAt === 'string' ? r.createdAt : nowIso(),
      updatedAt: nowIso(),
    });
  }

  const calendar: AcademicCalendarEntry[] = [];
  for (const item of rawCalendar) {
    const c = item as Partial<AcademicCalendarEntry>;
    if (!c || typeof c.id !== 'string' || typeof c.classId !== 'string' || typeof c.calendarDate !== 'string') {
      continue;
    }
    const existing = await db.calendar.get(c.id);
    const safeId = existing && existing.ownerId !== ownerId ? createUuid() : c.id;
    calendar.push({
      id: safeId,
      ownerId,
      classId: classIdMap.get(c.classId) ?? c.classId,
      calendarDate: c.calendarDate,
      isWorkingDay: Boolean(c.isWorkingDay),
      dayOrder: typeof c.dayOrder === 'number' ? c.dayOrder : null,
      createdAt: typeof c.createdAt === 'string' ? c.createdAt : nowIso(),
      updatedAt: nowIso(),
    });
  }

  const manualReports: StandaloneAttendanceReport[] = [];
  for (const item of rawManualReports) {
    const mr = item as Partial<StandaloneAttendanceReport>;
    if (
      !mr ||
      typeof mr.id !== 'string' ||
      typeof mr.className !== 'string' ||
      typeof mr.formattedMessage !== 'string'
    ) {
      continue;
    }
    const existing = await db.manualReports.get(mr.id);
    const safeId = existing && existing.ownerId !== ownerId ? createUuid() : mr.id;
    manualReports.push({
      id: safeId,
      ownerId,
      className: mr.className,
      semesterLabel: typeof mr.semesterLabel === 'string' ? mr.semesterLabel : 'Even Sem',
      attendanceDate: typeof mr.attendanceDate === 'string' ? mr.attendanceDate : nowIso().slice(0, 10),
      sessionType: mr.sessionType === 'AN' ? 'AN' : 'FN',
      dayOrder: typeof mr.dayOrder === 'number' ? mr.dayOrder : null,
      odPolicy: validOdPolicies.has(String(mr.odPolicy)) ? (mr.odPolicy as OdPolicy) : 'COUNT_AS_PRESENT',
      totalOnRoll: typeof mr.totalOnRoll === 'number' ? mr.totalOnRoll : 0,
      presentCount: typeof mr.presentCount === 'number' ? mr.presentCount : 0,
      absentCount: typeof mr.absentCount === 'number' ? mr.absentCount : 0,
      odCount: typeof mr.odCount === 'number' ? mr.odCount : 0,
      creditedPresent: typeof mr.creditedPresent === 'number' ? mr.creditedPresent : 0,
      attendancePercentage: typeof mr.attendancePercentage === 'number' ? mr.attendancePercentage : 0,
      countOnlyMode: Boolean(mr.countOnlyMode),
      absentees: Array.isArray(mr.absentees) ? mr.absentees : [],
      odStudents: Array.isArray(mr.odStudents) ? mr.odStudents : [],
      templateUsed:
        mr.templateUsed === 'professional' || mr.templateUsed === 'compact' ? mr.templateUsed : 'college',
      formattedMessage: mr.formattedMessage,
      createdAt: typeof mr.createdAt === 'string' ? mr.createdAt : nowIso(),
      updatedAt: nowIso(),
    });
  }

  await db.transaction(
    'rw',
    [db.classes, db.students, db.enrollments, db.sessions, db.records, db.calendar, db.manualReports],
    async () => {
      if (classes.length > 0) await db.classes.bulkPut(classes);
      if (students.length > 0) await db.students.bulkPut(students);
      if (enrollments.length > 0) await db.enrollments.bulkPut(enrollments);
      if (sessions.length > 0) await db.sessions.bulkPut(sessions);
      if (records.length > 0) await db.records.bulkPut(records);
      if (calendar.length > 0) await db.calendar.bulkPut(calendar);
      if (manualReports.length > 0) await db.manualReports.bulkPut(manualReports);
    },
  );

  return { classes: classes.length, sessions: sessions.length };
}

/* ---------------- Register-Number to Short-Roll Migration ---------------- */

export interface RollMigrationConflict {
  enrollmentId: string;
  studentId: string;
  classId: string;
  className: string;
  fullName: string;
  currentRollNumber: string;
  registerNumber: string;
  suggestedRollNumber: string;
  reason: 'duplicate' | 'ambiguous';
}

export interface RollMigrationResult {
  scannedClasses: number;
  migratedCount: number;
  updatedSnapshotsCount: number;
  conflicts: RollMigrationConflict[];
}

/**
 * Safely and idempotently migrates existing enrollments whose `rollNumber` stores
 * a full college register number (e.g. "25AM012" -> "12", "25AML01" -> "L01").
 * Preserves student IDs, names, class links, register numbers, history snapshots, and drafts.
 * Stops and surfaces conflicts for ambiguous or duplicate derived roll numbers instead of guessing.
 */
export async function migrateRegisterNumbersToShortRolls(
  ownerId: string,
  options?: RollExtractionOptions,
): Promise<RollMigrationResult> {
  const [classes, enrollments, students] = await Promise.all([
    db.classes.where('ownerId').equals(ownerId).toArray(),
    db.enrollments.where('ownerId').equals(ownerId).toArray(),
    db.students.where('ownerId').equals(ownerId).toArray(),
  ]);

  if (classes.length === 0 || enrollments.length === 0) {
    return { scannedClasses: classes.length, migratedCount: 0, updatedSnapshotsCount: 0, conflicts: [] };
  }

  const classMap = new Map(classes.map((c) => [c.id, c]));
  const studentMap = new Map(students.map((s) => [s.id, s]));
  const enrollmentsByClass = new Map<string, ClassEnrollment[]>();
  for (const e of enrollments) {
    const list = enrollmentsByClass.get(e.classId) ?? [];
    list.push(e);
    enrollmentsByClass.set(e.classId, list);
  }

  const studentsToSave: Student[] = [];
  const enrollmentsToSave: ClassEnrollment[] = [];
  const recordsToSave: AttendanceRecord[] = [];
  const affectedSessionIds = new Set<string>();
  const conflicts: RollMigrationConflict[] = [];
  const ts = nowIso();
  let updatedSnapshotsCount = 0;

  for (const [classId, classEnrollments] of enrollmentsByClass.entries()) {
    const cls = classMap.get(classId);
    const className = cls?.name ?? 'Class';
    const activeEnrollments = classEnrollments.filter((e) => e.leftAt === null);

    // Identify records whose rollNumber currently holds a full register number
    const candidates: {
      enrollment: ClassEnrollment;
      student: Student;
      fullRegister: string;
    }[] = [];

    const longNumericCount = classEnrollments.filter((e) => /^\d{8,16}$/.test(e.rollNumber.trim())).length;

    for (const enrollment of classEnrollments) {
      const student = studentMap.get(enrollment.studentId);
      if (!student) continue;
      const rollTrimmed = enrollment.rollNumber.trim();
      const regTrimmed = (student.registerNumber ?? '').trim();
      const isCompoundNonShortIdentifier =
        /[-/]/.test(rollTrimmed) && /\d/.test(rollTrimmed) && /[A-Za-z]/.test(rollTrimmed);
      const isMatchingStoredReg =
        Boolean(regTrimmed) &&
        normalizeRollKey(rollTrimmed) === normalizeRollKey(regTrimmed) &&
        !/^[Ll]?\d{1,4}$/.test(rollTrimmed);
      const isBatchLongNumericReg = longNumericCount >= 5 && /^\d{8,16}$/.test(rollTrimmed);
      const isCandidate =
        looksLikeFullRegisterNumber(rollTrimmed, options) ||
        isCompoundNonShortIdentifier ||
        isMatchingStoredReg ||
        isBatchLongNumericReg;

      if (isCandidate) {
        candidates.push({
          enrollment,
          student,
          fullRegister: regTrimmed || rollTrimmed,
        });
      }
    }

    if (candidates.length === 0) continue;

    const batchResults = extractRollNumbersForBatch(
      candidates.map((c) => c.fullRegister),
      options,
    );

    const candidateByEnrollmentId = new Map<
      string,
      { enrollment: ClassEnrollment; student: Student; fullRegister: string; extractedRoll: string; recognized: boolean }
    >();
    candidates.forEach((c, idx) => {
      const res = batchResults[idx];
      candidateByEnrollmentId.set(c.enrollment.id, {
        ...c,
        extractedRoll: res?.rollNumber ?? '',
        recognized: Boolean(res?.recognized && res.rollNumber),
      });
    });

    // Count target active roll frequencies across existing untouched active students + proposed migrations
    const activeTargetCounts = new Map<string, number>();
    for (const active of activeEnrollments) {
      const cand = candidateByEnrollmentId.get(active.id);
      const targetKey = cand
        ? cand.recognized
          ? normalizeRollKey(cand.extractedRoll)
          : ''
        : normalizeRollKey(active.rollNumber);
      if (targetKey) {
        activeTargetCounts.set(targetKey, (activeTargetCounts.get(targetKey) ?? 0) + 1);
      }
    }

    for (const { enrollment, student, fullRegister, extractedRoll, recognized } of candidateByEnrollmentId.values()) {
      const needsRegPreserve = !student.registerNumber || student.registerNumber.trim().length === 0;
      const isActive = enrollment.leftAt === null;

      if (!recognized || !extractedRoll) {
        if (needsRegPreserve) {
          studentsToSave.push({
            ...student,
            registerNumber: fullRegister,
            updatedAt: ts,
          });
        }
        if (isActive) {
          conflicts.push({
            enrollmentId: enrollment.id,
            studentId: student.id,
            classId,
            className,
            fullName: student.fullName,
            currentRollNumber: enrollment.rollNumber,
            registerNumber: fullRegister,
            suggestedRollNumber: '',
            reason: 'ambiguous',
          });
        }
        continue;
      }

      const targetKey = normalizeRollKey(extractedRoll);
      const collisionCount = isActive ? (activeTargetCounts.get(targetKey) ?? 0) : 1;

      if (isActive && collisionCount > 1) {
        if (needsRegPreserve) {
          studentsToSave.push({
            ...student,
            registerNumber: fullRegister,
            updatedAt: ts,
          });
        }
        conflicts.push({
          enrollmentId: enrollment.id,
          studentId: student.id,
          classId,
          className,
          fullName: student.fullName,
          currentRollNumber: enrollment.rollNumber,
          registerNumber: fullRegister,
          suggestedRollNumber: extractedRoll,
          reason: 'duplicate',
        });
        continue;
      }

      if (needsRegPreserve) {
        studentsToSave.push({
          ...student,
          registerNumber: fullRegister,
          updatedAt: ts,
        });
      }

      if (enrollment.rollNumber !== extractedRoll) {
        enrollmentsToSave.push({
          ...enrollment,
          rollNumber: extractedRoll,
          updatedAt: ts,
        });

        const relatedRecords = await db.records
          .where('enrollmentId')
          .equals(enrollment.id)
          .filter((r) => r.ownerId === ownerId)
          .toArray();

        for (const rec of relatedRecords) {
          if (
            rec.rollNumberSnapshot === enrollment.rollNumber ||
            normalizeRollKey(rec.rollNumberSnapshot) === normalizeRollKey(fullRegister)
          ) {
            recordsToSave.push({
              ...rec,
              rollNumberSnapshot: extractedRoll,
              updatedAt: ts,
            });
            affectedSessionIds.add(rec.sessionId);
            updatedSnapshotsCount += 1;
          }
        }
      }
    }
  }

  if (studentsToSave.length > 0 || enrollmentsToSave.length > 0 || recordsToSave.length > 0) {
    await db.transaction('rw', [db.students, db.enrollments, db.records], async () => {
      if (studentsToSave.length > 0) await db.students.bulkPut(studentsToSave);
      if (enrollmentsToSave.length > 0) await db.enrollments.bulkPut(enrollmentsToSave);
      if (recordsToSave.length > 0) await db.records.bulkPut(recordsToSave);
    });

    for (const s of studentsToSave) {
      await enqueueSync(ownerId, 'student', s.id, s);
    }
    for (const e of enrollmentsToSave) {
      await enqueueSync(ownerId, 'enrollment', e.id, e);
    }
    for (const sessionId of affectedSessionIds) {
      const session = await db.sessions.get(sessionId);
      if (session && session.ownerId === ownerId && session.syncState !== 'local') {
        const sessionRecords = await db.records.where('sessionId').equals(sessionId).toArray();
        await enqueueSync(ownerId, 'session', session.id, {
          session,
          records: sessionRecords,
          expectedRevision: session.revision ?? 1,
        });
      }
    }
  }

  return {
    scannedClasses: classes.length,
    migratedCount: enrollmentsToSave.length,
    updatedSnapshotsCount,
    conflicts,
  };
}
