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

export interface BulkRollMatchResult<T extends { rollNumber: string }> {
  matched: T[];
  unmatched: string[];
  ambiguous: string[];
  duplicates: string[];
}

/**
 * Matches user-entered roll numbers (e.g. "4, 10, L01") against a class roster.
 * Supports exact case-insensitive match first, and unambiguous numeric fallback (e.g. "4" -> "04").
 * Surfaces unmatched, ambiguous, and duplicate input tokens without silently ignoring them.
 */
export function matchBulkRollNumbers<T extends { rollNumber: string }>(
  rawInput: string,
  roster: readonly T[],
): BulkRollMatchResult<T> {
  const tokens = rawInput
    .split(/[\s,;]+/)
    .map((t) => t.trim())
    .filter(Boolean);

  const exactMap = new Map<string, T>();
  const numericMap = new Map<number, T[]>();

  for (const item of roster) {
    exactMap.set(normalizeRollKey(item.rollNumber), item);
    if (/^\d+$/.test(item.rollNumber.trim())) {
      const n = Number.parseInt(item.rollNumber.trim(), 10);
      const list = numericMap.get(n) ?? [];
      list.push(item);
      numericMap.set(n, list);
    }
  }

  const matched: T[] = [];
  const seenKeys = new Set<string>();
  const unmatched: string[] = [];
  const ambiguous: string[] = [];
  const duplicates: string[] = [];

  for (const token of tokens) {
    const key = normalizeRollKey(token);
    const exact = exactMap.get(key);
    if (exact) {
      const exactKey = normalizeRollKey(exact.rollNumber);
      if (seenKeys.has(exactKey)) {
        duplicates.push(token);
      } else {
        seenKeys.add(exactKey);
        matched.push(exact);
      }
      continue;
    }

    if (/^\d+$/.test(token)) {
      const n = Number.parseInt(token, 10);
      const candidates = numericMap.get(n) ?? [];
      if (candidates.length === 1 && candidates[0]) {
        const candKey = normalizeRollKey(candidates[0].rollNumber);
        if (seenKeys.has(candKey)) {
          duplicates.push(token);
        } else {
          seenKeys.add(candKey);
          matched.push(candidates[0]);
        }
        continue;
      }
      if (candidates.length > 1) {
        ambiguous.push(token);
        continue;
      }
    }

    unmatched.push(token);
  }

  return { matched, unmatched, ambiguous, duplicates };
}
