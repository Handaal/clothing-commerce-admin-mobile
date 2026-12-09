import { formatDate } from "../i18n/format-date";
import { reportPeriodQuery } from "./date-range";
import type { ReportDateRange, TrendPoint } from "./model";

/** Days a range covers beyond which a day-by-day chart stops being useful. */
const MAX_FILLED_DAYS = 62;

/**
 * The sales report lists only days that had sales, so a 7-day chart of two busy days looks like
 * "two days". This adds a zero point for every quiet day in the range (in calendar order), matched
 * by the same date label the report uses, so charts show the real rhythm of the week.
 */
export function fillDailyTrend(
  points: readonly TrendPoint[],
  range: ReportDateRange,
  now: Date = new Date(),
): TrendPoint[] {
  let period: { startDate: string; endDate: string };
  try {
    period = reportPeriodQuery(range, now);
  } catch {
    return [...points];
  }
  const [sy, sm, sd] = period.startDate.split("-").map(Number) as [number, number, number];
  const [ey, em, ed] = period.endDate.split("-").map(Number) as [number, number, number];
  const start = new Date(sy, sm - 1, sd, 12);
  const end = new Date(ey, em - 1, ed, 12);
  const days = Math.round((end.getTime() - start.getTime()) / 86_400_000) + 1;
  if (days < 2 || days > MAX_FILLED_DAYS) return [...points];

  const byLabel = new Map(points.map((point) => [point.label, point]));
  const filled: TrendPoint[] = [];
  for (let index = 0; index < days; index += 1) {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    const label = formatDate(day);
    const existing = byLabel.get(label);
    filled.push(existing ?? { label, fromInclusive: day.toISOString(), netMinor: 0, orders: 0 });
    byLabel.delete(label);
  }
  // Anything the server returned that did not line up with a calendar day is kept, never dropped.
  return [...filled, ...byLabel.values()];
}
