export interface ExcelSheetData {
  name: string;
  rows: string[][];
}

export interface ParsedExcelWorkbook {
  sheetNames: string[];
  sheetsByName: Record<string, string[][]>;
}

/**
 * Parses an Excel (.xlsx / .xls) ArrayBuffer into trimmed string rows per worksheet.
 * Uses `raw: false` so formatted strings and leading-zero cell formats (e.g. "001" or "04")
 * are preserved without inventing leading zeros on plain numeric cells.
 */
export async function parseExcelBuffer(buffer: ArrayBuffer): Promise<ParsedExcelWorkbook> {
  const XLSX = await import('xlsx');
  const wb = XLSX.read(buffer, { type: 'array', raw: false });

  if (!wb.SheetNames || wb.SheetNames.length === 0) {
    throw new Error('No worksheets found in this Excel file.');
  }

  const sheetsByName: Record<string, string[][]> = {};
  for (const sheetName of wb.SheetNames) {
    const sheet = wb.Sheets[sheetName];
    if (!sheet) continue;
    const aoa = XLSX.utils.sheet_to_json<unknown[]>(sheet, {
      header: 1,
      raw: false,
      defval: '',
    });
    const stringRows = aoa
      .map((row) => row.map((cell) => String(cell ?? '').trim()))
      .filter((row) => row.some((cell) => cell.length > 0));
    sheetsByName[sheetName] = stringRows;
  }

  return {
    sheetNames: wb.SheetNames,
    sheetsByName,
  };
}
