// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "../i18n";
import { fakeReportingAdapter } from "../reporting/test-fixtures";
import {
  PRODUCT_A,
  TENANT_A,
  inventoryItem,
  inventoryList,
  meContext,
  orderList,
  orderListItem,
} from "../test-support/fixtures";
import { HomeToday } from "./HomeToday";
import { cachedRead, invalidateHomeSignals } from "./signals";

// The licence rows read the session; their own tests live in src/licence.
vi.mock("../licence/Licence", () => ({ LicenceNotice: () => null, LicenceRows: () => null }));

beforeEach(() => setLocale("en"));
afterEach(() => cleanup());

function client(overrides: Record<string, unknown> = {}) {
  return {
    listOrders: vi.fn(async () =>
      orderList([
        orderListItem({ id: "o1", fulfillmentStatus: "unfulfilled" }),
        orderListItem({ id: "o2", fulfillmentStatus: "fulfilled" }),
      ]),
    ),
    listInventory: vi.fn(async () =>
      inventoryList([inventoryItem({ onHand: 1 }), inventoryItem({ variantId: "v2", onHand: 40 })]),
    ),
    listCustomerDues: vi.fn(async () => ({
      items: [
        {
          customerId: "c1",
          customerName: "Mona",
          phone: "+201000000000",
          currency: "EGP",
          purchasedMinor: 50_000,
          paidMinor: 20_000,
          outstandingMinor: 30_000,
          lastPaymentAt: null,
          nextDueDate: null,
          isOverdue: true,
        },
      ],
    })),
    listReturnRequests: vi.fn(async () => ({ requests: [], awaitingDecision: 2 })),
    listPosSyncConflicts: vi.fn(async () => ({ items: [] })),
    ...overrides,
  } as unknown as TenantCommerceClient;
}

function renderToday(
  overrides: { client?: TenantCommerceClient; open?: (target: string) => void } = {},
) {
  const open = overrides.open ?? (() => undefined);
  return render(
    <HomeToday
      client={overrides.client ?? client()}
      context={meContext(TENANT_A, { inventory: { canRead: true } })}
      adapter={fakeReportingAdapter()}
      refreshKey={0}
      onOpenSalesToday={() => open("sales-today")}
      onOpenOrdersToShip={() => open("to-ship")}
      onOpenLowStock={() => open("low-stock")}
      onOpenCustomersOwing={() => open("owing")}
      onOpenCustomersOverdue={() => open("overdue")}
      onOpenReturnRequests={() => open("returns")}
      onOpenSyncConflicts={() => open("conflicts")}
      onOpenDrawer={() => open("drawer")}
    />,
  );
}

describe("HomeToday", () => {
  it("shows today's four numbers and the waiting jobs", async () => {
    renderToday();
    await waitFor(() => expect(screen.getByTestId("today-to-ship-value").textContent).toBe("1"));
    await waitFor(() => expect(screen.getByTestId("today-low-stock-value").textContent).toBe("1"));
    await waitFor(() =>
      expect(screen.getByTestId("today-owed-value").textContent).toContain("300.00"),
    );
    expect(screen.getByTestId("today-sales")).toBeTruthy();
    expect((await screen.findByTestId("today-alert-returns")).textContent).toContain("2");
    expect((await screen.findByTestId("today-alert-overdue")).textContent).toContain("1");
    expect(screen.queryByTestId("today-alert-conflicts")).toBeNull();
  });

  it("opens the exact list behind each tile and alert", async () => {
    const open = vi.fn();
    renderToday({ open });
    fireEvent.click(await screen.findByTestId("today-sales"));
    fireEvent.click(await screen.findByTestId("today-to-ship"));
    fireEvent.click(await screen.findByTestId("today-low-stock"));
    fireEvent.click(await screen.findByTestId("today-owed"));
    fireEvent.click(await screen.findByTestId("today-alert-overdue"));
    fireEvent.click(await screen.findByTestId("today-alert-returns"));
    expect(open.mock.calls.map(([target]) => target)).toEqual([
      "sales-today",
      "to-ship",
      "low-stock",
      "owing",
      "overdue",
      "returns",
    ]);
  });

  it("leaves archived products out of the running-low count", async () => {
    const base = client();
    const withArchived = {
      ...base,
      listProducts: vi.fn(async () => ({
        // The only low row (1 on hand) belongs to PRODUCT_A, which is archived.
        items: [{ id: PRODUCT_A, status: "archived" }],
        pageInfo: { hasMore: false, nextCursor: null },
      })),
    } as unknown as TenantCommerceClient;
    render(
      <HomeToday
        client={withArchived}
        context={meContext(TENANT_A, { inventory: { canRead: true }, catalog: { canRead: true } })}
        adapter={null}
        refreshKey={0}
        onOpenSalesToday={() => undefined}
        onOpenOrdersToShip={() => undefined}
        onOpenLowStock={() => undefined}
        onOpenCustomersOwing={() => undefined}
        onOpenCustomersOverdue={() => undefined}
        onOpenReturnRequests={() => undefined}
        onOpenSyncConflicts={() => undefined}
        onOpenDrawer={() => undefined}
      />,
    );
    await waitFor(() => expect(withArchived.listProducts).toHaveBeenCalled());
    await waitFor(() => expect(screen.getByTestId("today-low-stock-value").textContent).toBe("0"));
  });
});

describe("cachedRead", () => {
  it("shares one request per window and drops it on invalidate or failure", async () => {
    const owner = {};
    const read = vi.fn(async () => 1);
    await Promise.all([cachedRead(owner, "k", read), cachedRead(owner, "k", read)]);
    expect(read).toHaveBeenCalledTimes(1);
    invalidateHomeSignals(owner);
    await cachedRead(owner, "k", read);
    expect(read).toHaveBeenCalledTimes(2);

    const failing = vi.fn(async () => {
      throw new Error("offline");
    });
    await expect(cachedRead(owner, "f", failing)).rejects.toThrow("offline");
    await expect(cachedRead(owner, "f", failing)).rejects.toThrow("offline");
    expect(failing).toHaveBeenCalledTimes(2);
  });
});
