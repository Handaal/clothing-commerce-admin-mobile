// @vitest-environment jsdom
import type { CashShift } from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, describe, expect, it } from "vitest";

import { CashDrawerReportScreen } from "./CashDrawerScreen";
import { fakeReportingAdapter } from "./test-fixtures";

afterEach(() => cleanup());
const back = () => undefined;

function shift(id: string, patch: Partial<CashShift>): CashShift {
  return {
    id,
    registerId: "4b000000-0000-4000-8000-000000000001",
    registerName: "Till 1",
    branchId: "5b000000-0000-4000-8000-000000000001",
    branchName: "Main",
    currency: "EGP",
    status: "closed",
    overdue: false,
    openedAt: "2026-12-08T09:00:00.000Z",
    openedByMembershipId: "2a000012-0000-4000-8000-000000000002",
    openedByName: "Mona",
    openingCashMinor: 50_000,
    openingNote: null,
    closedAt: "2026-12-08T17:00:00.000Z",
    closedByMembershipId: null,
    closedByName: "Omar",
    countedCashMinor: 75_000,
    closingNote: null,
    cashSalesMinor: 30_000,
    cashSaleCount: 3,
    cashCustomerPaymentsMinor: 0,
    cashRefundsMinor: 5_000,
    expectedCashMinor: 75_000,
    differenceMinor: 0,
    cashInMinor: 0,
    cashOutMinor: 0,
    movements: [],
    ...patch,
  };
}

const period = {
  timezone: "Africa/Cairo",
  fromInclusive: "2026-12-01T22:00:00.000Z",
  toExclusive: "2026-12-08T22:00:00.000Z",
};

describe("cash drawer report", () => {
  it("flags each shift over / short and opens the breakdown", async () => {
    const adapter = fakeReportingAdapter({
      getCashShifts: async () => ({
        period,
        shifts: [
          shift("7c000000-0000-4000-8000-000000000001", {}),
          shift("7c000000-0000-4000-8000-000000000002", {
            countedCashMinor: 74_000,
            differenceMinor: -1_000,
            closingNote: "gave change twice",
          }),
          shift("7c000000-0000-4000-8000-000000000003", {
            status: "open",
            closedAt: null,
            countedCashMinor: null,
            differenceMinor: null,
          }),
        ],
      }),
    });
    render(<CashDrawerReportScreen adapter={adapter} canRead onBack={back} />);
    expect(await screen.findByText("Matches")).toBeTruthy();
    expect(screen.getByText(/^Short by/)).toBeTruthy();
    expect(screen.getByText("Still open")).toBeTruthy();
    expect(screen.getByText("1 still open · 0 ended without a count")).toBeTruthy();

    fireEvent.click(screen.getByTestId("drawer-shift-7c000000-0000-4000-8000-000000000002"));
    expect(await screen.findByText("Note: gave change twice")).toBeTruthy();
    expect(screen.getByText("Cash given back for returns")).toBeTruthy();
  });

  it("says when no shift started in the period", async () => {
    render(<CashDrawerReportScreen adapter={fakeReportingAdapter()} canRead onBack={back} />);
    expect(await screen.findByText("No shifts started in this period.")).toBeTruthy();
  });
});
