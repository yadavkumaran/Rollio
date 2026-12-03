import { describe, expect, it } from 'vitest';
import {
  parseManualAttendanceInput,
  removeRollFromManualInput,
  validateManualAttendanceState,
} from '../../src/domain/manualParser';
import { formatAttendanceReport } from '../../src/domain/formatter';
import type { RosterStudent } from '../../src/domain/types';

const SAMPLE_ROSTER: RosterStudent[] = [
  {
    enrollmentId: 'e4',
    studentId: 's4',
    classId: 'c1',
    rollNumber: '04',
    fullName: 'Sathya sri',
    registerNumber: null,
    enrolledAt: '2026-12-01T00:00:00Z',
    leftAt: null,
  },
  {
    enrollmentId: 'e10',
    studentId: 's10',
    classId: 'c1',
    rollNumber: '10',
    fullName: 'Raskshan',
    registerNumber: null,
    enrolledAt: '2026-12-01T00:00:00Z',
    leftAt: null,
  },
  {
    enrollmentId: 'e14',
    studentId: 's14',
    classId: 'c1',
    rollNumber: '14',
    fullName: 'Mohanapriya',
    registerNumber: null,
    enrolledAt: '2026-12-01T00:00:00Z',
    leftAt: null,
  },
  {
    enrollmentId: 'e23',
    studentId: 's23',
    classId: 'c1',
    rollNumber: '23',
    fullName: 'AKARSHANA',
    registerNumber: null,
    enrolledAt: '2026-12-01T00:00:00Z',
    leftAt: null,
  },
  {
    enrollmentId: 'eL01',
    studentId: 'sL01',
    classId: 'c1',
    rollNumber: 'L01',
    fullName: 'Abrnna',
    registerNumber: null,
    enrolledAt: '2026-12-01T00:00:00Z',
    leftAt: null,
  },
];

describe('Manual attendance parser & validator', () => {
  it('parses roll-only lists, roll+name lists preserving capitalization, Tamil text, commas, hyphens, and extra spaces', () => {
    const rollOnly = parseManualAttendanceInput('4, 10 - 14 ; 15\nL01   L02');
    expect(rollOnly.invalidTokens).toEqual([]);
    expect(rollOnly.tokens.map((t) => t.rollNumber)).toEqual(['4', '10', '14', '15', 'L01', 'L02']);

    const withNames = parseManualAttendanceInput(
      '4   Sathya sri\n23 - AKARSHANA\n12 கவின் குமார்\nL01 Abrnna',
    );
    expect(withNames.invalidTokens).toEqual([]);
    expect(withNames.tokens).toEqual([
      { rawText: '4   Sathya sri', rollNumber: '4', manualName: 'Sathya sri' },
      { rawText: '23 - AKARSHANA', rollNumber: '23', manualName: 'AKARSHANA' },
      { rawText: '12 கவின் குமார்', rollNumber: '12', manualName: 'கவின் குமார்' },
      { rawText: 'L01 Abrnna', rollNumber: 'L01', manualName: 'Abrnna' },
    ]);
  });

  it('auto-resolves student names when a roster is selected and highlights unknown rolls without fabricating names', () => {
    const result = validateManualAttendanceState({
      absentInput: '4, 10, 14, l01, 99',
      odInput: '',
      totalOnRoll: 5,
      odPolicy: 'COUNT_AS_PRESENT',
      roster: SAMPLE_ROSTER,
    });

    expect(result.absent.entries.map((e) => `${e.rollNumber} ${e.studentName}`)).toEqual([
      '04 Sathya sri',
      '10 Raskshan',
      '14 Mohanapriya',
      'L01 Abrnna',
    ]);
    expect(result.absent.unknownInRoster).toEqual(['99']);
    expect(result.hasRosterUnresolved).toBe(true);
    expect(result.hasBlockingErrors).toBe(true);
  });

  it('calculates physical present vs OD credit accurately in standalone manual mode', () => {
    const nineAbsentees = '4 Sathya sri\n10 Raskshan\n14 Mohanapriya\n15 Mayakrishnan\n23 AKARSHANA\n34 KARTHIKEYAN\n35 Nithish\n43 Kirushanth\nL01 Abrnna';
    const twoOd = '01 Aarav Kumar\n02 Aditi Sharma';

    const creditRes = validateManualAttendanceState({
      absentInput: nineAbsentees,
      odInput: twoOd,
      totalOnRoll: 65,
      odPolicy: 'COUNT_AS_PRESENT',
    });

    expect(creditRes.hasBlockingErrors).toBe(false);
    expect(creditRes.summary.onRoll).toBe(65);
    expect(creditRes.summary.present).toBe(54);
    expect(creditRes.summary.absent).toBe(9);
    expect(creditRes.summary.od).toBe(2);
    expect(creditRes.summary.creditedPresent).toBe(56);

    const excludeRes = validateManualAttendanceState({
      absentInput: nineAbsentees,
      odInput: twoOd,
      totalOnRoll: 65,
      odPolicy: 'EXCLUDE_FROM_CREDIT',
    });
    expect(excludeRes.summary.present).toBe(54);
    expect(excludeRes.summary.creditedPresent).toBe(54);
  });

  it('detects duplicates, absent+OD overlap, invalid tokens, and exceeding strength without silently dropping entries', () => {
    const result = validateManualAttendanceState({
      absentInput: '4, 04, -5, @@@, 10',
      odInput: '10, 14, 20, 21',
      totalOnRoll: 4,
      odPolicy: 'COUNT_AS_PRESENT',
    });

    expect(result.absent.duplicates).toEqual(['04']);
    expect(result.absent.invalidTokens).toEqual(['-5', '@@@']);
    expect(result.overlappingRolls).toEqual(['10']);
    expect(result.strengthError).toContain('exceeds Total on Roll');
    expect(result.hasBlockingErrors).toBe(true);

    // Overlap resolution removes cleanly from targeted list
    expect(removeRollFromManualInput('10, 14, 20', '10')).toBe('14, 20');
  });

  it('formats standalone reports cleanly for roll-only entries, empty Nil lists, and count-only reports', () => {
    const standaloneMsg = formatAttendanceReport(
      {
        className: 'II AIML',
        semesterLabel: 'Even Sem',
        attendanceDate: '2026-11-30',
        sessionType: 'FN',
        dayOrder: 4,
        odPolicy: 'COUNT_AS_PRESENT',
        students: [
          { rollNumber: '4', studentName: '', status: 'ABSENT' },
          { rollNumber: 'L01', studentName: 'Abrnna', status: 'ABSENT' },
        ],
        countsOverride: { onRoll: 65, absentCount: 2, odCount: 0 },
      },
      'college',
    );
    expect(standaloneMsg).toContain('No on Roll: 65\nNo of Present: 63\nNo of Absentees: 2');
    expect(standaloneMsg).toContain('\n4\nL01 Abrnna\n');
    expect(standaloneMsg).toContain('Roll no. of OD students:\nNil');

    const countOnlyMsg = formatAttendanceReport(
      {
        className: 'II AIML',
        semesterLabel: 'Even Sem',
        attendanceDate: '2026-11-30',
        sessionType: 'FN',
        dayOrder: 4,
        odPolicy: 'COUNT_AS_PRESENT',
        students: [],
        countsOverride: { onRoll: 65, absentCount: 3, odCount: 0, countOnly: true },
      },
      'college',
    );
    expect(countOnlyMsg).toContain('No of Present: 62');
    expect(countOnlyMsg).toContain('Not supplied (count-only report)');
    expect(countOnlyMsg).toContain('Roll no. of OD students:\nNil');
  });
});
