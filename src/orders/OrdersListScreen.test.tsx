// @vitest-environment jsdom
import { ApiHttpError, ApiNetworkError } from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MEMBERSHIP_A,
  ORDER_A,
  ORDER_B,
  TENANT_A,
  meContext,
  orderList,
  orderListItem,
  tenant,
} from "../test-support/fixtures";
import { createMemoryTenantStorage } from "../tenant/storage";
import { OrdersListScreen, orderFilterFromParam, type OrderListFilter } from "./OrdersListScreen";

const mocks = vi.hoisted(() => ({
  getMyTenants: vi.fn(),
  getContext: vi.fn(),
  listOrders: vi.fn(),
  getOrder: vi.fn(),
  withTenant: vi.fn(),
}));

vi.mock("../auth/session-store", () => ({
  createDeviceSessionStore: () => ({
    read: async () => "test-token",
    write: async () => {},
    clear: async () => {},
  }),
}));

// The real SDK boundary is preserved: the screen reaches the SDK only through
// SessionProvider → getTenantClient(tenantId) → withTenant(tenantId).listOrders().
vi.mock("../commerce/client", () => ({
  createConfiguredCommerceClient: () => ({
    getMyTenants: mocks.getMyTenants,
    withTenant: (tenantId: string) => {
      mocks.withTenant(tenantId);
      return {
        tenantId,
        getContext: mocks.getContext,
        listOrders: mocks.listOrders,
        getOrder: mocks.getOrder,
      };
    },
  }),
}));

vi.mock("../tenant/secure-storage", () => ({
  createSecureTenantStorage: () => createMemoryTenantStorage(),
}));

import { SessionProvider, useSession } from "../session/SessionProvider";

const onOpenOrder = vi.fn();

function Harness({ initialFilter }: { initialFilter?: OrderListFilter }) {
  const { state } = useSession();
  if (state.phase !== "ready") return <span data-testid="phase">{state.phase}</span>;
  return (
    <OrdersListScreen
      tenantId={state.tenantId}
      context={state.context}
      onOpenOrder={onOpenOrder}
      onBack={() => {}}
      initialFilter={initialFilter}
    />
  );
}

function renderOrders(initialFilter?: OrderListFilter) {
  return render(
    <SessionProvider storage={createMemoryTenantStorage()}>
      <Harness initialFilter={initialFilter} />
    </SessionProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getMyTenants.mockResolvedValue([tenant(TENANT_A, "Acme", MEMBERSHIP_A)]);
  mocks.getContext.mockResolvedValue(meContext(TENANT_A));
});

afterEach(() => cleanup());

describe("OrdersListScreen", () => {
  it("filters channels client-side from one load, shows chip counts, and returns to All", async () => {
    // One load returns the full set; channel switching is client-side (no extra API calls) so counts
    // stay accurate and switching is instant.
    mocks.listOrders.mockResolvedValue(
      orderList([
        orderListItem({ id: ORDER_A, orderNumber: "ORD-1001", channel: "online" }),
        orderListItem({ id: ORDER_B, orderNumber: "POS-2", channel: "pos" }),
      ]),
    );
    renderOrders();
    await screen.findByText("ORD-1001");
    await screen.findByText("POS-2");
    expect(mocks.listOrders).toHaveBeenCalledTimes(1);
    // Chip counts reflect the full set.
    expect(screen.getByTestId("order-channel-filter-all-count").textContent).toBe("2");
    expect(screen.getByTestId("order-channel-filter-pos-count").textContent).toBe("1");
    expect(screen.getByTestId("order-channel-filter-online-count").textContent).toBe("1");

    fireEvent.click(screen.getByTestId("order-channel-filter-pos"));
    await screen.findByText("POS-2");
    expect(screen.queryByText("ORD-1001")).toBeNull();
    // No new API call — filtering is client-side.
    expect(mocks.listOrders).toHaveBeenCalledTimes(1);

    fireEvent.click(screen.getByTestId("order-channel-filter-online"));
    await screen.findByText("ORD-1001");
    expect(screen.queryByText("POS-2")).toBeNull();

    fireEvent.click(screen.getByTestId("order-channel-filter-all"));
    await screen.findByText("ORD-1001");
    await screen.findByText("POS-2");
  });

  it("searches loaded orders by order number and can clear to see all", async () => {
    mocks.listOrders.mockResolvedValue(
      orderList([
        orderListItem({ id: ORDER_A, orderNumber: "ORD-1001", channel: "online" }),
        orderListItem({ id: ORDER_B, orderNumber: "POS-2", channel: "pos" }),
      ]),
    );
    renderOrders();
    await screen.findByText("ORD-1001");
    fireEvent.change(screen.getByTestId("orders-search"), { target: { value: "pos-2" } });
    await screen.findByText("POS-2");
    expect(screen.queryByText("ORD-1001")).toBeNull();
    fireEvent.change(screen.getByTestId("orders-search"), { target: { value: "no-such-order" } });
    expect(await screen.findByText("No matches")).toBeTruthy();
    fireEvent.click(screen.getByText("Clear search"));
    await screen.findByText("ORD-1001");
  });

  it("refreshes via the header action and reloads the full set", async () => {
    mocks.listOrders.mockResolvedValue(orderList([orderListItem()]));
    renderOrders();
    await screen.findByText("ORD-1001");
    fireEvent.click(screen.getByLabelText("Refresh orders"));
    await screen.findByText("ORD-1001");
    expect(mocks.listOrders).toHaveBeenCalledTimes(2);
  });
  it("shows a skeleton loading state while orders are being fetched", async () => {
    mocks.listOrders.mockReturnValue(new Promise(() => {}));
    renderOrders();
    expect(await screen.findByTestId("orders-loading")).toBeTruthy();
  });

  it("renders a populated list scoped to the tenant, with contract fields", async () => {
    mocks.listOrders.mockResolvedValue(
      orderList([
        orderListItem({
          id: ORDER_A,
          orderNumber: "ORD-1001",
          channel: "online",
          totalMinor: 12995,
        }),
      ]),
    );
    renderOrders();

    expect(await screen.findByText("ORD-1001")).toBeTruthy();
    expect(screen.getByTestId(`order-status-${ORDER_A}`).textContent).toBe("Placed");
    expect(screen.getByTestId(`order-channel-badge-${ORDER_A}`).textContent).toBe("Online");
    expect(screen.getByText("USD 129.95")).toBeTruthy();
    expect(screen.queryByText("Back")).toBeNull();
    expect(screen.getByLabelText("Refresh orders").textContent).toBe("");
    expect(mocks.withTenant).toHaveBeenCalledWith(TENANT_A);
    expect(mocks.listOrders).toHaveBeenCalledTimes(1);
  });

  it("shows an explicit empty state (not an error) when there are zero orders", async () => {
    mocks.listOrders.mockResolvedValue(orderList([]));
    renderOrders();
    expect(await screen.findByText(/No orders yet/)).toBeTruthy();
    fireEvent.click(screen.getByText("Refresh orders"));
    expect(mocks.listOrders).toHaveBeenCalledTimes(2);
  });

  it("follows the cursor and presents the full list, not just page one", async () => {
    mocks.listOrders
      .mockResolvedValueOnce(
        orderList([orderListItem({ id: ORDER_A, orderNumber: "ORD-1001" })], {
          hasMore: true,
          nextCursor: "cursor-1",
        }),
      )
      .mockResolvedValueOnce(
        orderList([orderListItem({ id: ORDER_B, orderNumber: "ORD-1002" })], {
          hasMore: false,
          nextCursor: null,
        }),
      );
    renderOrders();

    expect(await screen.findByText("ORD-1001")).toBeTruthy();
    expect(await screen.findByText("ORD-1002")).toBeTruthy();
    expect(mocks.listOrders).toHaveBeenCalledTimes(2);
    expect(mocks.listOrders.mock.calls[1][0]).toEqual({ cursor: "cursor-1" });
  });

  it("surfaces a classified network error with a retry, and retries on tap", async () => {
    mocks.listOrders
      .mockRejectedValueOnce(new ApiNetworkError("down"))
      .mockResolvedValueOnce(orderList([orderListItem({ orderNumber: "ORD-1001" })]));
    renderOrders();

    expect(await screen.findByText("No connection")).toBeTruthy();
    fireEvent.click(screen.getByText("Try again"));

    expect(await screen.findByText("ORD-1001")).toBeTruthy();
    expect(mocks.listOrders).toHaveBeenCalledTimes(2);
  });

  it("does NOT turn a 403 into an empty list — it shows access denied", async () => {
    mocks.listOrders.mockRejectedValue(new ApiHttpError("no", 403, "FORBIDDEN", null));
    renderOrders();

    expect(await screen.findByText("Not available for your account")).toBeTruthy();
    expect(screen.queryByText(/No orders yet/)).toBeNull();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("shows a no-access message and never calls the API without orders.read", async () => {
    mocks.getContext.mockResolvedValue(
      meContext(TENANT_A, {
        orders: { canRead: false, tenantWide: false, brands: [], branches: [] },
      }),
    );
    renderOrders();

    expect(await screen.findByText(/do not have read access to orders/)).toBeTruthy();
    expect(mocks.listOrders).not.toHaveBeenCalled();
  });

  it("navigates to detail with the real order id when a row is tapped", async () => {
    mocks.listOrders.mockResolvedValue(orderList([orderListItem({ id: ORDER_A })]));
    renderOrders();

    fireEvent.click(await screen.findByTestId(`order-row-${ORDER_A}`));
    expect(onOpenOrder).toHaveBeenCalledWith(ORDER_A);
  });

  it("does not refetch on an ordinary rerender", async () => {
    mocks.listOrders.mockResolvedValue(orderList([orderListItem({ orderNumber: "ORD-1001" })]));
    const tree = (
      <SessionProvider storage={createMemoryTenantStorage()}>
        <Harness />
      </SessionProvider>
    );
    const { rerender } = render(tree);

    await screen.findByText("ORD-1001");
    expect(mocks.listOrders).toHaveBeenCalledTimes(1);

    rerender(tree);
    await screen.findByText("ORD-1001");
    expect(mocks.listOrders).toHaveBeenCalledTimes(1);
  });

  it("does not auto-retry after a failure settles", async () => {
    mocks.listOrders.mockRejectedValue(new ApiNetworkError("down"));
    renderOrders();

    await screen.findByText("No connection");
    expect(mocks.listOrders).toHaveBeenCalledTimes(1);
  });

  it("exposes no order-mutation actions on the read surface", async () => {
    mocks.listOrders.mockResolvedValue(orderList([orderListItem({ orderNumber: "ORD-1001" })]));
    renderOrders();
    await screen.findByText("ORD-1001");
    expect(
      // "To ship" is a list filter, not an action, so only a bare "Ship" button would count.
      screen.queryByText(/cancel order|^ship$|pack|pick|refund|return|edit|create|save/i),
    ).toBeNull();
  });

  it("opens on the Home To-ship list: unshipped website orders, oldest first, with totals", async () => {
    mocks.listOrders.mockResolvedValue(
      orderList([
        orderListItem({
          id: "o-new",
          orderNumber: "2003",
          fulfillmentStatus: "unfulfilled",
          placedAt: "2026-09-05T10:00:00.000Z",
        }),
        orderListItem({
          id: "o-old",
          orderNumber: "2001",
          fulfillmentStatus: "partially_fulfilled",
          placedAt: "2026-09-01T10:00:00.000Z",
        }),
        orderListItem({ id: "o-done", orderNumber: "2002", fulfillmentStatus: "fulfilled" }),
        orderListItem({ id: "o-pos", orderNumber: "1001", channel: "pos" }),
      ]),
    );
    renderOrders("toShip");
    await screen.findByText("2001");
    const rows = screen.getAllByTestId(/^order-row-/).map((row) => row.getAttribute("data-testid"));
    expect(rows).toEqual(["order-row-o-old", "order-row-o-new"]);
    expect(screen.getByTestId("order-channel-filter-toShip-count").textContent).toBe("2");
    expect(screen.getByTestId("orders-summary-toShip").textContent).toContain("USD 259.90");
    fireEvent.click(screen.getByTestId("order-channel-filter-all"));
    expect(await screen.findByText("1001")).toBeTruthy();
  });

  it("opens on today's sales without cancelled orders", async () => {
    const now = new Date();
    const today = new Date(now.getFullYear(), now.getMonth(), now.getDate(), 0, 30).toISOString();
    mocks.listOrders.mockResolvedValue(
      orderList([
        orderListItem({ id: "o-today", orderNumber: "1005", channel: "pos", placedAt: today }),
        orderListItem({
          id: "o-cancel",
          orderNumber: "1006",
          status: "cancelled",
          placedAt: today,
        }),
        orderListItem({ id: "o-old", orderNumber: "1001", placedAt: "2026-01-01T10:00:00.000Z" }),
      ]),
    );
    renderOrders("today");
    await screen.findByText("1005");
    expect(screen.queryByText("1006")).toBeNull();
    expect(screen.queryByText("1001")).toBeNull();
    expect(screen.getByTestId("orders-summary-today").textContent).toContain("USD 129.95");
  });

  it("maps route views onto list filters", () => {
    expect(orderFilterFromParam("to-ship")).toBe("toShip");
    expect(orderFilterFromParam("today")).toBe("today");
    expect(orderFilterFromParam(["online"])).toBe("online");
    expect(orderFilterFromParam("nonsense")).toBe("all");
    expect(orderFilterFromParam(undefined)).toBe("all");
  });
});
