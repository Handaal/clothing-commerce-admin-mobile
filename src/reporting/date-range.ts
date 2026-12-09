import type { ReportDateRange } from "./model";

export const DEFAULT_REPORT_RANGE: ReportDateRange = { preset: "today" };

const LOCAL_DATE = /^\d{4}-\d{2}-\d{2}$/;

export function validateCustomDateRange(from: string, to: string): string | null {
  if (!LOCAL_DATE.test(from) || !LOCAL_DATE.test(to)) {
    return "Choose both the first and the last day.";
  }
  if (from > to) return "Start date must be on or before end date.";
  return null;
}

/** A route's `?range=` value as a preset range ("today", "7-days", "30-days"); otherwise undefined. */
export function presetRangeFromParam(
  value: string | string[] | undefined,
): ReportDateRange | undefined {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "today" || raw === "7-days" || raw === "30-days" ? { preset: raw } : undefined;
}

export function customDateRange(from: string, to: string): ReportDateRange | null {
  return validateCustomDateRange(from, to) === null ? { preset: "custom", from, to } : null;
}

/** Resolves presets to calendar strings only. No UTC or business-day conversion occurs here. */
export function reportPeriodQuery(
  range: ReportDateRange,
  now: Date = new Date(),
): { startDate: string; endDate: string } {
  if (range.preset === "custom") {
    if (!range.from || !range.to || validateCustomDateRange(range.from, range.to) !== null) {
      throw new Error("Invalid custom reporting date range.");
    }
    return { startDate: range.from, endDate: range.to };
  }

  const end = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const start = new Date(end);
  if (range.preset === "7-days") start.setDate(start.getDate() - 6);
  if (range.preset === "30-days") start.setDate(start.getDate() - 29);
  return { startDate: formatLocalCalendarDate(start), endDate: formatLocalCalendarDate(end) };
}

function formatLocalCalendarDate(value: Date): string {
  return [
    value.getFullYear(),
    String(value.getMonth() + 1).padStart(2, "0"),
    String(value.getDate()).padStart(2, "0"),
  ].join("-");
}

/**
 * The period of the same length immediately before `range` (today → yesterday, last 7 days → the 7
 * before), as a custom range — used only to show "up/down vs before" chips.
 */
export function previousReportRange(
  range: ReportDateRange,
  now: Date = new Date(),
): ReportDateRange {
  const { startDate, endDate } = reportPeriodQuery(range, now);
  const start = parseLocalCalendarDate(startDate);
  const end = parseLocalCalendarDate(endDate);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  const previousEnd = new Date(start);
  previousEnd.setDate(previousEnd.getDate() - 1);
  const previousStart = new Date(previousEnd);
  previousStart.setDate(previousStart.getDate() - (days - 1));
  return {
    preset: "custom",
    from: formatLocalCalendarDate(previousStart),
    to: formatLocalCalendarDate(previousEnd),
  };
}

function parseLocalCalendarDate(value: string): Date {
  const [year, month, day] = value.split("-").map(Number) as [number, number, number];
  return new Date(year, month - 1, day);
}
