import { describe, expect, it } from "vitest";

import { previousReportRange } from "../reporting/date-range";
import { percentChange } from "./insight";

describe("percentChange", () => {
  it("rounds the change and refuses a zero or missing base", () => {
    expect(percentChange(120, 100)).toBe(20);
    expect(percentChange(80, 100)).toBe(-20);
    expect(percentChange(5, 0)).toBeNull();
    expect(percentChange(Number.NaN, 10)).toBeNull();
  });
});

describe("previousReportRange", () => {
  const now = new Date(2026, 11, 1); // 1 Dec 2026, local

  it("maps today to yesterday and 7 days to the 7 before", () => {
    expect(previousReportRange({ preset: "today" }, now)).toEqual({
      preset: "custom",
      from: "2026-11-30",
      to: "2026-11-30",
    });
    expect(previousReportRange({ preset: "7-days" }, now)).toEqual({
      preset: "custom",
      from: "2026-11-18",
      to: "2026-11-24",
    });
  });

  it("keeps a custom range's length", () => {
    expect(
      previousReportRange({ preset: "custom", from: "2026-11-10", to: "2026-11-12" }, now),
    ).toEqual({ preset: "custom", from: "2026-11-07", to: "2026-11-09" });
  });
});
