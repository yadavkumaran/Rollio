import React, { useMemo, useState } from 'react';
import { Upload, FileText, AlertTriangle, CheckCircle2 } from 'lucide-react';
import { ModalDialog } from './ModalDialog';
import {
  detectHeaderRow,
  guessMappingForRows,
  parseDelimitedText,
  parseSmartTextLines,
  validateImportRows,
  type ColumnMapping,
} from '../domain/importer';
import { importStudentsBatch } from '../data/repository';
import { parseExcelBuffer, type ParsedExcelWorkbook } from '../domain/excelParser';
import { useRollio } from '../context/RollioContext';

interface StudentImportModalProps {
  open: boolean;
  onClose: () => void;
  classId: string;
  existingRollNumbers: readonly string[];
  onImported: () => Promise<void>;
}

export const StudentImportModal: React.FC<StudentImportModalProps> = ({
  open,
  onClose,
  classId,
  existingRollNumbers,
  onImported,
}) => {
  const { ownerId, showToast } = useRollio();
  const [tab, setTab] = useState<'paste' | 'file'>('paste');
  const [rawText, setRawText] = useState('');
  const [parsedRows, setParsedRows] = useState<string[][]>([]);
  const [hasHeader, setHasHeader] = useState(false);
  const [mapping, setMapping] = useState<ColumnMapping>({
    rollNumberCol: 0,
    fullNameCol: 1,
    registerNumberCol: null,
  });
  const [fileName, setFileName] = useState<string | null>(null);
  const [excelWorkbook, setExcelWorkbook] = useState<ParsedExcelWorkbook | null>(null);
  const [selectedSheet, setSelectedSheet] = useState<string>('');
  const [fileError, setFileError] = useState<string | null>(null);
  const [rollOverrides, setRollOverrides] = useState<Record<number, string>>({});
  const [customPattern, setCustomPattern] = useState('');
  const [importing, setImporting] = useState(false);

  const loadRows = (rows: string[][]) => {
    setParsedRows(rows);
    const headerDetected = detectHeaderRow(rows);
    setHasHeader(headerDetected);
    setRollOverrides({});
    if (rows.length > 0) {
      setMapping(guessMappingForRows(rows, headerDetected));
    }
  };

  const handlePasteChange = (value: string) => {
    setRawText(value);
    setExcelWorkbook(null);
    setSelectedSheet('');
    setFileError(null);
    const rows = parseSmartTextLines(value);
    loadRows(rows);
  };

  const handleSheetChange = (sheetName: string) => {
    setSelectedSheet(sheetName);
    if (!excelWorkbook) return;
    loadRows(excelWorkbook.sheetsByName[sheetName] ?? []);
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);
    setFileError(null);
    setExcelWorkbook(null);
    setSelectedSheet('');

    try {
      const lower = file.name.toLowerCase();
      if (lower.endsWith('.csv') || lower.endsWith('.txt') || lower.endsWith('.tsv')) {
        const text = await file.text();
        loadRows(parseDelimitedText(text));
      } else if (lower.endsWith('.xlsx') || lower.endsWith('.xls')) {
        const buffer = await file.arrayBuffer();
        const parsedWb = await parseExcelBuffer(buffer);
        setExcelWorkbook(parsedWb);
        const defaultSheet = parsedWb.sheetNames[0] ?? '';
        setSelectedSheet(defaultSheet);
        loadRows(parsedWb.sheetsByName[defaultSheet] ?? []);
      } else {
        setFileError('Unsupported file format. Please upload .csv, .xlsx, or .xls.');
      }
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Could not parse file.');
    }
  };

  const maxColumns = useMemo(() => {
    return parsedRows.reduce((max, r) => Math.max(max, r.length), 0);
  }, [parsedRows]);

  const validation = useMemo(() => {
    if (parsedRows.length === 0) return null;
    return validateImportRows(parsedRows, mapping, hasHeader, existingRollNumbers, {
      rollOverrides,
      customPattern: customPattern.trim() || undefined,
    });
  }, [parsedRows, mapping, hasHeader, existingRollNumbers, rollOverrides, customPattern]);

  const handleConfirmImport = async () => {
    if (!validation || validation.validRows.length === 0) return;
    setImporting(true);
    try {
      const res = await importStudentsBatch(
        ownerId,
        classId,
        validation.validRows.map((r) => ({
          rollNumber: r.rollNumber,
          fullName: r.fullName,
          registerNumber: r.registerNumber,
        })),
      );
      await onImported();
      showToast({
        message: `Imported ${res.importedCount} students into roster.`,
        tone: 'success',
      });
      setRawText('');
      setParsedRows([]);
      setRollOverrides({});
      setCustomPattern('');
      setFileName(null);
      setExcelWorkbook(null);
      setSelectedSheet('');
      onClose();
    } catch (err) {
      setFileError(err instanceof Error ? err.message : 'Import failed.');
    } finally {
      setImporting(false);
    }
  };

  const columnOptions = Array.from({ length: Math.max(maxColumns, 1) }, (_, idx) => {
    const sample = parsedRows[0]?.[idx] ?? '';
    return { idx, label: `Col ${idx + 1}${sample ? ` (${sample.slice(0, 18)})` : ''}` };
  });

  return (
    <ModalDialog
      open={open}
      onClose={onClose}
      title="Import Students"
      subtitle="Paste text or upload CSV / Excel. Existing students are never overwritten."
      maxWidthClass="max-w-2xl"
    >
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-1 p-1 rounded-xl bg-[var(--bg-subtle)]">
          <button
            type="button"
            onClick={() => setTab('paste')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === 'paste'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <FileText className="w-4 h-4" />
            <span>Paste List</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('file')}
            className={`min-h-[40px] rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition ${
              tab === 'file'
                ? 'bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-xs'
                : 'text-[var(--text-secondary)]'
            }`}
          >
            <Upload className="w-4 h-4" />
            <span>CSV / Excel Upload</span>
          </button>
        </div>

        {tab === 'paste' ? (
          <div>
            <label className="block text-xs font-medium text-[var(--text-secondary)] mb-1.5">
              Paste roll numbers and names (one per line)
            </label>
            <textarea
              rows={5}
              value={rawText}
              onChange={(e) => handlePasteChange(e.target.value)}
              placeholder={'01, Aarav Kumar, 24AIML001\n02, Aditi Sharma\nL01, Abrnna'}
              className="w-full px-3.5 py-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-sm font-mono focus:outline-none focus:border-[var(--border-focus)]"
            />
          </div>
        ) : (
          <label className="flex flex-col items-center justify-center p-6 rounded-2xl border-2 border-dashed border-[var(--border-strong)] bg-[var(--bg-app)] cursor-pointer hover:bg-[var(--bg-interactive-hover)] transition">
            <Upload className="w-6 h-6 text-[var(--text-secondary)] mb-2" />
            <span className="text-sm font-semibold text-[var(--text-primary)]">
              {fileName ?? 'Choose .csv, .xlsx, or .xls file'}
            </span>
            <span className="text-xs text-[var(--text-muted)] mt-1">
              Leading zeros on roll numbers (e.g. 01, L01) are preserved
            </span>
            <input
              type="file"
              accept=".csv,.txt,.tsv,.xlsx,.xls"
              onChange={(e) => void handleFileUpload(e)}
              className="sr-only"
            />
          </label>
        )}

        {fileError && (
          <div className="p-3 rounded-xl bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] text-xs font-medium">
            {fileError}
          </div>
        )}

        {excelWorkbook && excelWorkbook.sheetNames.length > 1 && (
          <div className="flex items-center justify-between gap-3 p-3 rounded-xl bg-[var(--bg-app)] border border-[var(--border-subtle)]">
            <label htmlFor="excel-sheet-select" className="text-xs font-semibold text-[var(--text-secondary)]">
              Worksheet ({excelWorkbook.sheetNames.length} found)
            </label>
            <select
              id="excel-sheet-select"
              value={selectedSheet}
              onChange={(e) => handleSheetChange(e.target.value)}
              className="min-h-[38px] px-3 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-semibold"
            >
              {excelWorkbook.sheetNames.map((name) => (
                <option key={name} value={name}>
                  {name}
                </option>
              ))}
            </select>
          </div>
        )}

        {/* Column Mapping & Validation Preview */}
        {parsedRows.length > 0 && validation && (
          <div className="space-y-3 pt-2 border-t border-[var(--border-subtle)]">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-semibold text-[var(--text-primary)]">
                Column Mapping
              </span>
              <label className="inline-flex items-center gap-2 text-xs text-[var(--text-secondary)] cursor-pointer">
                <input
                  type="checkbox"
                  checked={hasHeader}
                  onChange={(e) => setHasHeader(e.target.checked)}
                  className="rounded"
                />
                <span>First row is header</span>
              </label>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div>
                <label htmlFor="map-roll-col" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Roll Number Column
                </label>
                <select
                  id="map-roll-col"
                  value={mapping.rollNumberCol === null ? '' : String(mapping.rollNumberCol)}
                  onChange={(e) =>
                    setMapping((m) => ({
                      ...m,
                      rollNumberCol: e.target.value === '' ? null : Number(e.target.value),
                    }))
                  }
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs"
                >
                  <option value="">Auto-derive from Register No.</option>
                  {columnOptions.map((c) => (
                    <option key={c.idx} value={c.idx}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="map-name-col" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Student Name Column
                </label>
                <select
                  id="map-name-col"
                  value={mapping.fullNameCol}
                  onChange={(e) =>
                    setMapping((m) => ({ ...m, fullNameCol: Number(e.target.value) }))
                  }
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs"
                >
                  {columnOptions.map((c) => (
                    <option key={c.idx} value={c.idx}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label htmlFor="map-reg-col" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Register No. Column
                </label>
                <select
                  id="map-reg-col"
                  value={mapping.registerNumberCol === null ? '' : String(mapping.registerNumberCol)}
                  onChange={(e) =>
                    setMapping((m) => ({
                      ...m,
                      registerNumberCol: e.target.value === '' ? null : Number(e.target.value),
                    }))
                  }
                  className="w-full min-h-[40px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs"
                >
                  <option value="">None</option>
                  {columnOptions.map((c) => (
                    <option key={c.idx} value={c.idx}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {mapping.registerNumberCol !== null && (
              <div>
                <label htmlFor="import-custom-pattern" className="block text-[11px] font-medium text-[var(--text-secondary)] mb-1">
                  Custom Register Extraction Regex (Optional — default handles e.g. 25AM012 → 12, 25AML01 → L01)
                </label>
                <input
                  id="import-custom-pattern"
                  type="text"
                  value={customPattern}
                  onChange={(e) => setCustomPattern(e.target.value)}
                  placeholder="Optional capture group regex, e.g. ^\\d{2}[A-Z]+(L?\\d+)$"
                  className="w-full min-h-[36px] px-2.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] text-xs font-mono"
                />
              </div>
            )}

            {/* Validation summary pills */}
            <div className="flex flex-wrap gap-2 text-xs">
              <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--state-confirmed-bg)] text-[var(--state-confirmed-text)] font-medium">
                <CheckCircle2 className="w-3.5 h-3.5" />
                {validation.validRows.length} ready to import
              </span>
              {validation.existingRosterConflicts.length > 0 && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--state-od-bg)] text-[var(--state-od-text)] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {validation.existingRosterConflicts.length} already in roster (skipped)
                </span>
              )}
              {(validation.duplicateInFileRows.length > 0 || validation.invalidRows.length > 0) && (
                <span className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-[var(--state-absent-bg)] text-[var(--state-absent-text)] font-medium">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  {validation.duplicateInFileRows.length + validation.invalidRows.length} invalid /
                  duplicate
                </span>
              )}
            </div>

            {/* Issues / needs manual roll correction preview */}
            {(validation.invalidRows.length > 0 ||
              validation.duplicateInFileRows.length > 0 ||
              validation.existingRosterConflicts.length > 0) && (
              <div className="max-h-36 overflow-y-auto rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-app)] p-2.5 space-y-1.5 text-xs">
                {[
                  ...validation.invalidRows,
                  ...validation.duplicateInFileRows,
                  ...validation.existingRosterConflicts,
                ]
                  .slice(0, 15)
                  .map((row) => (
                    <div
                      key={`${row.rowIndex}-${row.registerNumber ?? row.rollNumber}`}
                      className="flex items-center gap-2 text-[var(--state-absent-text)]"
                    >
                      <span className="flex-1 truncate">
                        Row {row.rowIndex}: {row.error}
                        {row.registerNumber ? ` (${row.registerNumber})` : ''}
                      </span>
                      {row.fullName && (
                        <input
                          type="text"
                          aria-label={`Correct roll number for row ${row.rowIndex}`}
                          value={rollOverrides[row.rowIndex] ?? row.rollNumber}
                          onChange={(e) =>
                            setRollOverrides((prev) => ({ ...prev, [row.rowIndex]: e.target.value }))
                          }
                          placeholder="Roll"
                          className="w-20 min-h-[28px] px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] font-semibold tabular-nums"
                        />
                      )}
                    </div>
                  ))}
              </div>
            )}

            {/* Editable preview showing both extracted roll number & full register number */}
            {validation.validRows.length > 0 && (
              <div className="max-h-48 overflow-y-auto rounded-xl border border-[var(--border-subtle)] divide-y divide-[var(--border-subtle)] text-xs">
                <div className="px-3 py-1.5 bg-[var(--bg-subtle)] font-semibold text-[var(--text-secondary)] grid grid-cols-[72px_1fr_auto] gap-2">
                  <span>Roll No.</span>
                  <span>Student Name</span>
                  <span>Register No.</span>
                </div>
                {validation.validRows.slice(0, 65).map((r) => (
                  <div
                    key={`${r.rowIndex}-${r.registerNumber ?? r.rollNumber}`}
                    className="px-3 py-1.5 grid grid-cols-[72px_1fr_auto] items-center gap-2"
                  >
                    <input
                      type="text"
                      aria-label={`Roll number for ${r.fullName}`}
                      value={rollOverrides[r.rowIndex] ?? r.rollNumber}
                      onChange={(e) =>
                        setRollOverrides((prev) => ({ ...prev, [r.rowIndex]: e.target.value }))
                      }
                      className="w-16 min-h-[30px] px-2 rounded-lg border border-[var(--border-subtle)] bg-[var(--bg-app)] font-semibold tabular-nums text-[var(--text-primary)]"
                    />
                    <span className="truncate text-[var(--text-primary)]">{r.fullName}</span>
                    <span className="text-[var(--text-muted)] tabular-nums">
                      {r.registerNumber ?? '—'}
                    </span>
                  </div>
                ))}
                {validation.validRows.length > 65 && (
                  <div className="px-3 py-2 text-[var(--text-muted)]">
                    + {validation.validRows.length - 65} more students…
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        <div className="flex items-center justify-end gap-2.5 pt-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-4 rounded-xl border border-[var(--border-subtle)] text-sm font-medium text-[var(--text-secondary)]"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={importing || !validation || validation.validRows.length === 0}
            onClick={() => void handleConfirmImport()}
            className="min-h-[44px] px-5 rounded-xl bg-[var(--rollio-forest)] hover:bg-[var(--rollio-forest-hover)] text-white text-sm font-semibold transition disabled:opacity-50"
          >
            {importing
              ? 'Importing…'
              : `Import ${validation?.validRows.length ?? 0} Students`}
          </button>
        </div>
      </div>
    </ModalDialog>
  );
};
