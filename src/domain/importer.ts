import {
  extractRollNumbersForBatch,
  looksLikeFullRegisterNumber,
  normalizeRollKey,
  type RollExtractionOptions,
} from './rollNumbers';

export interface ParsedImportRow {
  rowIndex: number;
  rollNumber: string;
  fullName: string;
  registerNumber: string | null;
  derivedFromRegister?: boolean;
  error: string | null;
}

export interface ImportValidationResult {
  validRows: ParsedImportRow[];
  invalidRows: ParsedImportRow[];
  duplicateInFileRows: ParsedImportRow[];
  existingRosterConflicts: ParsedImportRow[];
}

export interface ColumnMapping {
  rollNumberCol: number | null;
  fullNameCol: number;
  registerNumberCol: number | null;
}

export interface ValidateImportOptions extends RollExtractionOptions {
  rollOverrides?: Record<number, string>;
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

function isSerialNumberHeader(lowerNormalized: string): boolean {
  return (
    lowerNormalized === 'sno' ||
    lowerNormalized === 'slno' ||
    lowerNormalized === 'srno' ||
    lowerNormalized === 'serial' ||
    lowerNormalized === 'serialno' ||
    lowerNormalized === 'snum'
  );
}

export function guessColumnMapping(headers: readonly string[]): ColumnMapping {
  let explicitRollCol: number | null = null;
  let fullNameCol: number | null = null;
  let registerNumberCol: number | null = null;

  headers.forEach((h, idx) => {
    const lower = h.toLowerCase().replace(/[^a-z0-9]/g, '');
    if (!lower || isSerialNumberHeader(lower)) {
      return;
    }
    if (lower.includes('reg') || lower.includes('usn') || lower.includes('enroll')) {
      if (registerNumberCol === null) registerNumberCol = idx;
    } else if (lower.includes('roll') || lower === 'rno') {
      if (explicitRollCol === null) explicitRollCol = idx;
    } else if (lower.includes('name') || lower.includes('student') || lower.includes('candidate')) {
      if (fullNameCol === null) fullNameCol = idx;
    }
  });

  const rollNumberCol: number | null =
    explicitRollCol !== null ? explicitRollCol : registerNumberCol !== null ? null : 0;

  if (fullNameCol === null) {
    const taken = new Set<number>();
    if (rollNumberCol !== null) taken.add(rollNumberCol);
    if (registerNumberCol !== null) taken.add(registerNumberCol);
    const firstAvailable = headers.findIndex((h, idx) => {
      const lower = h.toLowerCase().replace(/[^a-z0-9]/g, '');
      return !taken.has(idx) && !isSerialNumberHeader(lower);
    });
    fullNameCol = firstAvailable >= 0 ? firstAvailable : headers.length > 1 ? 1 : 0;
  }

  return { rollNumberCol, fullNameCol, registerNumberCol };
}

export function guessMappingForRows(rows: readonly string[][], hasHeader: boolean): ColumnMapping {
  if (hasHeader && rows[0]) {
    return guessColumnMapping(rows[0]);
  }
  const sampleRows = rows.slice(0, 12).filter((r) => r.some((c) => c.trim().length > 0));
  const maxCols = sampleRows.reduce((m, r) => Math.max(m, r.length), 0);
  if (sampleRows.length > 0 && maxCols >= 2) {
    const col0Vals = sampleRows.map((r) => (r[0] ?? '').trim()).filter(Boolean);
    const regLikeCount = col0Vals.filter((v) => looksLikeFullRegisterNumber(v)).length;
    if (col0Vals.length > 0 && regLikeCount / col0Vals.length >= 0.6) {
      return { rollNumberCol: null, fullNameCol: 1, registerNumberCol: 0 };
    }
  }
  return {
    rollNumberCol: 0,
    fullNameCol: maxCols > 1 ? 1 : 0,
    registerNumberCol: maxCols >= 3 ? 2 : null,
  };
}

export function validateImportRows(
  rows: readonly string[][],
  mapping: ColumnMapping,
  hasHeader: boolean,
  existingRollNumbers: readonly string[],
  options?: ValidateImportOptions,
): ImportValidationResult {
  const dataRows = hasHeader ? rows.slice(1) : rows;
  const existingSet = new Set(existingRollNumbers.map(normalizeRollKey));
  const fileSeenSet = new Set<string>();

  const validRows: ParsedImportRow[] = [];
  const invalidRows: ParsedImportRow[] = [];
  const duplicateInFileRows: ParsedImportRow[] = [];
  const existingRosterConflicts: ParsedImportRow[] = [];

  // Collect register numbers across non-empty rows for batch-aware pattern extraction
  const nonEmptyEntries = dataRows
    .map((cols, idx) => ({
      cols,
      rowIndex: hasHeader ? idx + 2 : idx + 1,
    }))
    .filter(({ cols }) => cols.some((c) => c.trim().length > 0));

  const candidateRegNumbers = nonEmptyEntries.map(({ cols }) => {
    const explicitReg =
      mapping.registerNumberCol !== null ? (cols[mapping.registerNumberCol] ?? '').trim() : '';
    if (explicitReg) return explicitReg;
    if (mapping.rollNumberCol !== null) {
      const rollCell = (cols[mapping.rollNumberCol] ?? '').trim();
      if (looksLikeFullRegisterNumber(rollCell, options) || /^\d{8,16}$/.test(rollCell)) {
        return rollCell;
      }
    }
    return '';
  });

  const batchExtracted = extractRollNumbersForBatch(candidateRegNumbers, options);

  nonEmptyEntries.forEach(({ cols, rowIndex }, entryIdx) => {
    const fullName = (cols[mapping.fullNameCol] ?? '').trim();
    const explicitReg =
      mapping.registerNumberCol !== null ? (cols[mapping.registerNumberCol] ?? '').trim() : '';
    const rawRollCell =
      mapping.rollNumberCol !== null ? (cols[mapping.rollNumberCol] ?? '').trim() : '';

    const extracted = batchExtracted[entryIdx];
    const overrideRoll = options?.rollOverrides?.[rowIndex]?.trim() ?? '';

    let registerNumber: string | null = explicitReg.length > 0 ? explicitReg : null;
    let rollNumber = '';
    let derivedFromRegister = false;
    let extractionAmbiguous = false;
    let extractionError: string | null = null;

    if (overrideRoll) {
      rollNumber = overrideRoll;
      if (
        !registerNumber &&
        rawRollCell &&
        (looksLikeFullRegisterNumber(rawRollCell, options) || Boolean(extracted?.recognized))
      ) {
        registerNumber = rawRollCell;
      }
      derivedFromRegister = Boolean(registerNumber);
    } else if (mapping.rollNumberCol === null) {
      derivedFromRegister = true;
      if (!registerNumber) {
        extractionError = 'Missing register number';
      } else if (extracted && extracted.recognized && extracted.rollNumber) {
        rollNumber = extracted.rollNumber;
      } else {
        extractionAmbiguous = true;
        extractionError =
          extracted?.reason ?? `Could not extract roll number from "${registerNumber}". Enter manually.`;
      }
    } else if (
      rawRollCell &&
      (mapping.rollNumberCol === mapping.registerNumberCol ||
        (!registerNumber &&
          (looksLikeFullRegisterNumber(rawRollCell, options) || Boolean(extracted?.recognized))))
    ) {
      registerNumber = registerNumber ?? rawRollCell;
      derivedFromRegister = true;
      if (extracted && extracted.recognized && extracted.rollNumber) {
        rollNumber = extracted.rollNumber;
      } else {
        extractionAmbiguous = true;
        extractionError =
          extracted?.reason ?? `Could not extract roll number from "${rawRollCell}". Enter manually.`;
      }
    } else {
      rollNumber = rawRollCell;
    }

    if (!rollNumber || !fullName || extractionAmbiguous) {
      invalidRows.push({
        rowIndex,
        rollNumber,
        fullName,
        registerNumber,
        derivedFromRegister,
        error:
          extractionError ??
          (!rollNumber ? 'Missing roll number' : 'Missing student name'),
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
        derivedFromRegister,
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
        derivedFromRegister,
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
      derivedFromRegister,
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
