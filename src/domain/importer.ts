import { normalizeRollKey } from './rollNumbers';

export interface ParsedImportRow {
  rowIndex: number;
  rollNumber: string;
  fullName: string;
  registerNumber: string | null;
  error: string | null;
}

export interface ImportValidationResult {
  validRows: ParsedImportRow[];
  invalidRows: ParsedImportRow[];
  duplicateInFileRows: ParsedImportRow[];
  existingRosterConflicts: ParsedImportRow[];
}

export interface ColumnMapping {
  rollNumberCol: number;
  fullNameCol: number;
  registerNumberCol: number | null;
}

/**
 * RFC-4180 aware CSV/TSV parser that preserves leading zeros on roll numbers.
 */
export function parseDelimitedText(text: string): string[][] {
  const trimmed = text.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  // Detect delimiter from first non-empty line (tab, comma, or semicolon)
  const firstLine = trimmed.split(/\r?\n/)[0] ?? '';
  let delimiter = ',';
  if (firstLine.includes('\t')) delimiter = '\t';
  else if (!firstLine.includes(',') && firstLine.includes(';')) delimiter = ';';

  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let inQuotes = false;

  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    const next = trimmed[i + 1];

    if (inQuotes) {
      if (ch === '"' && next === '"') {
        currentField += '"';
        i += 1;
      } else if (ch === '"') {
        inQuotes = false;
      } else {
        currentField += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      currentRow.push(currentField.trim());
      currentField = '';
    } else if (ch === '\r' && next === '\n') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i += 1;
    } else if (ch === '\n' || ch === '\r') {
      currentRow.push(currentField.trim());
      if (currentRow.some((cell) => cell.length > 0)) rows.push(currentRow);
      currentRow = [];
      currentField = '';
    } else {
      currentField += ch;
    }
  }

  currentRow.push(currentField.trim());
  if (currentRow.some((cell) => cell.length > 0)) {
    rows.push(currentRow);
  }

  return rows;
}

/**
 * Parses quick pasted lines like:
 * "01, Ananya" or "01 - Ananya" or "01\tAnanya\t24AIML001"
 */
export function parseSmartTextLines(text: string): string[][] {
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  if (lines.length === 0) return [];

  const first = lines[0] ?? '';
  if (first.includes(',') || first.includes('\t') || first.includes(';')) {
    return parseDelimitedText(text);
  }

  // Fallback for "01 Ananya S" or "L01 - Abrnna"
  return lines.map((line) => {
    const dashMatch = /^([A-Za-z0-9-]+)\s*[-–|:]\s*(.+)$/.exec(line);
    if (dashMatch) {
      return [(dashMatch[1] ?? '').trim(), (dashMatch[2] ?? '').trim()];
    }
    const spaceMatch = /^([A-Za-z0-9-]+)\s+(.+)$/.exec(line);
    if (spaceMatch) {
      return [(spaceMatch[1] ?? '').trim(), (spaceMatch[2] ?? '').trim()];
    }
    return [line, ''];
  });
}

export function detectHeaderRow(rows: readonly string[][]): boolean {
  if (rows.length === 0) return false;
  const first = rows[0] ?? [];
  const joined = first.join(' ').toLowerCase();
  return (
    joined.includes('roll') ||
    joined.includes('rno') ||
    joined.includes('name') ||
    joined.includes('student') ||
    joined.includes('candidate') ||
    joined.includes('register') ||
    joined.includes('reg') ||
    joined.includes('usn')
  );
}

export function guessColumnMapping(headers: readonly string[]): ColumnMapping {
  let rollNumberCol = 0;
  let fullNameCol = headers.length > 1 ? 1 : 0;
  let registerNumberCol: number | null = null;

  headers.forEach((h, idx) => {
    const lower = h.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (lower.includes('roll') || lower === 'rno' || lower === 'no') {
      rollNumberCol = idx;
    } else if (lower.includes('name') || lower.includes('student') || lower.includes('candidate')) {
      fullNameCol = idx;
    } else if (lower.includes('reg') || lower.includes('usn') || lower.includes('enroll')) {
      registerNumberCol = idx;
    }
  });

  if (fullNameCol === rollNumberCol && headers.length > 1) {
    fullNameCol = rollNumberCol === 0 ? 1 : 0;
  }

  return { rollNumberCol, fullNameCol, registerNumberCol };
}

export function validateImportRows(
  rows: readonly string[][],
  mapping: ColumnMapping,
  hasHeader: boolean,
  existingRollNumbers: readonly string[],
): ImportValidationResult {
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const existingSet = new Set(existingRollNumbers.map(normalizeRollKey));
  const fileSeenSet = new Set<string>();

  const validRows: ParsedImportRow[] = [];
  const invalidRows: ParsedImportRow[] = [];
  const duplicateInFileRows: ParsedImportRow[] = [];
  const existingRosterConflicts: ParsedImportRow[] = [];

  dataRows.forEach((cols, idx) => {
    const rowIndex = hasHeader ? idx + 2 : idx + 1;
    // Skip completely blank rows in spreadsheets
    if (cols.every((c) => c.trim().length === 0)) {
      return;
    }

    const rollNumber = (cols[mapping.rollNumberCol] ?? '').trim();
    const fullName = (cols[mapping.fullNameCol] ?? '').trim();
    const regRaw =
      mapping.registerNumberCol !== null ? (cols[mapping.registerNumberCol] ?? '').trim() : '';
    const registerNumber = regRaw.length > 0 ? regRaw : null;

    if (!rollNumber || !fullName) {
      invalidRows.push({
        rowIndex,
        rollNumber,
        fullName,
        registerNumber,
        error: !rollNumber ? 'Missing roll number' : 'Missing student name',
      });
      return;
    }

    const key = normalizeRollKey(rollNumber);

    if (existingSet.has(key)) {
      existingRosterConflicts.push({
        rowIndex,
        rollNumber,
        fullName,
        registerNumber,
        error: `Roll number "${rollNumber}" already exists in active roster`,
      });
      return;
    }

    if (fileSeenSet.has(key)) {
      duplicateInFileRows.push({
        rowIndex,
        rollNumber,
        fullName,
        registerNumber,
        error: `Duplicate roll number "${rollNumber}" in import`,
      });
      return;
    }

    fileSeenSet.add(key);
    validRows.push({
      rowIndex,
      rollNumber,
      fullName,
      registerNumber,
      error: null,
    });
  });

  return {
    validRows,
    invalidRows,
    duplicateInFileRows,
    existingRosterConflicts,
  };
}
