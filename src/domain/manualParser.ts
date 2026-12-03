import { compareRollNumbers, normalizeRollKey } from './rollNumbers';
import type { AttendanceSummary, OdPolicy, RosterStudent } from './types';

export interface ParsedManualToken {
  rawText: string;
  rollNumber: string;
  manualName: string;
}

export interface ResolvedManualEntry {
  key: string;
  rollNumber: string;
  studentName: string;
  enrollmentId: string | null;
  fromRoster: boolean;
}

export interface ManualListParseResult {
  entries: ResolvedManualEntry[];
  duplicates: string[];
  unknownInRoster: string[];
  ambiguousInRoster: string[];
  invalidTokens: string[];
}

export interface ManualValidationState {
  absent: ManualListParseResult;
  od: ManualListParseResult;
  overlappingRolls: string[];
  summary: AttendanceSummary;
  strengthError: string | null;
  hasBlockingErrors: boolean;
  hasRosterUnresolved: boolean;
}

const VALID_ROLL_REGEX = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9._-]{0,15}$/;
const PURE_TOKEN_WITH_DIGIT_REGEX = /^(?=.*\d)[A-Za-z0-9][A-Za-z0-9._-]*$/;

function normalizeNameWhitespace(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim();
}

function splitHyphenSeparatedRollList(line: string): string[] | null {
  if (!line.includes('-')) return null;
  const parts = line
    .split(/\s+-\s+|\s*–\s*|\s*—\s*/)
    .map((p) => p.trim())
    .filter(Boolean);
  if (parts.length >= 2 && parts.every((p) => PURE_TOKEN_WITH_DIGIT_REGEX.test(p))) {
    return parts;
  }
  return null;
}

/**
 * Parses messy pasted attendance lines supporting:
 * - Comma / semicolon / space-separated roll lists: "4, 10, 14, L01" or "4 10 L01"
 * - Hyphen-separated roll lists: "4 - 10 - 14 - L01"
 * - Roll + name pairs (preserving capitalization & Tamil text): "4 Sathya sri", "4 - Sathya sri", "L01 Abrnna"
 */
export function parseManualAttendanceInput(raw: string): {
  tokens: ParsedManualToken[];
  invalidTokens: string[];
} {
  const cleaned = raw.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return { tokens: [], invalidTokens: [] };

  const tokens: ParsedManualToken[] = [];
  const invalidTokens: string[] = [];

  const lines = cleaned
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter(Boolean);

  for (const line of lines) {
    // Split on comma or semicolon first when present
    const segments =
      line.includes(',') || line.includes(';')
        ? line
            .split(/[,;]+/)
            .map((s) => s.trim())
            .filter(Boolean)
        : [line];

    for (const seg of segments) {
      // Check if segment is hyphen-separated list of roll numbers like "4 - 10 - L01"
      const hyphenRolls = splitHyphenSeparatedRollList(seg);
      if (hyphenRolls) {
        for (const r of hyphenRolls) {
          tokens.push({ rawText: seg, rollNumber: r, manualName: '' });
        }
        continue;
      }

      // Check explicit separator between roll and name: "04 - Sathya sri", "04: Sathya sri", "04\tSathya sri"
      const sepMatch = /^([^\s\t:–—-]+)\s*(?:[-–—:|]\s+|\t+)(.+)$/.exec(seg);
      if (sepMatch) {
        const roll = (sepMatch[1] ?? '').trim();
        const name = normalizeNameWhitespace(sepMatch[2] ?? '');
        if (VALID_ROLL_REGEX.test(roll)) {
          tokens.push({ rawText: seg, rollNumber: roll, manualName: name });
        } else {
          invalidTokens.push(seg);
        }
        continue;
      }

      // Split segment on whitespace to see whether it's multiple roll tokens ("4 10 L01") or "4 Sathya sri"
      const words = seg.split(/\s+/).filter(Boolean);
      if (words.length === 0) continue;

      if (words.length === 1) {
        const only = words[0]!;
        if (VALID_ROLL_REGEX.test(only)) {
          tokens.push({ rawText: seg, rollNumber: only, manualName: '' });
        } else {
          invalidTokens.push(only);
        }
        continue;
      }

      // If EVERY word is a roll number (contains digits), treat all words as separate roll numbers
      if (words.every((w) => PURE_TOKEN_WITH_DIGIT_REGEX.test(w))) {
        for (const w of words) {
          if (VALID_ROLL_REGEX.test(w)) {
            tokens.push({ rawText: seg, rollNumber: w, manualName: '' });
          } else {
            invalidTokens.push(w);
          }
        }
        continue;
      }

      // Otherwise treat first word as roll number and remaining words as student name
      const first = words[0]!;
      const rest = normalizeNameWhitespace(words.slice(1).join(' '));
      if (VALID_ROLL_REGEX.test(first)) {
        tokens.push({ rawText: seg, rollNumber: first, manualName: rest });
      } else {
        invalidTokens.push(seg);
      }
    }
  }

  return { tokens, invalidTokens };
}

function resolveTokenList(
  rawInput: string,
  roster: readonly RosterStudent[] | null,
): ManualListParseResult {
  const { tokens, invalidTokens } = parseManualAttendanceInput(rawInput);

  const exactRollMap = new Map<string, RosterStudent>();
  const registerMap = new Map<string, RosterStudent>();
  const numericMap = new Map<number, RosterStudent[]>();
  const exactNameMap = new Map<string, RosterStudent[]>();

  if (roster && roster.length > 0) {
    for (const s of roster) {
      exactRollMap.set(normalizeRollKey(s.rollNumber), s);
      if (s.registerNumber && s.registerNumber.trim()) {
        registerMap.set(normalizeRollKey(s.registerNumber), s);
      }
      if (/^\d+$/.test(s.rollNumber.trim())) {
        const num = Number.parseInt(s.rollNumber.trim(), 10);
        const list = numericMap.get(num) ?? [];
        list.push(s);
        numericMap.set(num, list);
      }
      const cleanName = normalizeNameWhitespace(s.fullName).toLowerCase();
      if (cleanName) {
        const list = exactNameMap.get(cleanName) ?? [];
        list.push(s);
        exactNameMap.set(cleanName, list);
      }
    }
  }

  const entries: ResolvedManualEntry[] = [];
  const seenKeys = new Set<string>();
  const seenEnrollmentIds = new Set<string>();
  const seenNumericMatches = new Set<string>();
  const duplicates: string[] = [];
  const unknownInRoster: string[] = [];
  const ambiguousInRoster: string[] = [];
  const localInvalid: string[] = [];

  const pushRosterMatch = (rawIdentifier: string, student: RosterStudent) => {
    const canonicalKey = normalizeRollKey(student.rollNumber);
    if (seenEnrollmentIds.has(student.enrollmentId) || seenKeys.has(canonicalKey)) {
      duplicates.push(rawIdentifier);
      return;
    }
    seenEnrollmentIds.add(student.enrollmentId);
    seenKeys.add(canonicalKey);
    entries.push({
      key: canonicalKey,
      rollNumber: student.rollNumber,
      studentName: student.fullName,
      enrollmentId: student.enrollmentId,
      fromRoster: true,
    });
  };

  for (const token of tokens) {
    if (roster && roster.length > 0) {
      const exactKey = normalizeRollKey(token.rollNumber);
      const exactRoll = exactRollMap.get(exactKey);
      if (exactRoll) {
        pushRosterMatch(token.rollNumber, exactRoll);
        continue;
      }

      const exactRegister = registerMap.get(exactKey);
      if (exactRegister) {
        pushRosterMatch(token.rollNumber, exactRegister);
        continue;
      }

      if (/^\d+$/.test(token.rollNumber)) {
        const n = Number.parseInt(token.rollNumber, 10);
        const candidates = numericMap.get(n) ?? [];
        if (candidates.length === 1 && candidates[0]) {
          pushRosterMatch(token.rollNumber, candidates[0]);
          continue;
        }
        if (candidates.length > 1) {
          ambiguousInRoster.push(token.rollNumber);
          continue;
        }
      }

      unknownInRoster.push(token.rollNumber);
      continue;
    }

    // Standalone manual entry (no roster)
    const canonicalKey = /^\d+$/.test(token.rollNumber)
      ? `NUM:${Number.parseInt(token.rollNumber, 10)}`
      : normalizeRollKey(token.rollNumber);

    // Check exact roll or numeric equivalence ("4" vs "04") in standalone mode
    const rawKey = normalizeRollKey(token.rollNumber);
    if (seenKeys.has(rawKey) || (/^\d+$/.test(token.rollNumber) && seenNumericMatches.has(canonicalKey))) {
      duplicates.push(token.rollNumber);
      continue;
    }
    seenKeys.add(rawKey);
    if (/^\d+$/.test(token.rollNumber)) {
      seenNumericMatches.add(canonicalKey);
    }

    entries.push({
      key: rawKey,
      rollNumber: token.rollNumber,
      studentName: token.manualName,
      enrollmentId: null,
      fromRoster: false,
    });
  }

  for (const invalidToken of invalidTokens) {
    if (roster && roster.length > 0) {
      const cleanName = normalizeNameWhitespace(invalidToken).toLowerCase();
      if (cleanName) {
        const exactNames = exactNameMap.get(cleanName) ?? [];
        if (exactNames.length === 1 && exactNames[0]) {
          pushRosterMatch(invalidToken, exactNames[0]);
          continue;
        }
        if (exactNames.length > 1) {
          ambiguousInRoster.push(invalidToken);
          continue;
        }
        if (cleanName.length >= 3 && !/\d/.test(cleanName)) {
          const partialMatches = roster.filter((s) =>
            normalizeNameWhitespace(s.fullName).toLowerCase().includes(cleanName),
          );
          if (partialMatches.length === 1 && partialMatches[0]) {
            pushRosterMatch(invalidToken, partialMatches[0]);
            continue;
          }
          if (partialMatches.length > 1) {
            ambiguousInRoster.push(invalidToken);
            continue;
          }
        }
      }
    }
    localInvalid.push(invalidToken);
  }

  entries.sort((a, b) => compareRollNumbers(a.rollNumber, b.rollNumber));

  return {
    entries,
    duplicates,
    unknownInRoster,
    ambiguousInRoster,
    invalidTokens: localInvalid,
  };
}

export function validateManualAttendanceState(params: {
  absentInput: string;
  odInput: string;
  totalOnRoll: number;
  odPolicy: OdPolicy;
  roster?: readonly RosterStudent[] | null;
  countOnlyMode?: boolean;
  countOnlyAbsent?: number;
  countOnlyOd?: number;
}): ManualValidationState {
  const roster = params.roster && params.roster.length > 0 ? params.roster : null;
  const countOnly = Boolean(params.countOnlyMode && !roster);

  const absent = countOnly
    ? {
        entries: [],
        duplicates: [],
        unknownInRoster: [],
        ambiguousInRoster: [],
        invalidTokens: [],
      }
    : resolveTokenList(params.absentInput, roster);

  const od = countOnly
    ? {
        entries: [],
        duplicates: [],
        unknownInRoster: [],
        ambiguousInRoster: [],
        invalidTokens: [],
      }
    : resolveTokenList(params.odInput, roster);

  const absentKeys = new Set(absent.entries.map((e) => e.enrollmentId ?? e.key));
  const overlappingRolls: string[] = [];
  if (!countOnly) {
    for (const o of od.entries) {
      const k = o.enrollmentId ?? o.key;
      if (absentKeys.has(k)) {
        overlappingRolls.push(o.rollNumber);
      } else if (
        !roster &&
        /^\d+$/.test(o.rollNumber) &&
        absent.entries.some(
          (a) =>
            /^\d+$/.test(a.rollNumber) &&
            Number.parseInt(a.rollNumber, 10) === Number.parseInt(o.rollNumber, 10),
        )
      ) {
        overlappingRolls.push(o.rollNumber);
      }
    }
  }

  const onRoll = roster
    ? roster.length
    : Number.isFinite(params.totalOnRoll)
      ? Math.floor(params.totalOnRoll)
      : 0;
  const absentCount = countOnly ? Math.max(0, Math.floor(params.countOnlyAbsent ?? 0)) : absent.entries.length;
  const odCount = countOnly ? Math.max(0, Math.floor(params.countOnlyOd ?? 0)) : od.entries.length;
  const present = onRoll - absentCount - odCount;
  const creditedPresent =
    params.odPolicy === 'COUNT_AS_PRESENT' ? present + odCount : present;
  const attendancePercentage =
    onRoll > 0 && present >= 0 ? Math.round((creditedPresent / onRoll) * 1000) / 10 : 0;

  let strengthError: string | null = null;
  if (!Number.isFinite(onRoll) || onRoll <= 0) {
    strengthError = 'Total students on roll must be at least 1.';
  } else if (absentCount + odCount > onRoll) {
    strengthError = `Absentees (${absentCount}) + OD (${odCount}) exceeds Total on Roll (${onRoll}).`;
  }

  const hasRosterUnresolved =
    absent.unknownInRoster.length > 0 ||
    od.unknownInRoster.length > 0 ||
    absent.ambiguousInRoster.length > 0 ||
    od.ambiguousInRoster.length > 0;

  const hasBlockingErrors =
    Boolean(strengthError) ||
    overlappingRolls.length > 0 ||
    absent.duplicates.length > 0 ||
    od.duplicates.length > 0 ||
    absent.invalidTokens.length > 0 ||
    od.invalidTokens.length > 0 ||
    hasRosterUnresolved;

  return {
    absent,
    od,
    overlappingRolls,
    summary: {
      onRoll: Math.max(0, onRoll),
      present,
      absent: absentCount,
      od: odCount,
      creditedPresent,
      attendancePercentage,
    },
    strengthError,
    hasBlockingErrors,
    hasRosterUnresolved,
  };
}

/**
 * Removes all occurrences of a roll number (exact or unambiguous numeric equivalent) from raw input text.
 */
export function removeRollFromManualInput(raw: string, rollToRemove: string): string {
  const { tokens } = parseManualAttendanceInput(raw);
  const removeKey = normalizeRollKey(rollToRemove);
  const removeNum = /^\d+$/.test(rollToRemove.trim())
    ? Number.parseInt(rollToRemove.trim(), 10)
    : null;

  const kept = tokens.filter((t) => {
    if (normalizeRollKey(t.rollNumber) === removeKey) return false;
    if (removeNum !== null && /^\d+$/.test(t.rollNumber.trim())) {
      return Number.parseInt(t.rollNumber.trim(), 10) !== removeNum;
    }
    return true;
  });

  if (kept.length === 0) return '';
  const hasNames = kept.some((k) => k.manualName.length > 0);
  if (hasNames) {
    return kept
      .map((k) => (k.manualName ? `${k.rollNumber} ${k.manualName}` : k.rollNumber))
      .join('\n');
  }
  return kept.map((k) => k.rollNumber).join(', ');
}
