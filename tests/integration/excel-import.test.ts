import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { parseExcelBuffer } from '../../src/domain/excelParser';
import {
  detectHeaderRow,
  guessColumnMapping,
  validateImportRows,
} from '../../src/domain/importer';

function buildWorkbookBuffer(
  sheets: { name: string; aoa: unknown[][] }[],
  bookType: 'xlsx' | 'xls',
  cellCustomizations?: (wb: XLSX.WorkBook) => void,
): ArrayBuffer {
  const wb = XLSX.utils.book_new();
  for (const s of sheets) {
    const ws = XLSX.utils.aoa_to_sheet(s.aoa);
    XLSX.utils.book_append_sheet(wb, ws, s.name);
  }
  if (cellCustomizations) cellCustomizations(wb);
  const out = XLSX.write(wb, { type: 'buffer', bookType }) as Uint8Array;
  const copy = new Uint8Array(out.byteLength);
  copy.set(out);
  return copy.buffer;
}

describe('Binary Excel (.xlsx and .xls) import parsing and validation', () => {
  it('parses a 65-student multi-sheet .xlsx workbook with leading zeros, formatted numbers, lateral entry, Unicode/Tamil, long names, blanks, duplicates, and invalid rows', async () => {
    const rosterRows: unknown[][] = [
      ['R.No', 'Student Name', 'USN', 'Email (Extra)', 'Phone (Extra)'],
      ['01', 'Sample Student 01', '24SYN001', 's01@example.edu', '9000000001'],
      ['02', 'Sample Student 02', '24SYN002', 's02@example.edu', '9000000002'],
      [7, 'Formatted Zero Student', '24SYN007', '', ''], // formatted as '007' via numFmt
      [15, 'Plain Numeric Student', '24SYN015', '', ''], // plain number -> stays '15', no invented leading zero
      ['', '', '', '', ''], // completely blank row -> ignored cleanly
      ['23', 'கார்த்திகேயன் சத்யா', '24SYN023', '', ''], // Unicode Tamil name
      ['24', 'Very Long Synthetic Student Full Name With Multiple Initials And Department Tag', '24SYN024', '', ''],
      ['24', 'Duplicate Roll Row', '24SYN025', '', ''], // duplicate roll 24
      ['', 'Missing Roll Row', '24SYN026', '', ''], // invalid row
      ['25', '', '24SYN027', '', ''], // invalid row (missing name)
    ];

    for (let i = 26; i <= 83; i += 1) {
      rosterRows.push([String(i), `Synthetic Student ${i}`, `24SYN${String(i).padStart(3, '0')}`, '', '']);
    }
    rosterRows.push(['L01', 'Lateral Entry One', '24SYNL01', '', '']);
    rosterRows.push(['L02', 'அபர்ணா (Lateral)', '24SYNL02', '', '']);

    const buffer = buildWorkbookBuffer(
      [
        { name: 'Notes', aoa: [['Department Roster Notes'], ['Academic Year 2026-2027']] },
        { name: 'II_AIML_Roster', aoa: rosterRows },
      ],
      'xlsx',
      (wb) => {
        const ws = wb.Sheets['II_AIML_Roster'];
        if (ws && ws['A4']) {
          // Row 4 (0-indexed row 3) is [7, 'Formatted Zero Student', ...]
          ws['A4'].z = '000';
          ws['A4'].w = '007';
        }
      },
    );

    const parsed = await parseExcelBuffer(buffer);
    expect(parsed.sheetNames).toEqual(['Notes', 'II_AIML_Roster']);

    const sheetRows = parsed.sheetsByName['II_AIML_Roster'] ?? [];
    expect(detectHeaderRow(sheetRows)).toBe(true);
    const mapping = guessColumnMapping(sheetRows[0] ?? []);
    expect(mapping).toEqual({ rollNumberCol: 0, fullNameCol: 1, registerNumberCol: 2 });

    const validation = validateImportRows(sheetRows, mapping, true, ['02']);
    expect(validation.existingRosterConflicts.map((r) => r.rollNumber)).toEqual(['02']);
    expect(validation.duplicateInFileRows.map((r) => r.rollNumber)).toEqual(['24']);
    expect(validation.invalidRows).toHaveLength(2);

    const validRolls = validation.validRows.map((r) => r.rollNumber);
    expect(validRolls).toContain('01'); // text leading zero preserved
    expect(validRolls).toContain('007'); // Excel numFmt leading zero preserved
    expect(validRolls).toContain('15'); // plain numeric NOT padded with invented zero
    expect(validRolls).toContain('L01');
    expect(validRolls).toContain('L02');
    expect(validation.validRows.find((r) => r.rollNumber === '23')?.fullName).toBe(
      'கார்த்திகேயன் சத்யா',
    );
    expect(validation.validRows.find((r) => r.rollNumber === 'L02')?.fullName).toBe(
      'அபர்ணா (Lateral)',
    );
    expect(validation.validRows).toHaveLength(65);
  });

  it('parses legacy binary .xls workbooks cleanly', async () => {
    const buffer = buildWorkbookBuffer(
      [
        {
          name: 'Sheet1',
          aoa: [
            ['Roll No', 'Name', 'Register No'],
            ['01', 'Synthetic One', 'REG01'],
            ['L01', 'Lateral Tamil தமிழ்', 'REGL01'],
          ],
        },
      ],
      'xls',
    );

    const parsed = await parseExcelBuffer(buffer);
    expect(parsed.sheetNames).toEqual(['Sheet1']);
    const rows = parsed.sheetsByName['Sheet1'] ?? [];
    const validation = validateImportRows(rows, { rollNumberCol: 0, fullNameCol: 1, registerNumberCol: 2 }, true, []);
    expect(validation.validRows).toHaveLength(2);
    expect(validation.validRows[0]?.rollNumber).toBe('01');
    expect(validation.validRows[1]?.fullName).toBe('Lateral Tamil தமிழ்');
  });
});
