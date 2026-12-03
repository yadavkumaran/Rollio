import type { SessionTimings, SessionType } from './types';

export const DEFAULT_TIMEZONE = 'Asia/Kolkata';

export const DEFAULT_SESSION_TIMINGS: SessionTimings = {
  fnStart: '08:00',
  fnEnd: '12:59',
  anStart: '13:00',
  anEnd: '18:30',
};

export function getCurrentDateInTimezone(
  timezone: string = DEFAULT_TIMEZONE,
  now: Date = new Date(),
): string {
  try {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: timezone,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat('en-CA', {
      timeZone: DEFAULT_TIMEZONE,
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
    }).format(now);
  }
}

export function getCurrentTimeHHMM(
  timezone: string = DEFAULT_TIMEZONE,
  now: Date = new Date(),
): string {
  try {
    const parts = new Intl.DateTimeFormat('en-GB', {
      timeZone: timezone,
      hour: '2-digit',
      minute: '2-digit',
      hour12: false,
    }).formatToParts(now);
    const hour = parts.find((p) => p.type === 'hour')?.value ?? '09';
    const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
    return `${hour}:${minute}`;
  } catch {
    return '09:00';
  }
}

function toMinutes(hhmm: string): number {
  const parts = hhmm.split(':').map((x) => Number.parseInt(x, 10));
  const h = parts[0] ?? 0;
  const m = parts[1] ?? 0;
  if (Number.isNaN(h) || Number.isNaN(m)) return 0;
  return h * 60 + m;
}

export function suggestSessionType(
  timezone: string = DEFAULT_TIMEZONE,
  defaultSession: 'AUTO' | SessionType = 'AUTO',
  timings: SessionTimings = DEFAULT_SESSION_TIMINGS,
  now: Date = new Date(),
): SessionType {
  if (defaultSession === 'FN' || defaultSession === 'AN') {
    return defaultSession;
  }
  const currentMinutes = toMinutes(getCurrentTimeHHMM(timezone, now));
  const anStartMinutes = toMinutes(timings.anStart);
  return currentMinutes >= anStartMinutes ? 'AN' : 'FN';
}

export function formatDisplayDateDDMMYYYY(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  return `${match[3]}-${match[2]}-${match[1]}`;
}

export function formatFriendlyDate(isoDate: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if (!match) return isoDate;
  const date = new Date(
    Number.parseInt(match[1] ?? '2026', 10),
    Number.parseInt(match[2] ?? '1', 10) - 1,
    Number.parseInt(match[3] ?? '1', 10),
  );
  return new Intl.DateTimeFormat('en-IN', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(date);
}

export function getGreetingForTimezone(
  timezone: string = DEFAULT_TIMEZONE,
  now: Date = new Date(),
): string {
  const hhmm = getCurrentTimeHHMM(timezone, now);
  const hour = Number.parseInt(hhmm.split(':')[0] ?? '9', 10);
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  return 'Good evening';
}
