import { describe, expect, it } from "vitest";

import { formatDate } from "../i18n/format-date";
import type { TrendPoint } from "./model";
import { fillDailyTrend } from "./trend-fill";

const now = new Date(2026, 11, 1, 15); // 1 Dec 2026 local

function point(day: Date, netMinor: number): TrendPoint {
  return { label: formatDate(day), fromInclusive: day.toISOString(), netMinor, orders: 1 };
}

describe("fillDailyTrend", () => {
  it("adds a zero day for every quiet day in the range, in calendar order", () => {
    const busy = point(new Date(2026, 10, 28, 12), 500);
    const filled = fillDailyTrend([busy], { preset: "7-days" }, now);
    expect(filled).toHaveLength(7);
    expect(filled.map((entry) => entry.netMinor)).toEqual([0, 0, 0, 500, 0, 0, 0]);
    expect(filled[3]).toBe(busy);
  });

  it("leaves a single-day range alone", () => {
    expect(fillDailyTrend([], { preset: "today" }, now)).toEqual([]);
  });
});
