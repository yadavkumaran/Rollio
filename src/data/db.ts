import Dexie, { type Table } from 'dexie';
import type {
  AcademicCalendarEntry,
  AttendanceDraft,
  AttendanceRecord,
  AttendanceSession,
  ClassEnrollment,
  FacultyClass,
  ManualQuickDraft,
  StandaloneAttendanceReport,
  Student,
  SyncQueueItem,
  UserPreferences,
} from '../domain/types';

export interface MetaItem {
  key: string;
  value: string;
}

export class RollioDatabase extends Dexie {
  classes!: Table<FacultyClass, string>;
  students!: Table<Student, string>;
  enrollments!: Table<ClassEnrollment, string>;
  sessions!: Table<AttendanceSession, string>;
  records!: Table<AttendanceRecord, string>;
  drafts!: Table<AttendanceDraft, string>;
  calendar!: Table<AcademicCalendarEntry, string>;
  preferences!: Table<UserPreferences, string>;
  syncQueue!: Table<SyncQueueItem, string>;
  meta!: Table<MetaItem, string>;
  manualDrafts!: Table<ManualQuickDraft, string>;
  manualReports!: Table<StandaloneAttendanceReport, string>;

  constructor(dbName: string = 'rollio_db') {
    super(dbName);
    this.version(1).stores({
      classes: 'id, ownerId, archivedAt, updatedAt',
      students: 'id, ownerId, updatedAt',
      enrollments: 'id, ownerId, classId, studentId, leftAt, [ownerId+classId]',
      sessions:
        'id, ownerId, classId, attendanceDate, sessionType, [ownerId+classId+attendanceDate+sessionType]',
      records: 'id, ownerId, sessionId, enrollmentId, [sessionId+enrollmentId]',
      drafts: 'id, ownerId, classId, [ownerId+classId+attendanceDate+sessionType]',
      calendar: 'id, ownerId, classId, calendarDate, [ownerId+classId+calendarDate]',
      preferences: 'ownerId',
      syncQueue: 'id, ownerId, entityType, entityId, createdAt',
      meta: 'key',
    });
    this.version(2).stores({
      manualDrafts: 'id, ownerId, updatedAt',
      manualReports: 'id, ownerId, attendanceDate, sessionType, [ownerId+attendanceDate]',
    });
  }
}

export const db = new RollioDatabase();
