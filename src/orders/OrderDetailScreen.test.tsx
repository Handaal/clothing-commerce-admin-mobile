// @vitest-environment jsdom
import { ApiContractError, ApiHttpError, ApiNetworkError } from "@shifted/clothing-commerce-sdk";
import type { OrderDetailResponse } from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  MEMBERSHIP_A,
  ORDER_A,
  ORDER_B,
  TENANT_A,
  meContext,
  orderDetail,
  orderCommerce,
  orderReturnSummary,
  returnDetail,
  returnHistory,
  tenant,
} from "../test-support/fixtures";
import { createMemoryTenantStorage } from "../tenant/storage";
vi.mock("expo-crypto", () => ({ randomUUID: () => "unused" }));

import { OrderDetailScreen } from "./OrderDetailScreen";

const mocks = vi.hoisted(() => ({
  getMyTenants: vi.fn(),
  getContext: vi.fn(),
  listOrders: vi.fn(),
  getOrder: vi.fn(),
  listReturns: vi.fn(),
  fulfillOrder: vi.fn(),
  cancelOrder: vi.fn(),
  collectOrderPayment: vi.fn(),
  listReturnRequests: vi.fn(),
  updateReturnRequestStatus: vi.fn(),
  withTenant: vi.fn(),
}));

vi.mock("../auth/session-store", () => ({
  createDeviceSessionStore: () => ({
    read: async () => "test-token",
    write: async () => {},
    clear: async () => {},
  }),
}));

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
        listReturns: mocks.listReturns,
        fulfillOrder: mocks.fulfillOrder,
        cancelOrder: mocks.cancelOrder,
        collectOrderPayment: mocks.collectOrderPayment,
        listReturnRequests: mocks.listReturnRequests,
        updateReturnRequestStatus: mocks.updateReturnRequestStatus,
      };
    },
  }),
}));

vi.mock("../tenant/secure-storage", () => ({
  createSecureTenantStorage: () => createMemoryTenantStorage(),
}));

import { SessionProvider, useSession } from "../session/SessionProvider";

const onBack = vi.fn();

function Harness({ orderId }: { orderId: string }) {
  const { state } = useSession();
  if (state.phase !== "ready") return <span data-testid="phase">{state.phase}</span>;
  return <OrderDetailScreen tenantId={state.tenantId} orderId={orderId} onBack={onBack} />;
}

function renderDetail(orderId = ORDER_A, storage = createMemoryTenantStorage()) {
  return render(
    <SessionProvider storage={storage}>
      <Harness orderId={orderId} />
    </SessionProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getMyTenants.mockResolvedValue([tenant(TENANT_A, "Acme", MEMBERSHIP_A)]);
  mocks.getContext.mockResolvedValue(meContext(TENANT_A));
  mocks.listReturnRequests.mockResolvedValue({ requests: [], awaitingDecision: 0 });
  // Default: no returns recorded. Individual tests override to exercise history/summary.
  mocks.listReturns.mockResolvedValue(returnHistory([]));
});

afterEach(() => cleanup());

const paymentLabels = {
  pending: "Not collected yet",
  authorized: "Authorized",
  captured: "Collected",
  failed: "Failed",
  cancelled: "Cancelled",
  refunded: "Refunded",
} as const;

describe("OrderDetailScreen", () => {
  it("offers fulfil on an online order when the account may fulfil, and shows the updated order", async () => {
    mocks.getContext.mockResolvedValue(
      meContext(TENANT_A, { orders: { canFulfill: true, canCancel: true } }),
    );
    mocks.getOrder.mockResolvedValue(orderDetail({ commerce: orderCommerce() }));
    const shipped = orderDetail({ commerce: orderCommerce() });
    mocks.fulfillOrder.mockResolvedValue({
      ...shipped,
      fulfillmentProgress: {
        status: "fulfilled",
        lines: shipped.fulfillmentProgress.lines.map((line) => ({
          ...line,
          fulfilledQuantity: line.orderedQuantity,
          status: "fulfilled" as const,
        })),
      },
    });
    renderDetail();
    // Line 1 is fully shipped; only line 2 (1 left) is offered. Something shipped, so no cancel.
    expect(await screen.findByTestId("order-ship-2")).toBeTruthy();
    expect(screen.queryByTestId("order-ship-1")).toBeNull();
    expect(screen.queryByTestId("order-cancel")).toBeNull();
    fireEvent.click(screen.getByTestId("order-fulfil"));
    fireEvent.click(screen.getByTestId("order-fulfil-dialog-confirm"));
    await waitFor(() => expect(mocks.fulfillOrder).toHaveBeenCalledTimes(1));
    expect(mocks.fulfillOrder).toHaveBeenCalledWith(
      expect.objectContaining({ orderId: ORDER_A, lines: [{ lineNumber: 2, quantity: 1 }] }),
    );
    expect((await screen.findByTestId("order-fulfillment-status")).textContent).toBe("Fulfilled");
    // Fully shipped but the cash-on-delivery payment is still open: record the delivery next.
    expect(await screen.findByTestId("order-collect")).toBeTruthy();
    expect(screen.queryByTestId("order-fulfil")).toBeNull();
  });

  it("shows checkout snapshots, pending COD and partial consumption without inventing completion", async () => {
    mocks.getOrder.mockResolvedValue(orderDetail({ commerce: orderCommerce() }));
    renderDetail();
    expect(await screen.findByText("Checkout Guest")).toBeTruthy();
    for (const value of [
      "guest@example.com",
      "+201001234567",
      "Checkout Recipient",
      "+201009876543",
      "10 Example Street",
      "Apartment 2",
      "Cairo",
      "Cairo Governorate",
      "11511",
      "EG",
      "Call on arrival",
    ]) {
      expect(screen.getByText(value)).toBeTruthy();
    }
    expect(screen.getByTestId("order-payment-status").textContent).toBe("Not collected yet");
    expect(screen.getByText("Cash on delivery")).toBeTruthy();
    // Stock reservations are operational detail, folded under "More details".
    expect(screen.queryByTestId("order-reservation-0")).toBeNull();
    fireEvent.click(screen.getByTestId("order-more-details"));
    expect(screen.getByTestId("order-reservation-0").textContent).toBe("Stock reserved");
    expect(screen.getByTestId("order-fulfillment-status").textContent).toBe("Partially fulfilled");
    expect(screen.queryByRole("button", { name: /capture|refund|edit|fulfill/i })).toBeNull();
  });

  it.each(["pending", "authorized", "captured", "failed", "cancelled", "refunded"] as const)(
    "renders the API payment state %s without deriving it from fulfillment",
    async (status) => {
      mocks.getOrder.mockResolvedValue(
        orderDetail({
          commerce: orderCommerce({
            payment: {
              method: "electronic",
              status,
              provider: "Example provider",
              amountMinor: 5000,
              currency: "EUR",
            },
          }),
        }),
      );
      renderDetail();
      expect((await screen.findByTestId("order-payment-status")).textContent).toBe(
        paymentLabels[status],
      );
      expect(screen.getByText("Electronic")).toBeTruthy();
      expect(screen.getByText("EUR 50.00")).toBeTruthy();
    },
  );

  it.each([
    ["active", "Stock reserved"],
    ["consumed", "Consumed / fulfilled"],
    ["released", "Released"],
    ["expired", "Expired — needs attention"],
  ] as const)(
    "renders server reservation state %s without local expiry calculations",
    async (status, label) => {
      const reservation = orderCommerce().reservations[0];
      mocks.getOrder.mockResolvedValue(
        orderDetail({
          commerce: orderCommerce({
            reservations: [{ ...reservation, status, expiresAt: "2020-01-01T00:00:00.000Z" }],
          }),
        }),
      );
      renderDetail();
      fireEvent.click(await screen.findByTestId("order-more-details"));
      expect((await screen.findByTestId("order-reservation-0")).textContent).toBe(label);
      // The server expiry is shown as a readable date, not an ISO string.
      expect(screen.getByText(/^1 Jan 2020, \d{2}:\d{2}$/)).toBeTruthy();
    },
  );

  it.each([
    undefined,
    orderCommerce({ customer: null, delivery: null, payment: null, reservations: [] }),
  ])("handles absent commerce fields without inventing facts", async (commerce) => {
    mocks.getOrder.mockResolvedValue(orderDetail({ commerce }));
    renderDetail();
    expect(
      await screen.findByText("Customer snapshot is not available for this order."),
    ).toBeTruthy();
    expect(screen.getByText("Delivery snapshot is not available for this order.")).toBeTruthy();
    expect(screen.getByText("Payment information is not available for this order.")).toBeTruthy();
    fireEvent.click(screen.getByTestId("order-more-details"));
    expect(
      screen.getByText("No stock commitment information supplied for this order."),
    ).toBeTruthy();
    expect(screen.queryByTestId("order-payment-status")).toBeNull();
  });

  it("preserves POS detail with captured cash and no checkout snapshots", async () => {
    mocks.getOrder.mockResolvedValue(
      orderDetail({
        header: { ...orderDetail().header, channel: "pos" },
        commerce: orderCommerce({
          customer: null,
          delivery: null,
          reservations: [],
          payment: {
            method: "cash",
            provider: null,
            status: "captured",
            amountMinor: 12995,
            currency: "USD",
          },
        }),
      }),
    );
    renderDetail();
    expect(await screen.findByText("POS")).toBeTruthy();
    expect(screen.getByText("Cash")).toBeTruthy();
    expect(screen.getByTestId("order-payment-status").textContent).toBe("Collected");
    expect(screen.getByText("3 / 3 fulfilled")).toBeTruthy();
  });

  it("refreshes operational state and removes stale detail when the refresh fails", async () => {
    mocks.getOrder
      .mockResolvedValueOnce(orderDetail({ commerce: orderCommerce() }))
      .mockResolvedValueOnce(
        orderDetail({ commerce: orderCommerce({ payment: null, reservations: [] }) }),
      )
      .mockRejectedValueOnce(new ApiNetworkError("offline"));
    renderDetail();
    await screen.findByTestId("order-payment-status");
    fireEvent.click(screen.getByTestId("order-refresh"));
    await screen.findByText("Payment information is not available for this order.");
    expect(screen.queryByTestId("order-payment-status")).toBeNull();
    fireEvent.click(screen.getByTestId("order-refresh"));
    await screen.findByText("No connection");
    expect(screen.queryByText("Checkout Guest")).toBeNull();
  });

  it("distinguishes unsupported response data from a network failure", async () => {
    mocks.getOrder.mockRejectedValue(new ApiContractError("unsupported response"));
    renderDetail();
    expect(await screen.findByText("Something went wrong")).toBeTruthy();
    expect(screen.getByText("Try again")).toBeTruthy();
  });
  it("shows a loading state while the order is being fetched", async () => {
    mocks.getOrder.mockReturnValue(new Promise(() => {}));
    renderDetail();
    expect(await screen.findByText("Loading order…")).toBeTruthy();
  });

  it("renders order summary, lines, totals and fulfillment on success", async () => {
    mocks.getOrder.mockResolvedValue(orderDetail());
    renderDetail();

    // Summary
    expect(await screen.findByText("ORD-1001")).toBeTruthy();
    expect(screen.getByTestId("order-detail-status").textContent).toBe("Placed");
    expect(screen.getByText("Online")).toBeTruthy();
    expect(screen.getByText("USD 129.95")).toBeTruthy();

    // Lines (two lines, both "Linen Shirt")
    expect(screen.getAllByText("Linen Shirt")).toHaveLength(2);
    expect(screen.getByText("LS-001-M")).toBeTruthy();
    expect(screen.getByText("LS-001-L")).toBeTruthy();
    // Both lines share the same unit price; the two line totals are distinct.
    expect(screen.getAllByText("USD 25.99")).toHaveLength(2);
    expect(screen.getByText("USD 77.97")).toBeTruthy();
    expect(screen.getByText("USD 51.98")).toBeTruthy();

    // Fulfillment: one full line, one partial, overall partial
    expect(screen.getByText("3 / 3 fulfilled")).toBeTruthy();
    expect(screen.getByText("1 / 2 fulfilled")).toBeTruthy();
    expect(screen.getByTestId("order-fulfillment-status").textContent).toBe("Partially fulfilled");

    expect(mocks.withTenant).toHaveBeenCalledWith(TENANT_A);
    expect(mocks.getOrder).toHaveBeenCalledWith(ORDER_A);
  });

  it("does not falsely mark a partially fulfilled order as complete", async () => {
    mocks.getOrder.mockResolvedValue(orderDetail());
    renderDetail();
    await screen.findByText("ORD-1001");
    expect(screen.getByTestId("order-fulfillment-status").textContent).not.toBe("Fulfilled");
  });

  it("shows a not-found state for a 404 (no retry, back available)", async () => {
    mocks.getOrder.mockRejectedValue(new ApiHttpError("gone", 404, "NOT_FOUND", null));
    renderDetail();

    expect(await screen.findByText("Not found")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("shows an access-denied state for a 403 (no retry)", async () => {
    mocks.getOrder.mockRejectedValue(new ApiHttpError("no", 403, "FORBIDDEN", null));
    renderDetail();

    expect(await screen.findByText("Not available for your account")).toBeTruthy();
    expect(screen.queryByText("Try again")).toBeNull();
  });

  it("surfaces a network error with a retry, and retries on tap", async () => {
    mocks.getOrder
      .mockRejectedValueOnce(new ApiNetworkError("down"))
      .mockResolvedValueOnce(orderDetail());
    renderDetail();

    fireEvent.click(await screen.findByText("Try again"));

    expect(await screen.findByText("ORD-1001")).toBeTruthy();
    expect(mocks.getOrder).toHaveBeenCalledTimes(2);
  });

  it("invokes onBack when the back control is tapped", async () => {
    mocks.getOrder.mockResolvedValue(orderDetail());
    renderDetail();
    await screen.findByText("ORD-1001");

    fireEvent.click(screen.getByLabelText("Back"));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it("exposes no order-mutation actions on the read surface", async () => {
    mocks.getOrder.mockResolvedValue(orderDetail());
    renderDetail();
    await screen.findByText("ORD-1001");
    // Action verbs only — "fulfilled" quantity labels are legitimate read-only content.
    expect(
      screen.queryByText(/^(cancel order|ship|pack|pick|refund|return|edit|save|create)$/i),
    ).toBeNull();
  });

  it("shows returned quantities, the refund summary and return history", async () => {
    mocks.getOrder.mockResolvedValue(orderDetail({ returns: orderReturnSummary() }));
    mocks.listReturns.mockResolvedValue(returnHistory([returnDetail()]));
    renderDetail();

    await screen.findByText("ORD-1001");
    // Per-line returned quantity from the order projection.
    expect(screen.getByText("Returned")).toBeTruthy();
    // Refund summary: pending vs refunded split, never conflated.
    expect(screen.getByText("Returns & refunds")).toBeTruthy();
    expect(screen.getByText("USD 0.00")).toBeTruthy();
    // Return history row (loaded asynchronously): channel, exact refund state and disposition.
    await screen.findByTestId("return-row-0");
    expect(screen.getByTestId("return-refund-status-0").textContent).toBe("Refund succeeded");
    expect(screen.getByText("POS")).toBeTruthy();
    expect(screen.getByText("Restocked")).toBeTruthy();
    expect(mocks.listReturns).toHaveBeenCalledWith(ORDER_A, {});
  });

  it("keeps a pending refund from reading as settled", async () => {
    mocks.getOrder.mockResolvedValue(
      orderDetail({ returns: orderReturnSummary({ pendingRefundMinor: 2599, refundedMinor: 0 }) }),
    );
    mocks.listReturns.mockResolvedValue(
      returnHistory([
        returnDetail({
          refund: { ...returnDetail().refund, status: "pending", settledAt: null },
        }),
      ]),
    );
    renderDetail();

    await screen.findByText("ORD-1001");
    await screen.findByTestId("return-refund-status-0");
    expect(screen.getByTestId("return-refund-status-0").textContent).toBe("Refund pending");
    expect(screen.queryByText("Refund succeeded")).toBeNull();
  });

  it("surfaces a return-scope denial distinctly without breaking the order body", async () => {
    mocks.getOrder.mockResolvedValue(orderDetail());
    mocks.listReturns.mockRejectedValue(new ApiHttpError("no", 403, "FORBIDDEN", null));
    renderDetail();

    // Order body still renders; only the returns section reports the denial.
    expect(await screen.findByText("ORD-1001")).toBeTruthy();
    expect(await screen.findByText("You do not have access to this order's returns.")).toBeTruthy();
  });

  it("shows an empty return history without fabricating returns", async () => {
    mocks.getOrder.mockResolvedValue(orderDetail());
    renderDetail();
    await screen.findByText("ORD-1001");
    expect(
      await screen.findByText("No returns have been recorded against this order."),
    ).toBeTruthy();
    expect(screen.queryByTestId("return-row-0")).toBeNull();
  });

  it("when orderId changes, a slow previous-order response cannot overwrite the new order", async () => {
    // Order A never resolves during the test; Order B resolves immediately.
    let resolveA: ((value: OrderDetailResponse) => void) | undefined;
    mocks.getOrder.mockImplementation((id: string) => {
      if (id === ORDER_A) {
        return new Promise<OrderDetailResponse>((resolve) => {
          resolveA = resolve;
        });
      }
      return Promise.resolve(
        orderDetail({ header: { ...orderDetail().header, id: ORDER_B, orderNumber: "ORD-2002" } }),
      );
    });

    const storage = createMemoryTenantStorage();
    const tree = (id: string) => (
      <SessionProvider storage={storage}>
        <Harness orderId={id} />
      </SessionProvider>
    );
    const { rerender } = render(tree(ORDER_A));

    // A is in flight → loading.
    await screen.findByText("Loading order…");

    // Navigate to B (same provider instance) → B settles.
    rerender(tree(ORDER_B));
    expect(await screen.findByText("ORD-2002")).toBeTruthy();

    // A's late resolution must be ignored — B stays the final state.
    resolveA?.(
      orderDetail({ header: { ...orderDetail().header, id: ORDER_A, orderNumber: "ORD-1001" } }),
    );
    await Promise.resolve();
    expect(screen.queryByText("ORD-1001")).toBeNull();
    expect(screen.getByText("ORD-2002")).toBeTruthy();
  });

  it("names card, InstaPay and wallet payments of a shop sale", async () => {
    for (const [method, label] of [
      ["card", "Card"],
      ["instapay", "Instapay"],
      ["wallet", "Wallet"],
    ] as const) {
      const payment = { ...orderCommerce().payment!, method, status: "captured" as const };
      mocks.getOrder.mockResolvedValue(orderDetail({ commerce: orderCommerce({ payment }) }));
      render(
        <SessionProvider storage={createMemoryTenantStorage(TENANT_A)}>
          <Harness orderId={ORDER_A} />
        </SessionProvider>,
      );
      expect(await screen.findByText(label)).toBeTruthy();
      cleanup();
    }
  });
});
