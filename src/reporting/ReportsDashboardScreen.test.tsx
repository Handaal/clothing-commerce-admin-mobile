// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { ApiHttpError } from "@shifted/clothing-commerce-sdk";
import { afterEach, describe, expect, it, vi } from "vitest";

import { ReportsDashboardScreen } from "./ReportsDashboardScreen";
import { pickCalendarDay } from "../test-support/date-picker";
import { dashboardReport, fakeReportingAdapter, insightsReport } from "./test-fixtures";

afterEach(() => cleanup());

describe("ReportsDashboardScreen", () => {
  it("renders timezone, sales cards, separate returns, trend, channel, brand, Products and inventory", async () => {
    render(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter()}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    // The period is one plain line of dates — no timezone names or raw timestamps.
    const period = await screen.findByTestId("report-period");
    expect(period.textContent).toMatch(/^Showing 1 Sept? 2026 – 7 Sept? 2026$/);
    expect(period.textContent).not.toMatch(/T\d{2}:|Africa\/Cairo/);
    expect(screen.getAllByText("Sales before discounts").length).toBeGreaterThan(0);
    expect(screen.getAllByText("Average order").length).toBe(2);
    expect(screen.getAllByText("Returns and refunds").length).toBe(2);
    expect(screen.getAllByText("Shop vs website").length).toBe(2);
    expect(screen.getAllByText("Sales by brand").length).toBe(2);
    expect(screen.getAllByText("Linen Shirt").length).toBe(2);
    expect(screen.getByText("Stock right now")).toBeTruthy();
    expect(screen.getByText("In stock but not selling")).toBeTruthy();
    // Timestamps read as dates, never ISO strings.
    expect(screen.queryByText(/\d{4}-\d{2}-\d{2}T/)).toBeNull();
  });

  it("shows the business overview when it loads", async () => {
    render(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter({
          getDashboard: async () => ({
            ...dashboardReport(),
            insights: insightsReport(),
            payrollNetMinor: 20_000,
          }),
        })}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(await screen.findByTestId("insights-overview")).toBeTruthy();
    expect(screen.getByText("How customers paid")).toBeTruthy();
    expect(screen.getByText("Cash on delivery")).toBeTruthy();
    expect(screen.getByText("Busiest day: Friday. Busiest hour: around 18.")).toBeTruthy();
    expect(screen.getByText("No category")).toBeTruthy();
    expect(screen.getByText("Profit after staff pay")).toBeTruthy();
    expect(screen.getByTestId("insights-missing-cost").textContent).toContain("1 pieces (");
  });

  it("keeps multiple currencies separate and requires an explicit selector choice", async () => {
    render(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter()}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(await screen.findByTestId("currency-group-USD")).toBeTruthy();
    expect(screen.getByTestId("currency-group-EUR")).toBeTruthy();
    expect(screen.getByText("All currencies")).toBeTruthy();
    fireEvent.click(screen.getByTestId("report-currency-EUR"));
    expect(screen.queryByTestId("currency-group-USD")).toBeNull();
    expect(screen.getByTestId("currency-group-EUR")).toBeTruthy();
  });

  it("changes date presets and loads a custom range picked on the calendar", async () => {
    const getDashboard = vi.fn(async () => dashboardReport());
    render(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter({ getDashboard })}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    await screen.findByTestId("report-period");
    fireEvent.click(screen.getByTestId("report-date-preset-7-days"));
    await waitFor(() =>
      // The report itself, plus the same-length period before it for the up/down chips.
      expect(getDashboard).toHaveBeenCalledWith({ range: { preset: "7-days" } }),
    );
    // "Custom" opens the calendar straight away; tapping the later day first still gives a valid range.
    fireEvent.click(screen.getByTestId("report-date-preset-custom"));
    pickCalendarDay("report-date-range", "2026-09-20");
    pickCalendarDay("report-date-range", "2026-09-01");
    fireEvent.click(screen.getByTestId("report-date-range-apply"));
    await waitFor(() =>
      expect(getDashboard).toHaveBeenCalledWith({
        range: { preset: "custom", from: "2026-09-01", to: "2026-09-20" },
      }),
    );
    expect(screen.getByTestId("report-date-range").textContent).toContain("1 Sept 2026");
  });

  it("renders empty, concise error, access-denied and pending-transport states", async () => {
    const { rerender } = render(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter({
          getDashboard: async () => ({
            ...dashboardReport(),
            currencies: [],
            topProducts: [],
            noSalesWithCurrentStock: [],
          }),
        })}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(await screen.findByTestId("report-empty")).toBeTruthy();
    rerender(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter({
          getDashboard: async () => {
            throw new TypeError("BACKEND_SECRET_CODE");
          },
        })}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(await screen.findByTestId("report-error")).toBeTruthy();
    expect(screen.queryByText("BACKEND_SECRET_CODE")).toBeNull();
    rerender(
      <ReportsDashboardScreen
        adapter={null}
        canRead={false}
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(screen.getByTestId("reporting-access-denied")).toBeTruthy();
    rerender(
      <ReportsDashboardScreen
        adapter={null}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(screen.getByTestId("reporting-transport-pending")).toBeTruthy();
  });

  it("maps server forbidden and validation failures without exposing backend codes", async () => {
    const { rerender } = render(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter({
          getDashboard: async () => {
            throw new ApiHttpError("raw forbidden", 403, "FORBIDDEN", null);
          },
        })}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(await screen.findByText("Not available for your account")).toBeTruthy();
    expect(screen.getByText("You do not have access to this report.")).toBeTruthy();
    expect(screen.queryByText(/raw forbidden|FORBIDDEN/)).toBeNull();

    rerender(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter({
          getDashboard: async () => {
            throw new ApiHttpError("raw cursor", 422, "INVALID_REPORT_QUERY", null);
          },
        })}
        canRead
        onOpen={() => undefined}
        onBack={() => undefined}
      />,
    );
    expect(await screen.findByText("Please check the details")).toBeTruthy();
    expect(
      screen.getByText("Check the date range or page selection, then try again."),
    ).toBeTruthy();
    expect(screen.queryByText(/raw cursor|INVALID_REPORT_QUERY/)).toBeNull();
  });

  it("navigates to all six detail reports and has no dashboard export", async () => {
    const onOpen = vi.fn();
    render(
      <ReportsDashboardScreen
        adapter={fakeReportingAdapter()}
        canRead
        onOpen={onOpen}
        onBack={() => undefined}
      />,
    );
    await screen.findByTestId("report-period");
    for (const report of [
      "sales",
      "products",
      "inventory",
      "returns",
      "promotions",
      "suppliers",
    ] as const) {
      fireEvent.click(screen.getByTestId(`open-report-${report}`));
      expect(onOpen).toHaveBeenLastCalledWith(report);
    }
    expect(screen.queryByTestId(/^report-export-/)).toBeNull();
  });
});
