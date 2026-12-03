import type {
  AttendanceRecord,
  AttendanceStatus,
  AttendanceSummary,
  OdPolicy,
  RosterStudent,
} from './types';

export function computeAttendanceSummary(
  statuses: readonly AttendanceStatus[],
  odPolicy: OdPolicy,
): AttendanceSummary {
  let present = 0;
  let absent = 0;
  let od = 0;

  for (const status of statuses) {
    if (status === 'PRESENT') present += 1;
    else if (status === 'ABSENT') absent += 1;
    else if (status === 'ON_DUTY') od += 1;
  }

  const onRoll = present + absent + od;
  const creditedPresent = odPolicy === 'COUNT_AS_PRESENT' ? present + od : present;
  const attendancePercentage =
    onRoll > 0 ? Math.round((creditedPresent / onRoll) * 1000) / 10 : 0;

  return {
    onRoll,
    present,
    absent,
    od,
    creditedPresent,
    attendancePercentage,
  };
}

export function computeRosterSummary(
  roster: readonly RosterStudent[],
  statusMap: Readonly<Record<string, AttendanceStatus>>,
  odPolicy: OdPolicy,
): AttendanceSummary {
  const statuses = roster.map((student) => statusMap[student.enrollmentId] ?? 'PRESENT');
  return computeAttendanceSummary(statuses, odPolicy);
}

export function computeRecordsSummary(
  records: readonly AttendanceRecord[],
  odPolicy: OdPolicy,
): AttendanceSummary {
  return computeAttendanceSummary(
    records.map((r) => r.attendanceStatus),
    odPolicy,
  );
}

/**
 * Transitions a student's status for a tap in either Absent mode or OD mode.
 * - Absent mode: PRESENT <-> ABSENT; tapping ON_DUTY clears back to PRESENT.
 * - OD mode: PRESENT <-> ON_DUTY; tapping ABSENT switches to ON_DUTY.
 */
export function toggleAttendanceTap(
  current: AttendanceStatus,
  mode: 'ABSENT' | 'ON_DUTY',
): AttendanceStatus {
  if (mode === 'ABSENT') {
    return current === 'ABSENT' ? 'PRESENT' : 'ABSENT';
  }
  return current === 'ON_DUTY' ? 'PRESENT' : 'ON_DUTY';
}

export interface StudentAttendanceStats {
  totalSessions: number;
  presentCount: number;
  absentCount: number;
  odCount: number;
  percentage: number | null; // null when there are no saved sessions yet
}

export function computeStudentStats(
  history: readonly { status: AttendanceStatus; odPolicy: OdPolicy }[],
): StudentAttendanceStats {
  if (history.length === 0) {
    return {
      totalSessions: 0,
      presentCount: 0,
      absentCount: 0,
      odCount: 0,
      percentage: null,
    };
  }

  let presentCount = 0;
  let absentCount = 0;
  let odCount = 0;
  let credited = 0;

  for (const item of history) {
    if (item.status === 'PRESENT') {
      presentCount += 1;
      credited += 1;
    } else if (item.status === 'ABSENT') {
      absentCount += 1;
    } else if (item.status === 'ON_DUTY') {
      odCount += 1;
      if (item.odPolicy === 'COUNT_AS_PRESENT') {
        credited += 1;
      }
    }
  }

  const percentage = Math.round((credited / history.length) * 1000) / 10;

  return {
    totalSessions: history.length,
    presentCount,
    absentCount,
    odCount,
    percentage,
  };
}
