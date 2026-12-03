export type AttendanceStatus = 'PRESENT' | 'ABSENT' | 'ON_DUTY';

export type SessionType = 'FN' | 'AN';

export type SemesterType = 'Odd' | 'Even';

export type SessionStatus = 'DRAFT' | 'FINALIZED';

export type OdPolicy = 'COUNT_AS_PRESENT' | 'EXCLUDE_FROM_CREDIT';

export type TemplateStyle = 'college' | 'professional' | 'compact';

export type ThemePreference = 'light' | 'dark' | 'system';

export type GridDensity = 'comfortable' | 'compact';

export type EntryMode = 'tap' | 'manual';

export type SyncStatus = 'local-only' | 'synced' | 'syncing' | 'pending' | 'failed' | 'offline';

export interface SessionTimings {
  fnStart: string; // HH:mm
  fnEnd: string;   // HH:mm
  anStart: string; // HH:mm
  anEnd: string;   // HH:mm
}

export interface FacultyClass {
  id: string;
  ownerId: string; // 'local' for local-only mode or Supabase user.id
  name: string;
  department: string;
  academicYear: string;
  yearOfStudy: number;
  section: string;
  semesterNumber: number;
  semesterType: SemesterType;
  sessionTypes: SessionType[];
  dayOrderCycle: number;
  description: string;
  isDemo?: boolean;
  archivedAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface Student {
  id: string;
  ownerId: string;
  fullName: string;
  registerNumber: string | null;
  photoDataUrl?: string | null;
  isDemo?: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface ClassEnrollment {
  id: string;
  ownerId: string;
  classId: string;
  studentId: string;
  rollNumber: string;
  enrolledAt: string;
  leftAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface RosterStudent {
  enrollmentId: string;
  studentId: string;
  classId: string;
  rollNumber: string;
  fullName: string;
  registerNumber: string | null;
  photoDataUrl?: string | null;
  enrolledAt: string;
  leftAt: string | null;
}

export interface AttendanceSession {
  id: string;
  ownerId: string;
  classId: string;
  attendanceDate: string; // YYYY-MM-DD
  sessionType: SessionType;
  dayOrder: number | null;
  sessionStatus: SessionStatus;
  semesterSnapshot: string;
  classNameSnapshot: string;
  odPolicySnapshot: OdPolicy;
  finalizedAt: string | null;
  revision?: number;
  syncState: 'local' | 'pending' | 'synced' | 'failed';
  syncError?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceRecord {
  id: string;
  ownerId: string;
  sessionId: string;
  enrollmentId: string;
  studentNameSnapshot: string;
  rollNumberSnapshot: string;
  attendanceStatus: AttendanceStatus;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceDraft {
  id: string; // `${ownerId}:${classId}:${attendanceDate}:${sessionType}`
  ownerId: string;
  classId: string;
  attendanceDate: string;
  sessionType: SessionType;
  dayOrder: number | null;
  statusesByEnrollmentId: Record<string, AttendanceStatus>;
  editingSessionId: string | null;
  updatedAt: string;
}

export interface AcademicCalendarEntry {
  id: string;
  ownerId: string;
  classId: string;
  calendarDate: string; // YYYY-MM-DD
  isWorkingDay: boolean;
  dayOrder: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface UserPreferences {
  ownerId: string;
  theme: ThemePreference;
  timezone: string;
  defaultSession: 'AUTO' | SessionType;
  sessionTimings: SessionTimings;
  preferredTemplate: TemplateStyle;
  hapticsEnabled: boolean;
  odPolicy: OdPolicy;
  showNamesInGrid: boolean;
  gridDensity?: GridDensity;
  reducedMotion?: boolean;
  preferredEntryMode?: EntryMode;
  autoSaveManualReports?: boolean;
  lastClassId: string | null;
  onboardingCompleted: boolean;
  cloudSyncEnabled: boolean;
  updatedAt: string;
}

export interface ManualQuickDraft {
  id: string; // `${ownerId}:quick-formatter`
  ownerId: string;
  classId: string | null;
  className: string;
  semesterType: SemesterType;
  attendanceDate: string; // YYYY-MM-DD
  sessionType: SessionType;
  dayOrder: number | null;
  totalOnRoll: number;
  absentInput: string;
  odInput: string;
  countOnlyMode: boolean;
  countOnlyAbsent: number;
  countOnlyOd: number;
  updatedAt: string;
}

export interface StandaloneReportStudent {
  rollNumber: string;
  studentName: string;
}

export interface StandaloneAttendanceReport {
  id: string;
  ownerId: string;
  className: string;
  semesterLabel: string;
  attendanceDate: string; // YYYY-MM-DD
  sessionType: SessionType;
  dayOrder: number | null;
  odPolicy: OdPolicy;
  totalOnRoll: number;
  presentCount: number;
  absentCount: number;
  odCount: number;
  creditedPresent: number;
  attendancePercentage: number;
  countOnlyMode: boolean;
  absentees: StandaloneReportStudent[];
  odStudents: StandaloneReportStudent[];
  templateUsed: TemplateStyle;
  formattedMessage: string;
  createdAt: string;
  updatedAt: string;
}

export interface AttendanceSummary {
  onRoll: number;
  present: number;
  absent: number;
  od: number;
  creditedPresent: number;
  attendancePercentage: number;
}

export interface SyncQueueItem {
  id: string;
  ownerId: string;
  entityType: 'class' | 'student' | 'enrollment' | 'session' | 'calendar' | 'preferences' | 'delete_session';
  entityId: string;
  payload: unknown;
  attempts: number;
  lastError: string | null;
  createdAt: string;
  updatedAt: string;
}
