import { describe, expect, it } from "vitest";

import {
  customDateRange,
  reportPeriodQuery,
  setBusinessDayStartHour,
  validateCustomDateRange,
} from "./date-range";

describe("reporting custom tenant-local dates", () => {
  it("accepts an ordered YYYY-MM-DD range without timezone conversion", () => {
    expect(customDateRange("2026-09-01", "2026-09-30")).toEqual({
      preset: "custom",
      from: "2026-09-01",
      to: "2026-09-30",
    });
  });

  it("rejects missing or malformed dates", () => {
    expect(validateCustomDateRange("09/01/2026", "2026-09-30")).toBe(
      "Choose both the first and the last day.",
    );
  });

  it("rejects an inverted range", () => {
    expect(validateCustomDateRange("2026-09-30", "2026-09-01")).toBe(
      "Start date must be on or before end date.",
    );
  });

  it("resolves presets to inclusive local calendar dates without UTC conversion", () => {
    const localNoon = new Date(2026, 8, 25, 12, 0, 0);
    expect(reportPeriodQuery({ preset: "today" }, localNoon)).toEqual({
      startDate: "2026-09-25",
      endDate: "2026-09-25",
    });
    expect(reportPeriodQuery({ preset: "7-days" }, localNoon)).toEqual({
      startDate: "2026-09-19",
      endDate: "2026-09-25",
    });
    expect(reportPeriodQuery({ preset: "30-days" }, localNoon)).toEqual({
      startDate: "2026-08-27",
      endDate: "2026-09-25",
    });
  });

  it("counts the hours before the business day start toward the day before", () => {
    setBusinessDayStartHour(6);
    try {
      expect(reportPeriodQuery({ preset: "today" }, new Date(2026, 8, 25, 3, 0, 0))).toEqual({
        startDate: "2026-09-24",
        endDate: "2026-09-24",
      });
      expect(reportPeriodQuery({ preset: "today" }, new Date(2026, 8, 25, 7, 0, 0))).toEqual({
        startDate: "2026-09-25",
        endDate: "2026-09-25",
      });
    } finally {
      setBusinessDayStartHour(0);
    }
  });
});
