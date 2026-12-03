import { beforeEach, describe, expect, it } from 'vitest';
import { db } from '../../src/data/db';
import {
  LOCAL_OWNER_ID,
  addStudentToClass,
  createClass,
  finalizeAttendanceSession,
  findSessionForSlot,
  getCalendarEntryForDate,
  getDraft,
  getPendingSyncCount,
  getSessionWithRecords,
  getStudentAttendanceHistory,
  importStudentsBatch,
  listClasses,
  listRoster,
  listSessionsWithSummaries,
  listStandaloneReports,
  makeDraftId,
  migrateLocalDataToAccount,
  saveDraft,
  saveStandaloneReport,
  updateRosterStudent,
  upsertCalendarEntry,
} from '../../src/data/repository';

describe('Offline repository, snapshots, drafts and account isolation', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('prevents duplicate roll numbers in the same active class roster', async () => {
    const cls = await createClass(LOCAL_OWNER_ID, { name: 'II AIML' });
    await addStudentToClass(LOCAL_OWNER_ID, cls.id, { rollNumber: '01', fullName: 'Aarav' });
    await expect(
      addStudentToClass(LOCAL_OWNER_ID, cls.id, { rollNumber: '01', fullName: 'Duplicate' }),
    ).rejects.toThrow(/already exists/i);
  });

  it('recovers drafts and prevents duplicate attendance sessions for same slot', async () => {
    const cls = await createClass(LOCAL_OWNER_ID, { name: 'II AIML' });
    const s1 = await addStudentToClass(LOCAL_OWNER_ID, cls.id, { rollNumber: '01', fullName: 'Aarav' });
    const s2 = await addStudentToClass(LOCAL_OWNER_ID, cls.id, { rollNumber: '02', fullName: 'Aditi' });

    await saveDraft({
      id: makeDraftId(LOCAL_OWNER_ID, cls.id, '2026-12-03', 'FN'),
      ownerId: LOCAL_OWNER_ID,
      classId: cls.id,
      attendanceDate: '2026-12-03',
      sessionType: 'FN',
      dayOrder: 4,
      statusesByEnrollmentId: { [s1.enrollmentId]: 'ABSENT' },
      editingSessionId: null,
      updatedAt: new Date().toISOString(),
    });

    const recovered = await getDraft(LOCAL_OWNER_ID, cls.id, '2026-12-03', 'FN');
    expect(recovered?.statusesByEnrollmentId[s1.enrollmentId]).toBe('ABSENT');

    const roster = await listRoster(LOCAL_OWNER_ID, cls.id);
    const { session } = await finalizeAttendanceSession({
      ownerId: LOCAL_OWNER_ID,
      classInfo: cls,
      attendanceDate: '2026-12-03',
      sessionType: 'FN',
      dayOrder: 4,
      odPolicy: 'COUNT_AS_PRESENT',
      roster,
      statusesByEnrollmentId: { [s1.enrollmentId]: 'ABSENT', [s2.enrollmentId]: 'ON_DUTY' },
    });

    // Draft removed after finalization
    expect(await getDraft(LOCAL_OWNER_ID, cls.id, '2026-12-03', 'FN')).toBeNull();

    // Slot lookup finds the saved session
    const found = await findSessionForSlot(LOCAL_OWNER_ID, cls.id, '2026-12-03', 'FN');
    expect(found?.id).toBe(session.id);

    // Attempting to create a second distinct session ID for same slot throws
    await expect(
      finalizeAttendanceSession({
        ownerId: LOCAL_OWNER_ID,
        sessionId: 'different-session-id',
        classInfo: cls,
        attendanceDate: '2026-12-03',
        sessionType: 'FN',
        dayOrder: 4,
        odPolicy: 'COUNT_AS_PRESENT',
        roster,
        statusesByEnrollmentId: {},
      }),
    ).rejects.toThrow(/already exists/i);
  });

  it('preserves historical roster snapshots when student details change later', async () => {
    const cls = await createClass(LOCAL_OWNER_ID, { name: 'II AIML' });
    const s1 = await addStudentToClass(LOCAL_OWNER_ID, cls.id, { rollNumber: '04', fullName: 'Sathya sri' });
    const roster = await listRoster(LOCAL_OWNER_ID, cls.id);

    const { session } = await finalizeAttendanceSession({
      ownerId: LOCAL_OWNER_ID,
      classInfo: cls,
      attendanceDate: '2026-11-30',
      sessionType: 'FN',
      dayOrder: 4,
      odPolicy: 'COUNT_AS_PRESENT',
      roster,
      statusesByEnrollmentId: { [s1.enrollmentId]: 'ABSENT' },
    });

    // Rename student later
    await updateRosterStudent(LOCAL_OWNER_ID, s1.enrollmentId, {
      rollNumber: '04A',
      fullName: 'Sathya Sri Updated',
      registerNumber: null,
    });

    const historical = await getSessionWithRecords(LOCAL_OWNER_ID, session.id);
    expect(historical?.records[0]?.rollNumberSnapshot).toBe('04');
    expect(historical?.records[0]?.studentNameSnapshot).toBe('Sathya sri');
  });

  it('handles academic calendar entries and isolates data between accounts', async () => {
    const clsA = await createClass('user-a', { name: 'Class A' });
    const clsB = await createClass('user-b', { name: 'Class B' });

    await upsertCalendarEntry('user-a', clsA.id, '2026-12-03', true, 5);
    const calA = await getCalendarEntryForDate('user-a', clsA.id, '2026-12-03');
    expect(calA?.dayOrder).toBe(5);
    expect(await getCalendarEntryForDate('user-b', clsA.id, '2026-12-03')).toBeNull();

    expect((await listClasses('user-a')).map((c) => c.id)).toEqual([clsA.id]);
    expect((await listClasses('user-b')).map((c) => c.id)).toEqual([clsB.id]);
  });

  it('supports 200-student roster and migrates local records to an account with sync queue', async () => {
    const cls = await createClass(LOCAL_OWNER_ID, { name: 'Large Batch' });
    const batch = Array.from({ length: 200 }, (_, i) => ({
      rollNumber: String(i + 1).padStart(3, '0'),
      fullName: `Student ${i + 1}`,
    }));
    const res = await importStudentsBatch(LOCAL_OWNER_ID, cls.id, batch);
    expect(res.importedCount).toBe(200);

    const roster = await listRoster(LOCAL_OWNER_ID, cls.id);
    expect(roster).toHaveLength(200);

    await finalizeAttendanceSession({
      ownerId: LOCAL_OWNER_ID,
      classInfo: cls,
      attendanceDate: '2026-12-03',
      sessionType: 'FN',
      dayOrder: 1,
      odPolicy: 'COUNT_AS_PRESENT',
      roster,
      statusesByEnrollmentId: { [roster[0]!.enrollmentId]: 'ABSENT' },
    });

    const migrated = await migrateLocalDataToAccount('user-cloud-1');
    expect(migrated.migratedClasses).toBe(1);
    expect(migrated.migratedSessions).toBe(1);
    expect(await listClasses(LOCAL_OWNER_ID)).toHaveLength(0);
    expect(await listSessionsWithSummaries('user-cloud-1')).toHaveLength(1);
    expect(await getPendingSyncCount('user-cloud-1')).toBeGreaterThan(0);
  });

  it('stores standalone manual reports without affecting verified roster student percentages', async () => {
    const cls = await createClass(LOCAL_OWNER_ID, { name: 'II AIML' });
    const student = await addStudentToClass(LOCAL_OWNER_ID, cls.id, {
      rollNumber: '04',
      fullName: 'Sathya sri',
    });

    await saveStandaloneReport(LOCAL_OWNER_ID, {
      className: 'II AIML',
      semesterLabel: 'Even Sem',
      attendanceDate: '2026-12-03',
      sessionType: 'FN',
      dayOrder: 4,
      odPolicy: 'COUNT_AS_PRESENT',
      totalOnRoll: 65,
      presentCount: 64,
      absentCount: 1,
      odCount: 0,
      creditedPresent: 64,
      attendancePercentage: 98.5,
      countOnlyMode: false,
      absentees: [{ rollNumber: '04', studentName: 'Sathya sri' }],
      odStudents: [],
      templateUsed: 'college',
      formattedMessage: 'Class : II AIML',
    });

    const reports = await listStandaloneReports(LOCAL_OWNER_ID);
    expect(reports).toHaveLength(1);
    expect(await listSessionsWithSummaries(LOCAL_OWNER_ID)).toHaveLength(0);
    const history = await getStudentAttendanceHistory(
      LOCAL_OWNER_ID,
      cls.id,
      student.enrollmentId,
    );
    expect(history).toHaveLength(0);
  });
});
