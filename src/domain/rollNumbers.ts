/**
 * Natural roll number utilities.
 * Preserves leading zeros and sorts numeric roll numbers naturally before lateral-entry/alpha-prefixed ones.
 */

interface RollTokens {
  isPureNumeric: boolean;
  prefix: string;
  num: number | null;
  suffix: string;
  raw: string;
}

export function normalizeRollKey(rollNumber: string): string {
  return rollNumber.trim().toUpperCase();
}

function parseRollNumber(rollNumber: string): RollTokens {
  const raw = rollNumber.trim();
  const pureNumericMatch = /^(\d+)$/.exec(raw);
  if (pureNumericMatch && pureNumericMatch[1] !== undefined) {
    return {
      isPureNumeric: true,
      prefix: '',
      num: Number.parseInt(pureNumericMatch[1], 10),
      suffix: '',
      raw,
    };
  }

  const alphaNumMatch = /^([A-Za-z-]+?)(\d+)(.*)$/.exec(raw);
  if (alphaNumMatch) {
    return {
      isPureNumeric: false,
      prefix: (alphaNumMatch[1] ?? '').toUpperCase(),
      num: Number.parseInt(alphaNumMatch[2] ?? '0', 10),
      suffix: (alphaNumMatch[3] ?? '').toUpperCase(),
      raw,
    };
  }

  return {
    isPureNumeric: false,
    prefix: raw.toUpperCase(),
    num: null,
    suffix: '',
    raw,
  };
}

export function compareRollNumbers(a: string, b: string): number {
  const ta = parseRollNumber(a);
  const tb = parseRollNumber(b);

  // Pure numeric roll numbers (01..65) come before alpha-prefixed (L01, L02)
  if (ta.isPureNumeric && !tb.isPureNumeric) return -1;
  if (!ta.isPureNumeric && tb.isPureNumeric) return 1;

  if (ta.isPureNumeric && tb.isPureNumeric) {
    const diff = (ta.num ?? 0) - (tb.num ?? 0);
    if (diff !== 0) return diff;
    return ta.raw.localeCompare(tb.raw);
  }

  const prefixDiff = ta.prefix.localeCompare(tb.prefix);
  if (prefixDiff !== 0) return prefixDiff;

  if (ta.num !== null && tb.num !== null) {
    const numDiff = ta.num - tb.num;
    if (numDiff !== 0) return numDiff;
  } else if (ta.num !== null) {
    return -1;
  } else if (tb.num !== null) {
    return 1;
  }

  const suffixDiff = ta.suffix.localeCompare(tb.suffix);
  if (suffixDiff !== 0) return suffixDiff;

  return ta.raw.localeCompare(tb.raw);
}

export function sortByRollNumber<T extends { rollNumber: string }>(items: readonly T[]): T[] {
  return [...items].sort((a, b) => compareRollNumbers(a.rollNumber, b.rollNumber));
}

export interface RollExtractionOptions {
  customPattern?: RegExp | string;
}

export interface RollExtractionResult {
  registerNumber: string;
  rollNumber: string;
  isLateral: boolean;
  recognized: boolean;
  ambiguous: boolean;
  reason?: string;
}

const KNOWN_L_ENDING_DEPTS = new Set(['AIML', 'CIVIL', 'CSM', 'CSD']);

function formatNumericRollSuffix(digits: string): string | null {
  const n = Number.parseInt(digits, 10);
  if (!Number.isInteger(n) || n <= 0) return null;
  return String(n);
}

function formatLateralRollSuffix(digits: string): string | null {
  const n = Number.parseInt(digits, 10);
  if (!Number.isInteger(n) || n <= 0) return null;
  return `L${digits}`;
}

function compileCustomPattern(customPattern: RegExp | string): RegExp | null {
  try {
    if (customPattern instanceof RegExp) {
      const flags = customPattern.flags.replace(/g/g, '');
      return new RegExp(customPattern.source, flags.includes('i') ? flags : `${flags}i`);
    }
    const raw = customPattern.trim();
    if (!raw) return null;
    return new RegExp(raw, 'i');
  } catch {
    return null;
  }
}

/**
 * Extracts a short attendance roll number from a full college register number
 * without mutating the original register number.
 *
 * Examples:
 * - "25AM001" -> "1"
 * - "25AM012" -> "12"
 * - "25AML01" -> "L01"
 * - "25aml04" -> "L04"
 */
export function extractRollNumberFromRegister(
  rawRegister: string,
  options?: RollExtractionOptions,
): RollExtractionResult {
  const registerNumber = rawRegister.trim();
  if (!registerNumber) {
    return {
      registerNumber: '',
      rollNumber: '',
      isLateral: false,
      recognized: false,
      ambiguous: false,
      reason: 'Register number is empty.',
    };
  }

  if (options?.customPattern) {
    const customRegex = compileCustomPattern(options.customPattern);
    if (!customRegex) {
      return {
        registerNumber,
        rollNumber: '',
        isLateral: false,
        recognized: false,
        ambiguous: true,
        reason: 'Invalid custom register number pattern.',
      };
    }
    const match = customRegex.exec(registerNumber);
    const captured = (match?.[1] ?? '').trim();
    if (!captured) {
      return {
        registerNumber,
        rollNumber: '',
        isLateral: false,
        recognized: false,
        ambiguous: true,
        reason: 'Register number did not match the configured pattern.',
      };
    }
    const lateralMatch = /^([Ll])(\d+)$/.exec(captured);
    if (lateralMatch && lateralMatch[2]) {
      const formatted = formatLateralRollSuffix(lateralMatch[2]);
      if (!formatted) {
        return {
          registerNumber,
          rollNumber: '',
          isLateral: false,
          recognized: false,
          ambiguous: true,
          reason: 'Extracted lateral roll number cannot be zero.',
        };
      }
      return {
        registerNumber,
        rollNumber: formatted,
        isLateral: true,
        recognized: true,
        ambiguous: false,
      };
    }
    if (/^\d+$/.test(captured)) {
      const formatted = formatNumericRollSuffix(captured);
      if (!formatted) {
        return {
          registerNumber,
          rollNumber: '',
          isLateral: false,
          recognized: false,
          ambiguous: true,
          reason: 'Extracted roll number cannot be zero.',
        };
      }
      return {
        registerNumber,
        rollNumber: formatted,
        isLateral: false,
        recognized: true,
        ambiguous: false,
      };
    }
    return {
      registerNumber,
      rollNumber: captured.toUpperCase(),
      isLateral: /^l/i.test(captured),
      recognized: true,
      ambiguous: false,
    };
  }

  // Normalize multi-separator institutional forms like "25-AM-012", "25.AM.L01", "7117 25 AM 012"
  const sepLateralMatch =
    /^(?:[A-Za-z]{0,3}\d{2,8}|[A-Za-z]{1,8}\d{2,4})(?:[-/._\s]+[A-Za-z]{1,8})*[-/._\s]+([Ll])(\d{1,3})$/.exec(
      registerNumber,
    );
  if (sepLateralMatch && sepLateralMatch[2]) {
    const formatted = formatLateralRollSuffix(sepLateralMatch[2]);
    if (!formatted) {
      return {
        registerNumber,
        rollNumber: '',
        isLateral: false,
        recognized: false,
        ambiguous: true,
        reason: 'Lateral roll number cannot be zero.',
      };
    }
    return {
      registerNumber,
      rollNumber: formatted,
      isLateral: true,
      recognized: true,
      ambiguous: false,
    };
  }

  const sepRegularMatch =
    /^(?:[A-Za-z]{0,3}\d{2,8}|[A-Za-z]{1,8}\d{2,4})(?:[-/._\s]+[A-Za-z]{1,8})+[-/._\s]+(\d{1,4})$/.exec(
      registerNumber,
    );
  if (sepRegularMatch && sepRegularMatch[1]) {
    const formatted = formatNumericRollSuffix(sepRegularMatch[1]);
    if (!formatted) {
      return {
        registerNumber,
        rollNumber: '',
        isLateral: false,
        recognized: false,
        ambiguous: true,
        reason: 'Roll number suffix cannot be zero.',
      };
    }
    return {
      registerNumber,
      rollNumber: formatted,
      isLateral: false,
      recognized: true,
      ambiguous: false,
    };
  }

  // Dept-first + batch + lateral/roll (e.g. "AM25L01", "AM25001", "CS24L02", "AIML25012")
  const deptFirstLateralMatch = /^([A-Za-z]{1,8})(\d{2,4})([Ll])(\d{1,3})$/.exec(registerNumber);
  if (deptFirstLateralMatch && deptFirstLateralMatch[4]) {
    const formatted = formatLateralRollSuffix(deptFirstLateralMatch[4]);
    if (!formatted) {
      return {
        registerNumber,
        rollNumber: '',
        isLateral: false,
        recognized: false,
        ambiguous: true,
        reason: 'Lateral roll number cannot be zero.',
      };
    }
    return {
      registerNumber,
      rollNumber: formatted,
      isLateral: true,
      recognized: true,
      ambiguous: false,
    };
  }

  const deptFirstRegularMatch = /^([A-Za-z]{2,8})(\d{2})(\d{3,4})$/.exec(registerNumber);
  if (deptFirstRegularMatch && deptFirstRegularMatch[3]) {
    const formatted = formatNumericRollSuffix(deptFirstRegularMatch[3]);
    if (!formatted) {
      return {
        registerNumber,
        rollNumber: '',
        isLateral: false,
        recognized: false,
        ambiguous: true,
        reason: 'Roll number suffix cannot be zero.',
      };
    }
    return {
      registerNumber,
      rollNumber: formatted,
      isLateral: false,
      recognized: true,
      ambiguous: false,
    };
  }

  // Standard compact institutional register:
  // e.g. 25AM001, 25AML01, 24AIML001, 24AIMLL01, 711725AM012, U25AM012, 711725AML01
  const compactMatch = /^([A-Za-z]{0,3}\d{2,8})([A-Za-z]{1,8})(\d{1,4})$/.exec(registerNumber);
  if (compactMatch && compactMatch[2] && compactMatch[3]) {
    const lettersUpper = compactMatch[2].toUpperCase();
    const digits = compactMatch[3];

    if (
      lettersUpper.endsWith('L') &&
      lettersUpper.length >= 2 &&
      !KNOWN_L_ENDING_DEPTS.has(lettersUpper)
    ) {
      const formatted = formatLateralRollSuffix(digits);
      if (!formatted) {
        return {
          registerNumber,
          rollNumber: '',
          isLateral: false,
          recognized: false,
          ambiguous: true,
          reason: 'Lateral roll number cannot be zero.',
        };
      }
      return {
        registerNumber,
        rollNumber: formatted,
        isLateral: true,
        recognized: true,
        ambiguous: false,
      };
    }

    const formatted = formatNumericRollSuffix(digits);
    if (!formatted) {
      return {
        registerNumber,
        rollNumber: '',
        isLateral: false,
        recognized: false,
        ambiguous: true,
        reason: 'Roll number suffix cannot be zero.',
      };
    }
    return {
      registerNumber,
      rollNumber: formatted,
      isLateral: false,
      recognized: true,
      ambiguous: false,
    };
  }

  return {
    registerNumber,
    rollNumber: '',
    isLateral: false,
    recognized: false,
    ambiguous: true,
    reason: `Unrecognized register number format "${registerNumber}".`,
  };
}

/**
 * Batch-aware extraction that inspects all register numbers in a class/import
 * so custom department codes ending in "L" (e.g. 25BTLL01 vs 25BTL001) and
 * long purely-numeric university register codes (e.g. 717725243001..717725243065) resolve cleanly.
 */
export function extractRollNumbersForBatch(
  registerNumbers: readonly string[],
  options?: RollExtractionOptions,
): RollExtractionResult[] {
  if (options?.customPattern) {
    return registerNumbers.map((r) => extractRollNumberFromRegister(r, options));
  }

  const prefixCounts = new Map<string, number>();
  const numericRegs: string[] = [];
  for (const reg of registerNumbers) {
    const trimmed = reg.trim();
    const m = /^([A-Za-z]{0,3}\d{2,8}[A-Za-z]{1,8})(\d{1,4})$/.exec(trimmed);
    if (m && m[1]) {
      const p = m[1].toUpperCase();
      prefixCounts.set(p, (prefixCounts.get(p) ?? 0) + 1);
    } else if (/^\d{8,16}$/.test(trimmed)) {
      numericRegs.push(trimmed);
    }
  }

  // If `<stem>L` itself occurs alongside `<stem>LL` OR `<stem>L` has >= 5 regular entries without `<stem>`,
  // treat `<stem>L` as a regular department stem (even for unfamiliar departments ending in 'L').
  const regularLStems = new Set<string>();
  for (const [prefix, count] of prefixCounts.entries()) {
    if (prefix.endsWith('L')) {
      const withoutL = prefix.slice(0, -1);
      if (
        prefixCounts.has(`${prefix}L`) ||
        (!prefixCounts.has(withoutL) && count >= 5)
      ) {
        regularLStems.add(prefix);
      }
    }
  }

  // Detect purely numeric fixed-length batch university register numbers (e.g. 717725243001..717725243065)
  let sharedNumericPrefixLen: number | null = null;
  if (numericRegs.length >= 5) {
    const firstLen = numericRegs[0]!.length;
    if (numericRegs.every((r) => r.length === firstLen)) {
      let lcpLen = firstLen;
      const base = numericRegs[0]!;
      for (const r of numericRegs) {
        let idx = 0;
        while (idx < lcpLen && base[idx] === r[idx]) idx += 1;
        lcpLen = idx;
      }
      // Strip up to 3 trailing roll digits (never stripping below a 5-digit shared college/dept prefix)
      const tailLen = firstLen - lcpLen;
      if (lcpLen >= 5 && tailLen >= 1 && tailLen <= 3) {
        const allValidRolls = numericRegs.every((r) => {
          const val = Number.parseInt(r.slice(lcpLen), 10);
          return Number.isInteger(val) && val > 0 && val <= 999;
        });
        if (allValidRolls) {
          sharedNumericPrefixLen = lcpLen;
        }
      }
    }
  }

  return registerNumbers.map((reg) => {
    const trimmed = reg.trim();
    const m = /^([A-Za-z]{0,3}\d{2,8}[A-Za-z]{1,8})(\d{1,4})$/.exec(trimmed);
    if (m && m[1] && m[2]) {
      const upperPrefix = m[1].toUpperCase();
      if (regularLStems.has(upperPrefix)) {
        const formatted = formatNumericRollSuffix(m[2]);
        return formatted
          ? {
              registerNumber: trimmed,
              rollNumber: formatted,
              isLateral: false,
              recognized: true,
              ambiguous: false,
            }
          : {
              registerNumber: trimmed,
              rollNumber: '',
              isLateral: false,
              recognized: false,
              ambiguous: true,
              reason: 'Roll number suffix cannot be zero.',
            };
      }
    }
    if (sharedNumericPrefixLen !== null && /^\d{8,16}$/.test(trimmed)) {
      const formatted = formatNumericRollSuffix(trimmed.slice(sharedNumericPrefixLen));
      if (formatted) {
        return {
          registerNumber: trimmed,
          rollNumber: formatted,
          isLateral: false,
          recognized: true,
          ambiguous: false,
        };
      }
    }
    return extractRollNumberFromRegister(trimmed, options);
  });
}

export function looksLikeFullRegisterNumber(
  value: string,
  options?: RollExtractionOptions,
): boolean {
  return extractRollNumberFromRegister(value, options).recognized;
}

export interface BulkRollMatchResult<T extends { rollNumber: string }> {
  matched: T[];
  unmatched: string[];
  ambiguous: string[];
  duplicates: string[];
}

function splitBulkInputSegments(rawInput: string): string[] {
  const trimmed = rawInput.trim();
  if (!trimmed) return [];
  if (trimmed.includes(',') || trimmed.includes(';') || trimmed.includes('\n')) {
    const chunks = trimmed
      .split(/[\n,;]+/)
      .map((t) => t.trim())
      .filter(Boolean);
    const out: string[] = [];
    for (const chunk of chunks) {
      const words = chunk.split(/\s+/).filter(Boolean);
      if (words.length > 1 && words.every((w) => /^(?=.*\d)[A-Za-z0-9._-]+$/.test(w))) {
        out.push(...words);
      } else {
        out.push(chunk);
      }
    }
    return out;
  }
  const words = trimmed.split(/\s+/).filter(Boolean);
  if (words.length > 1 && words.every((w) => /^(?=.*\d)[A-Za-z0-9._-]+$/.test(w))) {
    return words;
  }
  return [trimmed];
}

/**
 * Matches user-entered identifiers (short roll numbers like "4" / "12" / "L01",
 * full register numbers like "25AM012" / "25AML01", or student names) against a class roster.
 * Deduplicates across identifier formats so selecting the same student twice is prevented.
 */
export function matchBulkRollNumbers<
  T extends { rollNumber: string; registerNumber?: string | null; fullName?: string; enrollmentId?: string },
>(
  rawInput: string,
  roster: readonly T[],
): BulkRollMatchResult<T> {
  const tokens = splitBulkInputSegments(rawInput);

  const exactRollMap = new Map<string, T>();
  const registerMap = new Map<string, T>();
  const numericMap = new Map<number, T[]>();
  const exactNameMap = new Map<string, T[]>();

  for (const item of roster) {
    exactRollMap.set(normalizeRollKey(item.rollNumber), item);
    if (item.registerNumber && item.registerNumber.trim()) {
      registerMap.set(normalizeRollKey(item.registerNumber), item);
    }
    if (/^\d+$/.test(item.rollNumber.trim())) {
      const n = Number.parseInt(item.rollNumber.trim(), 10);
      const list = numericMap.get(n) ?? [];
      list.push(item);
      numericMap.set(n, list);
    }
    if (item.fullName && item.fullName.trim()) {
      const nameKey = item.fullName.trim().replace(/\s+/g, ' ').toLowerCase();
      const list = exactNameMap.get(nameKey) ?? [];
      list.push(item);
      exactNameMap.set(nameKey, list);
    }
  }

  const getCanonicalKey = (item: T): string =>
    item.enrollmentId ?? `ROLL:${normalizeRollKey(item.rollNumber)}`;

  const matched: T[] = [];
  const seenCanonicalKeys = new Set<string>();
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  const duplicates: string[] = [];

  const recordCandidate = (token: string, cand: T) => {
    const canon = getCanonicalKey(cand);
    if (seenCanonicalKeys.has(canon)) {
      duplicates.push(token);
    } else {
      seenCanonicalKeys.add(canon);
      matched.push(cand);
    }
  };

  for (const token of tokens) {
    const key = normalizeRollKey(token);

    const exactRoll = exactRollMap.get(key);
    if (exactRoll) {
      recordCandidate(token, exactRoll);
      continue;
    }

    const exactReg = registerMap.get(key);
    if (exactReg) {
      recordCandidate(token, exactReg);
      continue;
    }

    if (/^\d+$/.test(token)) {
      const n = Number.parseInt(token, 10);
      const candidates = numericMap.get(n) ?? [];
      if (candidates.length === 1 && candidates[0]) {
        recordCandidate(token, candidates[0]);
        continue;
      }
      if (candidates.length > 1) {
        ambiguous.push(token);
        continue;
      }
    }

    // Check student name (exact case-insensitive match first, then unique substring for >= 3 alpha chars)
    const cleanName = token.trim().replace(/\s+/g, ' ').toLowerCase();
    if (cleanName && !/^\d+$/.test(cleanName)) {
      const exactNames = exactNameMap.get(cleanName) ?? [];
      if (exactNames.length === 1 && exactNames[0]) {
        recordCandidate(token, exactNames[0]);
        continue;
      }
      if (exactNames.length > 1) {
        ambiguous.push(token);
        continue;
      }
      if (cleanName.length >= 3 && !/\d/.test(cleanName)) {
        const partial = roster.filter(
          (item) => item.fullName && item.fullName.toLowerCase().includes(cleanName),
        );
        if (partial.length === 1 && partial[0]) {
          recordCandidate(token, partial[0]);
          continue;
        }
        if (partial.length > 1) {
          ambiguous.push(token);
          continue;
        }
      }
    }

    unmatched.push(token);
  }

  return { matched, unmatched, ambiguous, duplicates };
}
