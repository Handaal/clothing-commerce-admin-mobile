import { describe, expect, it } from "vitest";

import {
  firstWeekday,
  isOutsideBounds,
  monthGrid,
  nextRangeSelection,
  parseDateTime,
  parseIsoDay,
  toIsoDateTime,
  toIsoDay,
} from "./date-picker-model";

describe("date picker model", () => {
  it("parses calendar days in local time and rejects roll-overs", () => {
    const day = parseIsoDay("2026-03-01");
    expect(day && toIsoDay(day)).toBe("2026-03-01");
    expect(parseIsoDay("2026-02-31")).toBeNull();
    expect(parseIsoDay("01/03/2026")).toBeNull();
    expect(parseIsoDay("")).toBeNull();
  });

  it("builds a 6-week grid that starts on the locale's first weekday", () => {
    // December 2026 starts on a Tuesday.
    const saturdayFirst = monthGrid(new Date(2026, 11, 1), 6);
    expect(saturdayFirst).toHaveLength(42);
    expect(saturdayFirst[0]?.getDay()).toBe(6);
    expect(toIsoDay(saturdayFirst[0] as Date)).toBe("2026-11-28");
    const mondayFirst = monthGrid(new Date(2026, 11, 1), 1);
    expect(toIsoDay(mondayFirst[0] as Date)).toBe("2026-11-30");
  });

  it("returns a valid first weekday for both app languages", () => {
    expect([0, 1, 6]).toContain(firstWeekday("en-GB"));
    expect([0, 1, 6]).toContain(firstWeekday("ar-EG-u-nu-latn"));
  });

  it("selects a range in two taps and never ends before it starts", () => {
    const first = nextRangeSelection({ from: "", to: "" }, "2026-09-20");
    expect(first).toEqual({ from: "2026-09-20", to: "" });
    expect(nextRangeSelection(first, "2026-09-01")).toEqual({
      from: "2026-09-01",
      to: "2026-09-20",
    });
    expect(nextRangeSelection(first, "2026-09-25")).toEqual({
      from: "2026-09-20",
      to: "2026-09-25",
    });
    // A third tap starts over.
    expect(nextRangeSelection({ from: "2026-09-01", to: "2026-09-20" }, "2026-10-05")).toEqual({
      from: "2026-10-05",
      to: "",
    });
  });

  it("respects inclusive bounds", () => {
    expect(isOutsideBounds("2026-12-02", undefined, "2026-12-02")).toBe(false);
    expect(isOutsideBounds("2026-12-03", undefined, "2026-12-02")).toBe(true);
    expect(isOutsideBounds("2026-11-30", "2026-12-01")).toBe(true);
  });

  it("round-trips a local day + time through an ISO instant", () => {
    const iso = toIsoDateTime({ day: "2026-10-01", hour: 23, minute: 59 });
    expect(iso).toBe(new Date(2026, 9, 1, 23, 59).toISOString());
    expect(parseDateTime(iso)).toEqual({ day: "2026-10-01", hour: 23, minute: 59 });
    expect(parseDateTime("")).toBeNull();
    expect(parseDateTime("not a date")).toBeNull();
  });
});
