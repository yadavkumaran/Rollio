import { describe, expect, it } from 'vitest';
import {
  computeAttendanceSummary,
  computeStudentStats,
  toggleAttendanceTap,
} from '../../src/domain/attendance';
import {
  compareRollNumbers,
  matchBulkRollNumbers,
  sortByRollNumber,
} from '../../src/domain/rollNumbers';
import { formatAttendanceReport } from '../../src/domain/formatter';
import {
  formatDisplayDateDDMMYYYY,
  getCurrentDateInTimezone,
  suggestSessionType,
  DEFAULT_SESSION_TIMINGS,
} from '../../src/domain/date';
import {
  parseDelimitedText,
  parseSmartTextLines,
  validateImportRows,
} from '../../src/domain/importer';

describe('Attendance domain rules', () => {
  it('transitions statuses cleanly in Absent and OD modes', () => {
    expect(toggleAttendanceTap('PRESENT', 'ABSENT')).toBe('ABSENT');
    expect(toggleAttendanceTap('ABSENT', 'ABSENT')).toBe('PRESENT');
    expect(toggleAttendanceTap('ON_DUTY', 'ABSENT')).toBe('ABSENT');

    expect(toggleAttendanceTap('PRESENT', 'ON_DUTY')).toBe('ON_DUTY');
    expect(toggleAttendanceTap('ON_DUTY', 'ON_DUTY')).toBe('PRESENT');
    expect(toggleAttendanceTap('ABSENT', 'ON_DUTY')).toBe('ON_DUTY');
  });

  it('computes physical presence and OD credit accurately without double counting', () => {
    const statuses = [
      ...Array(54).fill('PRESENT'),
      ...Array(9).fill('ABSENT'),
      ...Array(2).fill('ON_DUTY'),
    ];
    const counted = computeAttendanceSummary(statuses, 'COUNT_AS_PRESENT');
    expect(counted.onRoll).toBe(65);
    expect(counted.present).toBe(54);
    expect(counted.absent).toBe(9);
    expect(counted.od).toBe(2);
    expect(counted.creditedPresent).toBe(56);
    expect(counted.attendancePercentage).toBe(86.2);

    const excluded = computeAttendanceSummary(statuses, 'EXCLUDE_FROM_CREDIT');
    expect(excluded.onRoll).toBe(65);
    expect(excluded.present).toBe(54);
    expect(excluded.creditedPresent).toBe(54);
    expect(excluded.attendancePercentage).toBe(83.1);
  });

  it('handles zero absentees and all students absent', () => {
    const allPresent = computeAttendanceSummary(Array(30).fill('PRESENT'), 'COUNT_AS_PRESENT');
    expect(allPresent.absent).toBe(0);
    expect(allPresent.present).toBe(30);
    expect(allPresent.attendancePercentage).toBe(100);

    const allAbsent = computeAttendanceSummary(Array(30).fill('ABSENT'), 'COUNT_AS_PRESENT');
    expect(allAbsent.absent).toBe(30);
    expect(allAbsent.present).toBe(0);
    expect(allAbsent.attendancePercentage).toBe(0);
  });

  it('returns null percentage when student has no saved attendance history', () => {
    const empty = computeStudentStats([]);
    expect(empty.totalSessions).toBe(0);
    expect(empty.percentage).toBeNull();
  });
});

describe('Natural roll number sorting and bulk matching', () => {
  it('preserves leading zeros and sorts numeric rolls before lateral entry rolls', () => {
    const input = [
      { rollNumber: 'L02' },
      { rollNumber: '10' },
      { rollNumber: '02' },
      { rollNumber: 'L01' },
      { rollNumber: '01' },
      { rollNumber: '4' },
      { rollNumber: '65' },
    ];
    const sorted = sortByRollNumber(input).map((x) => x.rollNumber);
    expect(sorted).toEqual(['01', '02', '4', '10', '65', 'L01', 'L02']);
    expect(compareRollNumbers('01', '02')).toBeLessThan(0);
  });

  it('matches bulk roll numbers and surfaces unmatched values without ignoring them', () => {
    const roster = [
      { enrollmentId: '1', rollNumber: '04', fullName: 'Sathya sri' },
      { enrollmentId: '2', rollNumber: '10', fullName: 'Raskshan' },
      { enrollmentId: '3', rollNumber: 'L01', fullName: 'Abrnna' },
    ];
    const res = matchBulkRollNumbers('4, 10, 4, l01, 99, L99', roster);
    expect(res.matched.map((m) => m.rollNumber)).toEqual(['04', '10', 'L01']);
    expect(res.unmatched).toEqual(['99', 'L99']);
    expect(res.duplicates).toEqual(['4']);
  });
});

describe('WhatsApp formatter and date utilities', () => {
  it('generates exact College Format preserving capitalization and Nil for empty OD', () => {
    const msg = formatAttendanceReport(
      {
        className: 'II AIML',
        semesterLabel: 'Even Sem',
        attendanceDate: '2026-11-30',
        sessionType: 'FN',
        dayOrder: 4,
        odPolicy: 'COUNT_AS_PRESENT',
        students: [
          { rollNumber: '4', studentName: 'Sathya sri', status: 'ABSENT' },
          { rollNumber: '10', studentName: 'Raskshan', status: 'ABSENT' },
          { rollNumber: '23', studentName: 'AKARSHANA', status: 'ABSENT' },
          { rollNumber: 'L01', studentName: 'Abrnna', status: 'ABSENT' },
          ...Array.from({ length: 61 }, (_, i) => ({
            rollNumber: String(i + 100),
            studentName: `Student ${i + 100}`,
            status: 'PRESENT' as const,
          })),
        ],
      },
      'college',
    );

    expect(msg).toContain('Class : II AIML');
    expect(msg).toContain('Even Sem');
    expect(msg).toContain('Date: 30-11-2026 (FN)');
    expect(msg).toContain('Day order: 4');
    expect(msg).toContain('No on Roll: 65');
    expect(msg).toContain('No of Present: 61');
    expect(msg).toContain('No of Absentees: 4');
    expect(msg).toContain('4 Sathya sri');
    expect(msg).toContain('23 AKARSHANA');
    expect(msg).toContain('L01 Abrnna');
    expect(msg).toContain('Roll no. of OD students:\nNil');
  });

  it('formats Nil for zero absentees across templates', () => {
    const input = {
      className: 'III CSE',
      semesterLabel: 'Odd Sem',
      attendanceDate: '2026-12-03',
      sessionType: 'AN' as const,
      dayOrder: 2,
      odPolicy: 'EXCLUDE_FROM_CREDIT' as const,
      students: [{ rollNumber: '01', studentName: 'Ananya', status: 'PRESENT' as const }],
    };

    expect(formatAttendanceReport(input, 'college')).toContain('Roll no. of Absentees:\n\nNil');
    expect(formatAttendanceReport(input, 'professional')).toContain('*Absentees:*\nNil');
    expect(formatAttendanceReport(input, 'compact')).toContain('Absentees: Nil');
  });

  it('handles all-absent, multiple lateral entries, long names, missing day order, and OD policies without emojis', () => {
    const students = [
      { rollNumber: '01', studentName: 'Synthetic Long Student Name With Multiple Initials K.V.R.', status: 'ABSENT' as const },
      { rollNumber: 'L01', studentName: 'Lateral Synthetic One', status: 'ABSENT' as const },
      { rollNumber: 'L02', studentName: 'Lateral Synthetic Two', status: 'ON_DUTY' as const },
    ];
    const msgCredit = formatAttendanceReport(
      {
        className: 'II AIML',
        semesterLabel: 'Odd Sem',
        attendanceDate: '2026-12-03',
        sessionType: 'FN',
        dayOrder: null,
        odPolicy: 'COUNT_AS_PRESENT',
        students,
      },
      'college',
    );
    expect(msgCredit).toContain('Odd Sem\nDate: 03-12-2026 (FN)\nDay order: Not specified');
    expect(msgCredit).toContain('No on Roll: 3\nNo of Present: 0\nNo of OD: 1\nCredited Present (incl. OD): 1\nNo of Absentees: 2');
    expect(msgCredit).toContain('01 Synthetic Long Student Name With Multiple Initials K.V.R.\nL01 Lateral Synthetic One');
    expect(msgCredit).toContain('Roll no. of OD students:\nL02 Lateral Synthetic Two');

    const msgExclude = formatAttendanceReport(
      {
        className: 'II AIML',
        semesterLabel: 'Odd Sem',
        attendanceDate: '2026-12-03',
        sessionType: 'FN',
        dayOrder: 5,
        odPolicy: 'EXCLUDE_FROM_CREDIT',
        students,
      },
      'college',
    );
    expect(msgExclude).not.toContain('Credited Present');
  });

  it('formats dates and suggests FN/AN in Asia/Kolkata', () => {
    expect(formatDisplayDateDDMMYYYY('2026-11-30')).toBe('30-11-2026');
    expect(getCurrentDateInTimezone('Asia/Kolkata', new Date('2026-11-30T04:00:00Z'))).toBe(
      '2026-11-30',
    );
    // 09:30 IST -> FN
    expect(
      suggestSessionType(
        'Asia/Kolkata',
        'AUTO',
        DEFAULT_SESSION_TIMINGS,
        new Date('2026-11-30T04:00:00Z'),
      ),
    ).toBe('FN');
    // 14:30 IST -> AN
    expect(
      suggestSessionType(
        'Asia/Kolkata',
        'AUTO',
        DEFAULT_SESSION_TIMINGS,
        new Date('2026-11-30T09:00:00Z'),
      ),
    ).toBe('AN');
  });
});

describe('Student import validation', () => {
  it('preserves leading zeros and catches duplicates and existing roster conflicts', () => {
    const csv = 'Roll No,Name,Reg No\n01,Aarav,24AI001\n01,Dup Aarav,24AI002\n02,Existing,24AI003\n,Missing Roll,';
    const rows = parseDelimitedText(csv);
    const result = validateImportRows(
      rows,
      { rollNumberCol: 0, fullNameCol: 1, registerNumberCol: 2 },
      true,
      ['02'],
    );
    expect(result.validRows).toHaveLength(1);
    expect(result.validRows[0]?.rollNumber).toBe('01');
    expect(result.duplicateInFileRows).toHaveLength(1);
    expect(result.existingRosterConflicts).toHaveLength(1);
    expect(result.invalidRows).toHaveLength(1);
  });

  it('parses smart pasted text lines', () => {
    const rows = parseSmartTextLines('01 - Aarav\nL01 Abrnna');
    expect(rows).toEqual([
      ['01', 'Aarav'],
      ['L01', 'Abrnna'],
    ]);
  });
});
