import type { OdPolicy, SessionType, TemplateStyle } from './types';
import { compareRollNumbers } from './rollNumbers';
import { computeAttendanceSummary } from './attendance';
import { formatDisplayDateDDMMYYYY } from './date';

export interface ReportStudentItem {
  rollNumber: string;
  studentName: string;
  status: 'PRESENT' | 'ABSENT' | 'ON_DUTY';
}

export interface AttendanceReportInput {
  className: string;
  semesterLabel: string; // e.g. "Even Sem" or "Odd Sem"
  attendanceDate: string; // YYYY-MM-DD
  sessionType: SessionType;
  dayOrder: number | null;
  odPolicy: OdPolicy;
  students: readonly ReportStudentItem[];
  countsOverride?: {
    onRoll: number;
    absentCount: number;
    odCount: number;
    countOnly?: boolean;
  };
}

function formatReportStudentLine(item: ReportStudentItem): string {
  const roll = item.rollNumber.trim();
  const name = item.studentName.trim();
  return name ? `${roll} ${name}` : roll;
}

function formatStudentList(
  items: readonly ReportStudentItem[],
  expectedCount?: number,
  countOnly?: boolean,
): string {
  if (countOnly) {
    return (expectedCount ?? 0) === 0 ? 'Nil' : 'Not supplied (count-only report)';
  }
  if (items.length === 0) return 'Nil';
  return items.map(formatReportStudentLine).join('\n');
}

export function formatAttendanceReport(
  input: AttendanceReportInput,
  template: TemplateStyle,
): string {
  const sorted = [...input.students].sort((a, b) =>
    compareRollNumbers(a.rollNumber, b.rollNumber),
  );
  const absentees = sorted.filter((s) => s.status === 'ABSENT');
  const odStudents = sorted.filter((s) => s.status === 'ON_DUTY');

  const summary = input.countsOverride
    ? (() => {
        const onRoll = Math.max(0, input.countsOverride.onRoll);
        const absent = Math.max(0, input.countsOverride.absentCount);
        const od = Math.max(0, input.countsOverride.odCount);
        const present = Math.max(0, onRoll - absent - od);
        const creditedPresent =
          input.odPolicy === 'COUNT_AS_PRESENT' ? present + od : present;
        const attendancePercentage =
          onRoll > 0 ? Math.round((creditedPresent / onRoll) * 1000) / 10 : 0;
        return { onRoll, present, absent, od, creditedPresent, attendancePercentage };
      })()
    : computeAttendanceSummary(
        sorted.map((s) => s.status),
        input.odPolicy,
      );

  const countOnly = Boolean(input.countsOverride?.countOnly);
  const displayDate = formatDisplayDateDDMMYYYY(input.attendanceDate);
  const dayOrderText = input.dayOrder !== null ? String(input.dayOrder) : 'Not specified';

  if (template === 'college') {
    const lines: string[] = [
      `Class : ${input.className.trim() || 'Class'}`,
      input.semesterLabel,
      `Date: ${displayDate} (${input.sessionType})`,
      `Day order: ${dayOrderText}`,
      '',
      `No on Roll: ${summary.onRoll}`,
      `No of Present: ${summary.present}`,
    ];

    if (summary.od > 0) {
      lines.push(`No of OD: ${summary.od}`);
      if (input.odPolicy === 'COUNT_AS_PRESENT') {
        lines.push(`Credited Present (incl. OD): ${summary.creditedPresent}`);
      }
    }

    lines.push(`No of Absentees: ${summary.absent}`);
    lines.push('');
    lines.push('Roll no. of Absentees:');
    lines.push('');
    lines.push(formatStudentList(absentees, summary.absent, countOnly));
    lines.push('');
    lines.push('Roll no. of OD students:');
    lines.push(formatStudentList(odStudents, summary.od, countOnly));

    return lines.join('\n');
  }

  if (template === 'professional') {
    const lines: string[] = [
      `*Attendance Report — ${input.className.trim() || 'Class'}*`,
      `${input.semesterLabel} | ${displayDate} (${input.sessionType}) | Day Order: ${dayOrderText}`,
      '',
      `*Summary*`,
      `On Roll: ${summary.onRoll}`,
      `Present: ${summary.present}`,
      `Absent: ${summary.absent}`,
      `On Duty (OD): ${summary.od}`,
    ];

    if (summary.od > 0 && input.odPolicy === 'COUNT_AS_PRESENT') {
      lines.push(`Credited Attendance: ${summary.creditedPresent}/${summary.onRoll} (${summary.attendancePercentage}%)`);
    } else {
      lines.push(`Attendance: ${summary.attendancePercentage}%`);
    }

    lines.push('');
    lines.push('*Absentees:*');
    lines.push(formatStudentList(absentees, summary.absent, countOnly));
    lines.push('');
    lines.push('*On Duty (OD):*');
    lines.push(formatStudentList(odStudents, summary.od, countOnly));

    return lines.join('\n');
  }

  // compact
  const absentCompact = countOnly
    ? summary.absent === 0
      ? 'Nil'
      : `Not supplied (${summary.absent})`
    : absentees.length === 0
      ? 'Nil'
      : absentees.map(formatReportStudentLine).join(', ');
  const odCompact = countOnly
    ? summary.od === 0
      ? 'Nil'
      : `Not supplied (${summary.od})`
    : odStudents.length === 0
      ? 'Nil'
      : odStudents.map(formatReportStudentLine).join(', ');

  const summaryLine =
    summary.od > 0 && input.odPolicy === 'COUNT_AS_PRESENT'
      ? `On Roll: ${summary.onRoll} | Present: ${summary.present} | OD: ${summary.od} (Credited: ${summary.creditedPresent}) | Absent: ${summary.absent}`
      : `On Roll: ${summary.onRoll} | Present: ${summary.present} | OD: ${summary.od} | Absent: ${summary.absent}`;

  return [
    `${input.className.trim() || 'Class'} (${input.semesterLabel}) — ${displayDate} (${input.sessionType}) | Day ${dayOrderText}`,
    summaryLine,
    `Absentees: ${absentCompact}`,
    `OD: ${odCompact}`,
  ].join('\n');
}
