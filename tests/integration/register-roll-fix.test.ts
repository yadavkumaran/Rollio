import { beforeEach, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { db } from '../../src/data/db';
import {
  LOCAL_OWNER_ID,
  createClass,
  finalizeAttendanceSession,
  getDraft,
  getSessionWithRecords,
  importStudentsBatch,
  listRoster,
  makeDraftId,
  migrateRegisterNumbersToShortRolls,
  saveDraft,
} from '../../src/data/repository';
import { parseExcelBuffer } from '../../src/domain/excelParser';
import { formatAttendanceReport } from '../../src/domain/formatter';
import {
  detectHeaderRow,
  guessColumnMapping,
  validateImportRows,
} from '../../src/domain/importer';
import { validateManualAttendanceState } from '../../src/domain/manualParser';
import {
  extractRollNumberFromRegister,
  extractRollNumbersForBatch,
  matchBulkRollNumbers,
  sortByRollNumber,
} from '../../src/domain/rollNumbers';

describe('Register number to short roll number extraction & migration', () => {
  beforeEach(async () => {
    await db.delete();
    await db.open();
  });

  it('extracts regular and lateral roll numbers accurately across formats', () => {
    const cases: [string, string, boolean][] = [
      ['25AM001', '1', false],
      ['25AM002', '2', false],
      ['25AM009', '9', false],
      ['25AM010', '10', false],
      ['25AM012', '12', false],
      ['25AM061', '61', false],
      ['25AML01', 'L01', true],
      ['25AML02', 'L02', true],
      ['25AML03', 'L03', true],
      ['25AML04', 'L04', true],
      ['  25am012  ', '12', false],
      [' 25aml01 ', 'L01', true],
      ['24AIML007', '7', false],
      ['24AIMLL02', 'L02', true],
      ['711725AM012', '12', false],
      ['711725AML01', 'L01', true],
      ['U25AM009', '9', false],
      ['U25AML03', 'L03', true],
      ['25-AM-012', '12', false],
      ['25.AM.L02', 'L02', true],
      ['AM25014', '14', false],
      ['AM25L01', 'L01', true],
    ];

    for (const [reg, expectedRoll, expectedLat] of cases) {
      const res = extractRollNumberFromRegister(reg);
      expect(res.recognized).toBe(true);
      expect(res.rollNumber).toBe(expectedRoll);
      expect(res.isLateral).toBe(expectedLat);
      expect(res.registerNumber).toBe(reg.trim());
    }

    // Custom institutional regex pattern support
    const customRes = extractRollNumberFromRegister('DEPT-25-B014', {
      customPattern: '^DEPT-\\d{2}-B(\\d+)$',
    });
    expect(customRes.recognized).toBe(true);
    expect(customRes.rollNumber).toBe('14');

    // Invalid/unrecognized register numbers are never stripped blindly
    for (const bad of ['ABC', 'XYZ-99-TEST', '25AM000', '25AML00', '123456']) {
      const res = extractRollNumberFromRegister(bad);
      expect(res.recognized).toBe(false);
      expect(res.rollNumber).toBe('');
    }
  });

  it('sorts regular numeric rolls naturally before lateral-entry rolls without filling gaps', () => {
    const unordered = [
      { rollNumber: 'L03' },
      { rollNumber: '12' },
      { rollNumber: '2' },
      { rollNumber: 'L01' },
      { rollNumber: '61' },
      { rollNumber: '10' },
      { rollNumber: '1' },
      { rollNumber: 'L04' },
      { rollNumber: '9' },
      { rollNumber: 'L02' },
    ];
    expect(sortByRollNumber(unordered).map((r) => r.rollNumber)).toEqual([
      '1',
      '2',
      '9',
      '10',
      '12',
      '61',
      'L01',
      'L02',
      'L03',
      'L04',
    ]);
  });

  it('maps Register No and Name of the Student columns, ignores S.No serials, allows overrides, and preserves explicit roll columns', async () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['S.No', 'Register No', 'Name of the Student'],
      ['1', '25AM001', 'Aarav'],
      ['2', '25AM004', 'Sathya sri'],
      ['3', '25AM010', 'Raskshan'],
      ['4', '25AM012', 'Priya'],
      ['5', '25AM014', 'Mohanapriya'],
      ['6', '25AML01', 'Abrnna'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Roster');
    const out = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Uint8Array;
    const copy = new Uint8Array(out.byteLength);
    copy.set(out);
    const parsed = await parseExcelBuffer(copy.buffer);
    const rows = parsed.sheetsByName['Roster'] ?? [];
    expect(detectHeaderRow(rows)).toBe(true);
    const mapping = guessColumnMapping(rows[0] ?? []);
    expect(mapping).toEqual({ rollNumberCol: null, fullNameCol: 2, registerNumberCol: 1 });

    const validation = validateImportRows(rows, mapping, true, []);
    expect(validation.invalidRows).toEqual([]);
    expect(validation.validRows.map((r) => ({ roll: r.rollNumber, reg: r.registerNumber }))).toEqual([
      { roll: '1', reg: '25AM001' },
      { roll: '4', reg: '25AM004' },
      { roll: '10', reg: '25AM010' },
      { roll: '12', reg: '25AM012' },
      { roll: '14', reg: '25AM014' },
      { roll: 'L01', reg: '25AML01' },
    ]);

    // Faculty override before importing
    const overridden = validateImportRows(rows, mapping, true, [], {
      rollOverrides: { 5: '12A' },
    });
    expect(overridden.validRows.find((r) => r.registerNumber === '25AM012')?.rollNumber).toBe('12A');

    // Duplicate derived roll detection (25AM012 and 25CS012 both yield "12")
    const dupRes = validateImportRows(
      [
        ['Register No', 'Name of the Student'],
        ['25AM012', 'Student A'],
        ['25CS012', 'Student B'],
      ],
      { rollNumberCol: null, fullNameCol: 1, registerNumberCol: 0 },
      true,
      [],
    );
    expect(dupRes.validRows).toHaveLength(1);
    expect(dupRes.duplicateInFileRows).toHaveLength(1);

    // Unfamiliar department code ending in L handled accurately in batch
    const batchLDept = extractRollNumbersForBatch([
      '25BT001',
      '25BT002',
      '25BT003',
      '25BT004',
      '25BT005',
      '25BTL01',
    ]);
    expect(batchLDept.map((b) => b.rollNumber)).toEqual(['1', '2', '3', '4', '5', 'L01']);

    // Long purely-numeric university register codes share common >= 5-digit prefix
    const numericUniRegs = Array.from({ length: 12 }, (_, i) => `717725243${String(i + 1).padStart(3, '0')}`);
    const numericExtracted = extractRollNumbersForBatch(numericUniRegs);
    expect(numericExtracted.map((r) => r.rollNumber)).toEqual(
      Array.from({ length: 12 }, (_, i) => String(i + 1)),
    );
  });

  it('migrates an existing 65-student class idempotently without losing IDs, names, register numbers, history, or drafts', async () => {
    const owner = 'faculty-mig-1';
    const cls = await createClass(owner, { name: 'II AM', semesterType: 'Even' });

    // Seed 65 students imported with full register numbers stored in `rollNumber` (61 regular + 4 lateral)
    const legacyRows = [];
    for (let i = 1; i <= 61; i += 1) {
      const reg = `25AM${String(i).padStart(3, '0')}`;
      const name =
        i === 4
          ? 'Sathya sri'
          : i === 10
            ? 'Raskshan'
            : i === 12
              ? 'Priya D'
              : i === 14
                ? 'Mohanapriya'
                : `Student ${i}`;
      legacyRows.push({ rollNumber: reg, fullName: name, registerNumber: null });
    }
    const lateralNames = ['Abrnna', 'Kiran L', 'Deepak L', 'Nandhini L'];
    for (let i = 1; i <= 4; i += 1) {
      legacyRows.push({
        rollNumber: `25AML0${i}`,
        fullName: lateralNames[i - 1] ?? `Lateral ${i}`,
        registerNumber: null,
      });
    }

    const imported = await importStudentsBatch(owner, cls.id, legacyRows);
    expect(imported.importedCount).toBe(65);

    const beforeRoster = await listRoster(owner, cls.id);
    expect(beforeRoster).toHaveLength(65);
    const idByName = new Map(beforeRoster.map((r) => [r.fullName, r]));

    // Record saved session with absentees (4, 10, 14, L01) and OD (12) + unfinished draft on student 2
    const saved = await finalizeAttendanceSession({
      ownerId: owner,
      classInfo: cls,
      attendanceDate: '2026-12-03',
      sessionType: 'FN',
      dayOrder: 3,
      odPolicy: 'COUNT_AS_PRESENT',
      roster: beforeRoster,
      statusesByEnrollmentId: {
        [idByName.get('Sathya sri')!.enrollmentId]: 'ABSENT',
        [idByName.get('Raskshan')!.enrollmentId]: 'ABSENT',
        [idByName.get('Mohanapriya')!.enrollmentId]: 'ABSENT',
        [idByName.get('Abrnna')!.enrollmentId]: 'ABSENT',
        [idByName.get('Priya D')!.enrollmentId]: 'ON_DUTY',
      },
    });
    await db.sessions.update(saved.session.id, { syncState: 'synced' });

    await saveDraft({
      id: makeDraftId(owner, cls.id, '2026-12-04', 'AN'),
      ownerId: owner,
      classId: cls.id,
      attendanceDate: '2026-12-04',
      sessionType: 'AN',
      dayOrder: 4,
      statusesByEnrollmentId: { [idByName.get('Student 2')!.enrollmentId]: 'ABSENT' },
      editingSessionId: null,
      updatedAt: '2026-12-04T00:00:00Z',
    });

    await db.syncQueue.clear();

    // Execute migration
    const migRes = await migrateRegisterNumbersToShortRolls(owner);
    expect(migRes.migratedCount).toBe(65);
    expect(migRes.updatedSnapshotsCount).toBe(65);
    expect(migRes.conflicts).toEqual([]);

    const afterRoster = await listRoster(owner, cls.id);
    expect(afterRoster).toHaveLength(65);
    expect(afterRoster.map((r) => r.rollNumber)).toEqual([
      ...Array.from({ length: 61 }, (_, i) => String(i + 1)),
      'L01',
      'L02',
      'L03',
      'L04',
    ]);

    const s12 = afterRoster.find((r) => r.rollNumber === '12')!;
    expect(s12.studentId).toBe(idByName.get('Priya D')!.studentId);
    expect(s12.enrollmentId).toBe(idByName.get('Priya D')!.enrollmentId);
    expect(s12.registerNumber).toBe('25AM012');

    // Verify saved session history & snapshots updated to short roll numbers
    const fullSession = await getSessionWithRecords(owner, saved.session.id);
    const absSnapshots = fullSession!.records
      .filter((r) => r.attendanceStatus === 'ABSENT')
      .map((r) => `${r.rollNumberSnapshot} ${r.studentNameSnapshot}`);
    expect(absSnapshots).toEqual(['4 Sathya sri', '10 Raskshan', '14 Mohanapriya', 'L01 Abrnna']);

    const msg = formatAttendanceReport(
      {
        className: cls.name,
        semesterLabel: 'Even Sem',
        attendanceDate: '2026-12-03',
        sessionType: 'FN',
        dayOrder: 3,
        odPolicy: 'COUNT_AS_PRESENT',
        students: fullSession!.records.map((r) => ({
          rollNumber: r.rollNumberSnapshot,
          studentName: r.studentNameSnapshot,
          status: r.attendanceStatus,
        })),
      },
      'college',
    );
    expect(msg).toContain('Roll no. of Absentees:\n\n4 Sathya sri\n10 Raskshan\n14 Mohanapriya\nL01 Abrnna');
    expect(msg).toContain('Roll no. of OD students:\n12 Priya D');

    // Unfinished draft remains intact
    const draftAfter = await getDraft(owner, cls.id, '2026-12-04', 'AN');
    expect(draftAfter?.statusesByEnrollmentId[idByName.get('Student 2')!.enrollmentId]).toBe('ABSENT');

    // Cloud sync queue received updated students, enrollments & synced session
    const queued = await db.syncQueue.where('ownerId').equals(owner).toArray();
    expect(queued.some((q) => q.entityType === 'enrollment')).toBe(true);
    expect(queued.some((q) => q.entityType === 'session')).toBe(true);

    // Repeat migration is idempotent (0 writes)
    await db.syncQueue.clear();
    const secondRun = await migrateRegisterNumbersToShortRolls(owner);
    expect(secondRun.migratedCount).toBe(0);
    expect(secondRun.updatedSnapshotsCount).toBe(0);
    expect(await db.syncQueue.where('ownerId').equals(owner).count()).toBe(0);
  });

  it('halts colliding or ambiguous records during migration without losing register numbers', async () => {
    const cls = await createClass(LOCAL_OWNER_ID, { name: 'Conflict Class' });
    await importStudentsBatch(LOCAL_OWNER_ID, cls.id, [
      { rollNumber: '25AM012', fullName: 'Duplicate A', registerNumber: null },
      { rollNumber: '25CS012', fullName: 'Duplicate B', registerNumber: null },
      { rollNumber: 'UNRECOGNIZED-99', fullName: 'Weird Format', registerNumber: null },
    ]);

    const res = await migrateRegisterNumbersToShortRolls(LOCAL_OWNER_ID);
    expect(res.migratedCount).toBe(0);
    expect(res.conflicts).toHaveLength(3);
    expect(res.conflicts.filter((c) => c.reason === 'duplicate')).toHaveLength(2);
    expect(res.conflicts.filter((c) => c.reason === 'ambiguous')).toHaveLength(1);

    const roster = await listRoster(LOCAL_OWNER_ID, cls.id);
    expect(roster).toHaveLength(3);
    expect(roster.every((r) => r.registerNumber !== null)).toBe(true);
  });

  it('resolves short roll, full register number, lateral entry, and name inputs to the same student without duplicates', async () => {
    const cls = await createClass(LOCAL_OWNER_ID, { name: 'II AM' });
    await importStudentsBatch(LOCAL_OWNER_ID, cls.id, [
      { rollNumber: '4', fullName: 'Sathya sri', registerNumber: '25AM004' },
      { rollNumber: '10', fullName: 'Raskshan', registerNumber: '25AM010' },
      { rollNumber: '12', fullName: 'Priya D', registerNumber: '25AM012' },
      { rollNumber: '14', fullName: 'Mohanapriya', registerNumber: '25AM014' },
      { rollNumber: 'L01', fullName: 'Abrnna', registerNumber: '25AML01' },
    ]);
    const roster = await listRoster(LOCAL_OWNER_ID, cls.id);

    // Bulk matcher deduplicates across roll + reg + name
    const bulk = matchBulkRollNumbers('12, 25AM012, L01, 25AML01, Abrnna, Sathya sri', roster);
    expect(bulk.matched.map((m) => m.rollNumber)).toEqual(['12', 'L01', '4']);
    expect(bulk.duplicates).toEqual(['25AM012', '25AML01', 'Abrnna']);
    expect(bulk.unmatched).toEqual([]);

    // Manual parser resolves register numbers, short rolls, names & flags overlap across formats
    const manual = validateManualAttendanceState({
      absentInput: '4, 25AM010, Mohanapriya, 25aml01',
      odInput: '12, 25AM012, L01',
      totalOnRoll: roster.length,
      odPolicy: 'COUNT_AS_PRESENT',
      roster,
    });
    expect(manual.absent.entries.map((e) => `${e.rollNumber} ${e.studentName}`)).toEqual([
      '4 Sathya sri',
      '10 Raskshan',
      '14 Mohanapriya',
      'L01 Abrnna',
    ]);
    expect(manual.od.entries.map((e) => e.rollNumber)).toEqual(['12', 'L01']);
    expect(manual.od.duplicates).toEqual(['25AM012']);
    expect(manual.overlappingRolls).toEqual(['L01']);
    expect(manual.hasBlockingErrors).toBe(true);
  });
});
