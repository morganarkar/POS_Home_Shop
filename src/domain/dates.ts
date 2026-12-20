import { normalizeDigits } from './myanmarDigits';

// Myanmar Standard Time is strictly UTC+06:30 with no Daylight Saving Time.
export const YANGON_OFFSET_MS = (6 * 60 + 30) * 60 * 1000;

export const MYANMAR_MONTH_NAMES = [
  'ဇန်နဝါရီ',
  'ဖေဖော်ဝါရီ',
  'မတ်',
  'ဧပြီ',
  'မေ',
  'ဇွန်',
  'ဇူလိုင်',
  'ဩဂုတ်',
  'စက်တင်ဘာ',
  'အောက်တိုဘာ',
  'နိုဝင်ဘာ',
  'ဒီဇင်ဘာ',
];

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

/** Returns YYYY-MM-DD in Asia/Yangon for a UTC epoch millisecond timestamp. */
export function getYangonDateKey(utcMs: number): string {
  const shifted = new Date(utcMs + YANGON_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = shifted.getUTCMonth() + 1;
  const d = shifted.getUTCDate();
  return `${y}-${pad2(m)}-${pad2(d)}`;
}

/** Returns YYYY-MM in Asia/Yangon for a UTC epoch millisecond timestamp. */
export function getYangonMonthKey(utcMs: number): string {
  return getYangonDateKey(utcMs).slice(0, 7);
}

/** Formats YYYY-MM-DD or UTC ms as DD/MM/YYYY in Asia/Yangon. */
export function formatDDMMYYYY(input: number | string): string {
  if (typeof input === 'number') {
    const dateKey = getYangonDateKey(input);
    const [y, m, d] = dateKey.split('-');
    return `${d}/${m}/${y}`;
  }
  const normalized = normalizeDigits(input).trim();
  const isoMatch = normalized.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (isoMatch) {
    return `${isoMatch[3]}/${isoMatch[2]}/${isoMatch[1]}`;
  }
  return input;
}

/** Formats UTC ms as DD/MM/YYYY HH:mm in Asia/Yangon. */
export function formatYangonDateTime(utcMs: number): string {
  const shifted = new Date(utcMs + YANGON_OFFSET_MS);
  const y = shifted.getUTCFullYear();
  const m = pad2(shifted.getUTCMonth() + 1);
  const d = pad2(shifted.getUTCDate());
  const hh = pad2(shifted.getUTCHours());
  const mm = pad2(shifted.getUTCMinutes());
  return `${d}/${m}/${y} ${hh}:${mm}`;
}

/**
 * Returns [startMs, endMs) for a local calendar month in Asia/Yangon:
 * startMs = YYYY-MM-01T00:00:00.000+06:30 (inclusive)
 * endMs   = nextMonth-01T00:00:00.000+06:30 (exclusive)
 */
export function getYangonMonthRange(monthKey: string): { startMs: number; endMs: number } {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) {
    throw new Error(`Invalid monthKey: ${monthKey}`);
  }
  const year = Number(match[1]);
  const month = Number(match[2]); // 1..12
  if (month < 1 || month > 12) {
    throw new Error(`Invalid month number: ${month}`);
  }

  const startUtcIfZeroOffset = Date.UTC(year, month - 1, 1, 0, 0, 0, 0);
  const endUtcIfZeroOffset = Date.UTC(
    month === 12 ? year + 1 : year,
    month === 12 ? 0 : month,
    1,
    0,
    0,
    0,
    0
  );

  return {
    startMs: startUtcIfZeroOffset - YANGON_OFFSET_MS,
    endMs: endUtcIfZeroOffset - YANGON_OFFSET_MS,
  };
}

/** Parses YYYY-MM-DD as end of day (23:59:59.999+06:30) in Asia/Yangon. */
export function parseYangonEndOfDayMs(dateKey: string): number {
  const match = normalizeDigits(dateKey).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error('ရက်စွဲပုံစံ မမှန်ပါ');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day, 23, 59, 59, 999));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    throw new Error('ရက်စွဲ မမှန်ပါ');
  }
  return d.getTime() - YANGON_OFFSET_MS;
}

/** Parses YYYY-MM-DD as start of day (00:00:00.000+06:30) in Asia/Yangon. */
export function parseYangonStartOfDayMs(dateKey: string): number {
  const match = normalizeDigits(dateKey).trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!match) {
    throw new Error('ရက်စွဲပုံစံ မမှန်ပါ');
  }
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const d = new Date(Date.UTC(year, month - 1, day, 0, 0, 0, 0));
  if (
    d.getUTCFullYear() !== year ||
    d.getUTCMonth() !== month - 1 ||
    d.getUTCDate() !== day
  ) {
    throw new Error('ရက်စွဲ မမှန်ပါ');
  }
  return d.getTime() - YANGON_OFFSET_MS;
}

/** Formats YYYY-MM as "ဒီဇင်ဘာ 2026". */
export function formatMonthLabelMm(monthKey: string): string {
  const match = monthKey.match(/^(\d{4})-(\d{2})$/);
  if (!match) return monthKey;
  const year = match[1];
  const monthIdx = Number(match[2]) - 1;
  const name = MYANMAR_MONTH_NAMES[monthIdx] ?? match[2];
  return `${name} ${year}`;
}

/** Shifts YYYY-MM by delta months. */
export function shiftMonthKey(monthKey: string, deltaMonths: number): string {
  const [yStr, mStr] = monthKey.split('-');
  const total = Number(yStr) * 12 + (Number(mStr) - 1) + deltaMonths;
  const y = Math.floor(total / 12);
  const m = (total % 12) + 1;
  return `${y}-${pad2(m)}`;
}
