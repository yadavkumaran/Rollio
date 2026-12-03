import { beforeEach, describe, expect, it, vi } from 'vitest';
import { db } from '../../src/data/db';
import {
  addStudentToClass,
  createClass,
  deleteAttendanceSession,
  finalizeAttendanceSession,
  importLocalBackupJson,
  listClasses,
  listRoster,
  listSessionsWithSummaries,
} from '../../src/data/repository';
import { runCloudSync } from '../../src/data/syncEngine';

const mockRpc = vi.fn();
const mockUpsert = vi.fn();
const mockDeleteEq = vi.fn();
const mockSelectEq = vi.fn();

vi.mock('../../src/data/supabaseClient', () => ({
  getSupabaseConfigStatus: () => ({ configured: true, url: 'https://mock.supabase.co', reason: null }),
  getSupabaseClient: () => ({
    from: (table: string) => ({
      upsert: (payload: unknown) => mockUpsert(table, payload),
      delete: () => ({ eq: (col: string, val: string) => mockDeleteEq(table, col, val) }),
      select: () => ({
        eq: (col: string, val: string) => {
          const res = mockSelectEq(table, col, val);
          return {
            ...res,
            maybeSingle: async () => ({ data: null, error: null }),
          };
        },
      }),
    }),
    rpc: (fn: string, args: unknown) => mockRpc(fn, args),
  }),
}));

describe('Offline synchronization engine and untrusted backup security', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
    vi.clearAllMocks();
    mockUpsert.mockResolvedValue({ error: null });
    mockDeleteEq.mockResolvedValue({ error: null });
    mockSelectEq.mockReturnValue(Promise.resolve({ data: [], error: null }));
    mockRpc.mockResolvedValue({
      data: [{ session_id: 's1', revision: 1, updated_at: new Date().toISOString() }],
      error: null,
    });
  });

  it('syncs offline class, students, enrollments, and finalized session topologically once, and recovers from interrupted sync', async () => {
    const owner = 'faculty-a';
    const cls = await createClass(owner, { name: 'II AIML' });
    const s1 = await addStudentToClass(owner, cls.id, { rollNumber: '01', fullName: 'Synthetic 01' });
    const roster = await listRoster(owner, cls.id);
    const { session } = await finalizeAttendanceSession({
      ownerId: owner,
      classInfo: cls,
      attendanceDate: '2026-12-03',
      sessionType: 'FN',
      dayOrder: 4,
      odPolicy: 'COUNT_AS_PRESENT',
      roster,
      statusesByEnrollmentId: { [s1.enrollmentId]: 'ABSENT' },
    });

    // Interrupt midway on session RPC failure
    mockRpc.mockResolvedValueOnce({ data: null, error: new Error('Network dropped mid-sync') });
    const firstAttempt = await runCloudSync(owner);
    expect(firstAttempt.failed).toBe(1);
    expect(firstAttempt.pushed).toBe(3); // class + student + enrollment succeeded in topological order!

    const afterFailure = await db.sessions.get(session.id);
    expect(afterFailure?.syncState).toBe('failed');

    // Retry succeeds cleanly without re-pushing already-completed items
    mockRpc.mockResolvedValueOnce({
      data: [{ session_id: session.id, revision: 2, updated_at: '2026-12-03T10:00:00Z' }],
      error: null,
    });
    const retry = await runCloudSync(owner);
    expect(retry.failed).toBe(0);
    expect(retry.pushed).toBe(1);

    const syncedSession = await db.sessions.get(session.id);
    expect(syncedSession?.syncState).toBe('synced');
    expect(syncedSession?.revision).toBe(2);

    // Running sync again does nothing (idempotent, syncs once)
    const third = await runCloudSync(owner);
    expect(third.pushed).toBe(0);
    expect(mockRpc).toHaveBeenCalledTimes(2);
  });

  it('surfaces multi-device optimistic concurrency conflicts instead of silently overwriting', async () => {
    const owner = 'faculty-a';
    const cls = await createClass(owner, { name: 'II AIML' });
    const s1 = await addStudentToClass(owner, cls.id, { rollNumber: '01', fullName: 'Synthetic 01' });
    const roster = await listRoster(owner, cls.id);

    const { session } = await finalizeAttendanceSession({
      ownerId: owner,
      classInfo: cls,
      attendanceDate: '2026-12-03',
      sessionType: 'FN',
      dayOrder: 4,
      odPolicy: 'COUNT_AS_PRESENT',
      roster,
      statusesByEnrollmentId: {},
    });

    // Initial sync succeeds
    await runCloudSync(owner);

    // Local edit creates pending sync with expectedRevision=1
    await finalizeAttendanceSession({
      ownerId: owner,
      sessionId: session.id,
      classInfo: cls,
      attendanceDate: '2026-12-03',
      sessionType: 'FN',
      dayOrder: 4,
      odPolicy: 'COUNT_AS_PRESENT',
      roster,
      statusesByEnrollmentId: { [s1.enrollmentId]: 'ABSENT' },
    });

    mockRpc.mockResolvedValueOnce({
      data: null,
      error: new Error('SYNC_CONFLICT: Session was updated on another device'),
    });

    const conflictRes = await runCloudSync(owner);
    expect(conflictRes.failed).toBe(1);
    expect(conflictRes.error).toContain('SYNC_CONFLICT');
    const localSession = await db.sessions.get(session.id);
    expect(localSession?.syncState).toBe('failed');
    expect(localSession?.syncError).toContain('SYNC_CONFLICT');

    // Also verify offline deletion queues and syncs cleanly
    await deleteAttendanceSession(owner, session.id);
    const delRes = await runCloudSync(owner);
    expect(delRes.pushed).toBeGreaterThanOrEqual(1);
    expect(mockDeleteEq).toHaveBeenCalledWith('attendance_sessions', 'id', session.id);
  });

  it('prevents untrusted backup JSON from overwriting another account data by remapping colliding IDs', async () => {
    const clsA = await createClass('faculty-a', { name: 'Faculty A Private Class' });
    const stA = await addStudentToClass('faculty-a', clsA.id, {
      rollNumber: '01',
      fullName: 'Faculty A Student',
    });

    // Craft malicious backup targeting faculty-b that reuses faculty-a's exact UUIDs
    const untrustedBackup = JSON.stringify({
      app: 'Rollio',
      version: 1,
      data: {
        classes: [{ id: clsA.id, name: 'Hijacked Name', semesterType: 'Odd' }],
        students: [{ id: stA.studentId, fullName: 'Hijacked Student' }],
        enrollments: [
          {
            id: stA.enrollmentId,
            classId: clsA.id,
            studentId: stA.studentId,
            rollNumber: '99',
          },
        ],
        sessions: [
          {
            id: 'shared-session-id',
            classId: clsA.id,
            attendanceDate: '2026-12-03',
            sessionType: 'FN',
            classNameSnapshot: 'Hijacked Name',
          },
        ],
        records: [
          {
            id: 'shared-rec-id',
            sessionId: 'shared-session-id',
            enrollmentId: stA.enrollmentId,
            studentNameSnapshot: 'Hijacked Student',
            rollNumberSnapshot: '99',
            attendanceStatus: 'ABSENT',
          },
        ],
      },
    });

    await importLocalBackupJson('faculty-b', untrustedBackup);

    // Faculty A's class and student MUST remain 100% untouched
    const classesA = await listClasses('faculty-a');
    expect(classesA).toHaveLength(1);
    expect(classesA[0]?.name).toBe('Faculty A Private Class');
    const rosterA = await listRoster('faculty-a', clsA.id);
    expect(rosterA[0]?.fullName).toBe('Faculty A Student');

    // Faculty B gets remapped isolated copies
    const classesB = await listClasses('faculty-b');
    expect(classesB).toHaveLength(1);
    expect(classesB[0]?.id).not.toBe(clsA.id);
    const sessionsB = await listSessionsWithSummaries('faculty-b');
    expect(sessionsB).toHaveLength(1);
  });
});
