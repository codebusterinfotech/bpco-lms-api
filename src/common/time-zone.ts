// src/common/time-zone.ts
//
// OP174, OP173 (DEC-218 Q6, Q7): the workspace time zone and the calendar-day maths drip uses.
// Only the built-in Intl is used (no time zone library); every function is pure.

/** Used until the first workspace admin signs in and their browser's zone is saved (batch 7, answer a). */
export const DEFAULT_TIME_ZONE = 'Asia/Kolkata';

/**
 * Old IANA names that browsers and Node still report, with the name people know today.
 * Node 24 reports India as "Asia/Calcutta"; we save and show "Asia/Kolkata".
 */
const MODERN_NAMES: Record<string, string> = {
  'Asia/Calcutta': 'Asia/Kolkata',
  'Asia/Katmandu': 'Asia/Kathmandu',
  'Asia/Rangoon': 'Asia/Yangon',
  'Asia/Saigon': 'Asia/Ho_Chi_Minh',
  'Asia/Dacca': 'Asia/Dhaka',
  'Asia/Thimbu': 'Asia/Thimphu',
  'Asia/Ulan_Bator': 'Asia/Ulaanbaatar',
  'Europe/Kiev': 'Europe/Kyiv',
  'Atlantic/Faeroe': 'Atlantic/Faroe',
  'Pacific/Truk': 'Pacific/Chuuk',
  'Pacific/Ponape': 'Pacific/Pohnpei',
  'Pacific/Enderbury': 'Pacific/Kanton',
  'America/Godthab': 'America/Nuuk',
  'America/Buenos_Aires': 'America/Argentina/Buenos_Aires',
  'America/Indianapolis': 'America/Indiana/Indianapolis',
  'America/Louisville': 'America/Kentucky/Louisville',
  'Africa/Asmera': 'Africa/Asmara',
};

/**
 * The name to save for a zone the admin or a browser sent, or null when it is not a real zone.
 * Accepts any name Intl knows (any letter case), returns the modern spelling.
 */
export function cleanTimeZone(input: unknown): string | null {
  if (typeof input !== 'string') return null;
  const raw = input.trim();
  if (!raw || raw.length > 64) return null;
  let resolved: string;
  try {
    resolved = new Intl.DateTimeFormat('en-US', { timeZone: raw }).resolvedOptions().timeZone;
  } catch {
    return null;
  }
  // Intl gives its own canonical spelling (it may be an old name); prefer what was sent when it
  // is already a modern name, else map the old one.
  const sent = Object.values(MODERN_NAMES).find((m) => m.toLowerCase() === raw.toLowerCase());
  if (sent) return sent;
  return MODERN_NAMES[resolved] ?? resolved;
}

/** A saved zone, or the default when it is missing or no longer known. */
export function zoneOrDefault(zone: string | null | undefined): string {
  return cleanTimeZone(zone) ?? DEFAULT_TIME_ZONE;
}

const dayFormats = new Map<string, Intl.DateTimeFormat>();
function dayFormat(zone: string): Intl.DateTimeFormat {
  let f = dayFormats.get(zone);
  if (!f) {
    f = new Intl.DateTimeFormat('en-CA', {
      timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23',
    });
    dayFormats.set(zone, f);
  }
  return f;
}

function wallClock(at: Date, zone: string): { y: number; m: number; d: number; h: number; mi: number; s: number } {
  const p = Object.fromEntries(dayFormat(zone).formatToParts(at).map((x) => [x.type, x.value]));
  return { y: +p.year, m: +p.month, d: +p.day, h: +p.hour, mi: +p.minute, s: +p.second };
}

/** The calendar day ('YYYY-MM-DD') an instant falls on in a zone. */
export function dayInZone(at: Date, zone: string): string {
  const w = wallClock(at, zone);
  return `${w.y}-${String(w.m).padStart(2, '0')}-${String(w.d).padStart(2, '0')}`;
}

/** The zone's offset from UTC at an instant, in ms (India: +5:30 h). */
function offsetMs(at: Date, zone: string): number {
  const w = wallClock(at, zone);
  const asUtc = Date.UTC(w.y, w.m - 1, w.d, w.h, w.mi, w.s);
  return asUtc - Math.floor(at.getTime() / 1000) * 1000;
}

/** True for a real 'YYYY-MM-DD' calendar day. */
export function isCalendarDay(day: unknown): day is string {
  if (typeof day !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(day)) return false;
  const [y, m, d] = day.split('-').map(Number);
  const t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}

/** 'YYYY-MM-DD' plus n calendar days. */
export function addDays(day: string, n: number): string {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

/**
 * The first moment of a calendar day in a zone: 12:00 AM, or the first time that exists
 * when a clock change skips midnight (America/Santiago in September opens at 1:00 AM).
 */
export function startOfDayInZone(day: string, zone: string): Date {
  const [y, m, d] = day.split('-').map(Number);
  const guess = Date.UTC(y, m - 1, d);
  const o1 = offsetMs(new Date(guess), zone);
  const o2 = offsetMs(new Date(guess - o1), zone);
  const candidates = [...new Set([guess - o1, guess - o2])].sort((a, b) => a - b);
  for (const t of candidates) {
    if (dayInZone(new Date(t), zone) === day) return new Date(t);
  }
  // Midnight was skipped and neither guess landed on the day: step forward to its first hour.
  let t = Math.max(...candidates);
  while (dayInZone(new Date(t), zone) !== day) t += 3_600_000;
  return new Date(t);
}
