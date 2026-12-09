/**
 * Pure calendar maths for the themed date pickers (no React, so it is unit-testable). Calendar days are
 * ISO `YYYY-MM-DD` strings built in LOCAL time — `new Date("2026-12-01")` would parse as UTC midnight
 * and shift the day west of Greenwich — and ISO day strings sort lexicographically, so plain string
 * comparison is a correct day comparison.
 */

const ISO_DAY = /^(\d{4})-(\d{2})-(\d{2})$/u;

export function parseIsoDay(value: string | null | undefined): Date | null {
  if (!value) return null;
  const match = ISO_DAY.exec(value.trim());
  if (!match) return null;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  // Reject roll-overs such as 2026-02-31.
  if (date.getMonth() !== Number(match[2]) - 1) return null;
  return date;
}

export function toIsoDay(date: Date): string {
  return [
    date.getFullYear(),
    String(date.getMonth() + 1).padStart(2, "0"),
    String(date.getDate()).padStart(2, "0"),
  ].join("-");
}

export function todayIsoDay(now: Date = new Date()): string {
  return toIsoDay(now);
}

export function addDays(date: Date, days: number): Date {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
}

export function startOfMonth(date: Date): Date {
  return new Date(date.getFullYear(), date.getMonth(), 1);
}

export function addMonths(date: Date, months: number): Date {
  return new Date(date.getFullYear(), date.getMonth() + months, 1);
}

export function isOutsideBounds(iso: string, min?: string, max?: string): boolean {
  return (!!min && iso < min) || (!!max && iso > max);
}

/**
 * First weekday for the app language, Sunday-based (0 = Sunday … 6 = Saturday). Uses the Intl week-info
 * API where the engine has it; otherwise Saturday for Arabic (Egypt) and Monday for English (en-GB).
 */
export function firstWeekday(localeTag: string): number {
  try {
    const locale = new Intl.Locale(localeTag) as Intl.Locale & {
      weekInfo?: { firstDay?: number };
      getWeekInfo?: () => { firstDay?: number };
    };
    const firstDay = (locale.getWeekInfo?.() ?? locale.weekInfo)?.firstDay; // 1 = Mon … 7 = Sun
    if (firstDay) return firstDay % 7;
  } catch {
    // Older engines (Hermes): fall through.
  }
  return localeTag.startsWith("ar") ? 6 : 1;
}

/** 42 days (6 full weeks) covering `month`, starting on the locale's first weekday. */
export function monthGrid(month: Date, weekStart: number): Date[] {
  const first = startOfMonth(month);
  const lead = (first.getDay() - weekStart + 7) % 7;
  const gridStart = addDays(first, -lead);
  return Array.from({ length: 42 }, (_, index) => addDays(gridStart, index));
}

/** Weeks as rows of 7, so a calendar can lay them out without percentage widths. */
export function monthWeeks(month: Date, weekStart: number): Date[][] {
  const days = monthGrid(month, weekStart);
  return Array.from({ length: 6 }, (_, week) => days.slice(week * 7, week * 7 + 7));
}

export interface DayRange {
  from: string;
  to: string;
}

/**
 * One tap of a range calendar: the first tap (or a tap after a finished range) starts a new range; the
 * second tap closes it, swapping so `from` is never after `to`.
 */
export function nextRangeSelection(current: DayRange, tapped: string): DayRange {
  if (!current.from || current.to) return { from: tapped, to: "" };
  return tapped < current.from
    ? { from: tapped, to: current.from }
    : { from: current.from, to: tapped };
}

export interface LocalDateTime {
  day: string;
  hour: number;
  minute: number;
}

/** Splits a stored instant (any `Date`-parseable string, normally ISO) into the phone's local day + time. */
export function parseDateTime(value: string | null | undefined): LocalDateTime | null {
  if (!value || !value.trim()) return null;
  const date = new Date(value.trim());
  if (Number.isNaN(date.getTime())) return null;
  return { day: toIsoDay(date), hour: date.getHours(), minute: date.getMinutes() };
}

/** A local day + time back to an ISO instant (what the forms and the API expect). */
export function toIsoDateTime({ day, hour, minute }: LocalDateTime): string {
  const date = parseIsoDay(day);
  if (!date) return "";
  date.setHours(hour, minute, 0, 0);
  return date.toISOString();
}

export function wrap(value: number, size: number): number {
  return ((value % size) + size) % size;
}
