import { db } from './db';
import { getSupabaseClient } from './supabaseClient';
import { LOCAL_OWNER_ID, getPreferences } from './repository';
import type {
  AcademicCalendarEntry,
  AttendanceRecord,
  AttendanceSession,
  ClassEnrollment,
  FacultyClass,
  Student,
  SyncQueueItem,
  UserPreferences,
} from '../domain/types';

export interface SyncRunResult {
  pushed: number;
  pulled: number;
  failed: number;
  error: string | null;
}

const ENTITY_PRIORITY: Record<SyncQueueItem['entityType'], number> = {
  class: 1,
  student: 2,
  enrollment: 3,
  calendar: 4,
  session: 5,
  delete_session: 6,
  preferences: 7,
};

const activeSyncLocks = new Map<string, Promise<SyncRunResult>>();

export function runCloudSync(ownerId: string): Promise<SyncRunResult> {
  const existing = activeSyncLocks.get(ownerId);
  if (existing) return existing;

  const task = executeCloudSync(ownerId).finally(() => {
    activeSyncLocks.delete(ownerId);
  });
  activeSyncLocks.set(ownerId, task);
  return task;
}

async function executeCloudSync(ownerId: string): Promise<SyncRunResult> {
  if (ownerId === LOCAL_OWNER_ID) {
    return { pushed: 0, pulled: 0, failed: 0, error: null };
  }

  const supabase = getSupabaseClient();
  if (!supabase) {
    return { pushed: 0, pulled: 0, failed: 0, error: 'Supabase not configured' };
  }

  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    return { pushed: 0, pulled: 0, failed: 0, error: 'Device is offline' };
  }

  const prefs = await getPreferences(ownerId);
  if (!prefs.cloudSyncEnabled) {
    return { pushed: 0, pulled: 0, failed: 0, error: null };
  }

  const rawQueue = await db.syncQueue.where('ownerId').equals(ownerId).toArray();
  const queue = rawQueue.sort((a, b) => {
    const prioDiff = ENTITY_PRIORITY[a.entityType] - ENTITY_PRIORITY[b.entityType];
    if (prioDiff !== 0) return prioDiff;
    return a.createdAt.localeCompare(b.createdAt);
  });

  let pushed = 0;
  let failed = 0;
  let firstError: string | null = null;

  for (const item of queue) {
    try {
      if (item.entityType === 'class') {
        const cls = item.payload as FacultyClass;
        const { error } = await supabase.from('classes').upsert({
          id: cls.id,
          owner_id: ownerId,
          name: cls.name,
          department: cls.department,
          academic_year: cls.academicYear,
          year_of_study: cls.yearOfStudy,
          section: cls.section,
          semester_number: cls.semesterNumber,
          semester_type: cls.semesterType,
          session_types: cls.sessionTypes,
          day_order_cycle: cls.dayOrderCycle,
          description: cls.description,
          archived_at: cls.archivedAt,
        });
        if (error) throw error;
      } else if (item.entityType === 'student') {
        const st = item.payload as Student;
        const { error } = await supabase.from('students').upsert({
          id: st.id,
          owner_id: ownerId,
          full_name: st.fullName,
          register_number: st.registerNumber,
        });
        if (error) throw error;
      } else if (item.entityType === 'enrollment') {
        const en = item.payload as ClassEnrollment;
        const { error } = await supabase.from('class_enrollments').upsert({
          id: en.id,
          class_id: en.classId,
          student_id: en.studentId,
          roll_number: en.rollNumber,
          enrolled_at: en.enrolledAt,
          left_at: en.leftAt,
        });
        if (error) throw error;
      } else if (item.entityType === 'calendar') {
        const cal = item.payload as AcademicCalendarEntry;
        const { error } = await supabase.from('academic_calendar').upsert({
          id: cal.id,
          class_id: cal.classId,
          calendar_date: cal.calendarDate,
          is_working_day: cal.isWorkingDay,
          day_order: cal.dayOrder,
        });
        if (error) throw error;
      } else if (item.entityType === 'preferences') {
        const p = item.payload as UserPreferences;
        const { error } = await supabase.from('user_preferences').upsert({
          owner_id: ownerId,
          theme: p.theme,
          timezone: p.timezone,
          default_session: p.defaultSession,
          session_timings: p.sessionTimings,
          preferred_template: p.preferredTemplate,
          haptics_enabled: p.hapticsEnabled,
          od_policy: p.odPolicy,
          show_names_in_grid: p.showNamesInGrid,
        });
        if (error) throw error;
      } else if (item.entityType === 'session') {
        const { session, records, expectedRevision } = item.payload as {
          session: AttendanceSession;
          records: AttendanceRecord[];
          expectedRevision?: number | null;
        };

        const { data: rpcData, error } = await supabase.rpc('save_attendance_session', {
          p_session_id: session.id,
          p_class_id: session.classId,
          p_attendance_date: session.attendanceDate,
          p_session_type: session.sessionType,
          p_day_order: session.dayOrder,
          p_semester_snapshot: session.semesterSnapshot,
          p_class_name_snapshot: session.classNameSnapshot,
          p_od_policy_snapshot: session.odPolicySnapshot,
          p_finalized_at: session.finalizedAt,
          p_records: records.map((r) => ({
            id: r.id,
            enrollment_id: r.enrollmentId,
            student_name_snapshot: r.studentNameSnapshot,
            roll_number_snapshot: r.rollNumberSnapshot,
            attendance_status: r.attendanceStatus,
          })),
          p_expected_revision: expectedRevision ?? null,
        });
        if (error) throw error;

        const returnedRow = Array.isArray(rpcData) ? rpcData[0] : rpcData;
        await db.sessions.update(session.id, {
          syncState: 'synced',
          syncError: null,
          revision:
            typeof returnedRow?.revision === 'number'
              ? returnedRow.revision
              : (session.revision ?? 1),
          updatedAt:
            typeof returnedRow?.updated_at === 'string'
              ? returnedRow.updated_at
              : session.updatedAt,
        });
      } else if (item.entityType === 'delete_session') {
        const { id } = item.payload as { id: string };
        const { error } = await supabase.from('attendance_sessions').delete().eq('id', id);
        if (error) throw error;
      }

      await db.syncQueue.delete(item.id);
      pushed += 1;
    } catch (err) {
      failed += 1;
      const msg = err instanceof Error ? err.message : 'Unknown sync error';
      if (!firstError) firstError = msg;
      await db.syncQueue.update(item.id, {
        attempts: item.attempts + 1,
        lastError: msg,
        updatedAt: new Date().toISOString(),
      });
      if (item.entityType === 'session') {
        await db.sessions.update(item.entityId, { syncState: 'failed', syncError: msg });
      }
    }
  }

  let pulled = 0;
  if (failed === 0) {
    pulled = await pullRemoteSnapshot(ownerId);
  }

  return { pushed, pulled, failed, error: firstError };
}

async function pullRemoteSnapshot(ownerId: string): Promise<number> {
  const supabase = getSupabaseClient();
  if (!supabase) return 0;

  const [classesRes, studentsRes, enrollmentsRes, sessionsRes, recordsRes, calendarRes, prefsRes] =
    await Promise.all([
      supabase.from('classes').select('*').eq('owner_id', ownerId),
      supabase.from('students').select('*').eq('owner_id', ownerId),
      supabase.from('class_enrollments').select('*'),
      supabase.from('attendance_sessions').select('*'),
      supabase.from('attendance_records').select('*'),
      supabase.from('academic_calendar').select('*'),
      supabase.from('user_preferences').select('*').eq('owner_id', ownerId).maybeSingle(),
    ]);

  if (classesRes.error || studentsRes.error || sessionsRes.error) {
    return 0;
  }

  let count = 0;
  await db.transaction(
    'rw',
    [db.classes, db.students, db.enrollments, db.sessions, db.records, db.calendar, db.preferences],
    async () => {
      if (classesRes.data) {
        for (const row of classesRes.data) {
          await db.classes.put({
            id: row.id,
            ownerId,
            name: row.name,
            department: row.department ?? '',
            academicYear: row.academic_year ?? '',
            yearOfStudy: row.year_of_study ?? 1,
            section: row.section ?? '',
            semesterNumber: row.semester_number ?? 1,
            semesterType: row.semester_type === 'Odd' ? 'Odd' : 'Even',
            sessionTypes: row.session_types ?? ['FN', 'AN'],
            dayOrderCycle: row.day_order_cycle ?? 6,
            description: row.description ?? '',
            archivedAt: row.archived_at ?? null,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          });
          count += 1;
        }
      }

      if (studentsRes.data) {
        for (const row of studentsRes.data) {
          await db.students.put({
            id: row.id,
            ownerId,
            fullName: row.full_name,
            registerNumber: row.register_number ?? null,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          });
        }
      }

      if (enrollmentsRes.data) {
        for (const row of enrollmentsRes.data) {
          await db.enrollments.put({
            id: row.id,
            ownerId,
            classId: row.class_id,
            studentId: row.student_id,
            rollNumber: row.roll_number,
            enrolledAt: row.enrolled_at,
            leftAt: row.left_at ?? null,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          });
        }
      }

      if (sessionsRes.data) {
        for (const row of sessionsRes.data) {
          await db.sessions.put({
            id: row.id,
            ownerId,
            classId: row.class_id,
            attendanceDate: row.attendance_date,
            sessionType: row.session_type,
            dayOrder: row.day_order ?? null,
            sessionStatus: row.session_status,
            semesterSnapshot: row.semester_snapshot,
            classNameSnapshot: row.class_name_snapshot,
            odPolicySnapshot: row.od_policy_snapshot,
            finalizedAt: row.finalized_at ?? null,
            revision: typeof row.revision === 'number' ? row.revision : 1,
            syncState: 'synced',
            syncError: null,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          });
          count += 1;
        }
      }

      if (recordsRes.data) {
        for (const row of recordsRes.data) {
          await db.records.put({
            id: row.id,
            ownerId,
            sessionId: row.session_id,
            enrollmentId: row.enrollment_id,
            studentNameSnapshot: row.student_name_snapshot,
            rollNumberSnapshot: row.roll_number_snapshot,
            attendanceStatus: row.attendance_status,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          });
        }
      }

      if (calendarRes.data) {
        for (const row of calendarRes.data) {
          await db.calendar.put({
            id: row.id,
            ownerId,
            classId: row.class_id,
            calendarDate: row.calendar_date,
            isWorkingDay: row.is_working_day,
            dayOrder: row.day_order ?? null,
            createdAt: row.created_at,
            updatedAt: row.updated_at,
          });
        }
      }

      if (prefsRes.data) {
        const localPrefs = await db.preferences.get(ownerId);
        await db.preferences.put({
          ownerId,
          theme: prefsRes.data.theme ?? localPrefs?.theme ?? 'system',
          timezone: prefsRes.data.timezone ?? localPrefs?.timezone ?? 'Asia/Kolkata',
          defaultSession: prefsRes.data.default_session ?? localPrefs?.defaultSession ?? 'AUTO',
          sessionTimings: prefsRes.data.session_timings ?? localPrefs?.sessionTimings,
          preferred_template: undefined,
          preferredTemplate:
            prefsRes.data.preferred_template ?? localPrefs?.preferredTemplate ?? 'college',
          hapticsEnabled: prefsRes.data.haptics_enabled ?? localPrefs?.hapticsEnabled ?? true,
          odPolicy: prefsRes.data.od_policy ?? localPrefs?.odPolicy ?? 'COUNT_AS_PRESENT',
          showNamesInGrid: prefsRes.data.show_names_in_grid ?? localPrefs?.showNamesInGrid ?? false,
          lastClassId: localPrefs?.lastClassId ?? null,
          onboardingCompleted: localPrefs?.onboardingCompleted ?? true,
          cloudSyncEnabled: localPrefs?.cloudSyncEnabled ?? true,
          updatedAt: prefsRes.data.updated_at,
        } as UserPreferences);
      }
    },
  );

  return count;
}
