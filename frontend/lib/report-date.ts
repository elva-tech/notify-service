/** Reporting timezone — must match backend NOTIFY_REPORT_TIMEZONE default. */
export const REPORT_TIMEZONE = 'Asia/Kolkata';

/**
 * Calendar date YYYY-MM-DD in the reporting timezone (not UTC).
 */
export function formatReportDateYmd(date: Date, timeZone = REPORT_TIMEZONE): string {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

export function parseReportDateYmd(ymd: string): { year: number; month: number; day: number } {
  const [y, m, d] = ymd.split('-').map(Number);
  return { year: y, month: m, day: d };
}

/** Monday-based weekday index 0=Mon … 6=Sun for a YYYY-MM-DD in reporting TZ. */
export function weekdayIndexMondayFirst(ymd: string, timeZone = REPORT_TIMEZONE): number {
  const { year, month, day } = parseReportDateYmd(ymd);
  const utcGuess = Date.UTC(year, month - 1, day, 12, 0, 0);
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone,
    weekday: 'short',
  }).formatToParts(new Date(utcGuess));
  const wd = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const map: Record<string, number> = {
    Mon: 0,
    Tue: 1,
    Wed: 2,
    Thu: 3,
    Fri: 4,
    Sat: 5,
    Sun: 6,
  };
  return map[wd] ?? 0;
}

export function daysInCalendarMonth(year: number, month: number): number {
  return new Date(year, month, 0).getDate();
}