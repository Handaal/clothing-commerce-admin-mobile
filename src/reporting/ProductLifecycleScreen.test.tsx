// @vitest-environment jsdom
import type {
  ProductLifecycleListResponse,
  ProductLifecycleResponse,
} from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import {
  ProductLifecycleDetailScreen,
  ProductLifecycleListScreen,
  type LifecycleClient,
} from "./ProductLifecycleScreen";

afterEach(() => cleanup());
const back = () => undefined;

const PRODUCT = "11111111-1111-4111-8111-111111111111";
const SIZE_M = "22222222-2222-4222-8222-222222222222";
const SIZE_L = "33333333-3333-4333-8333-333333333333";

const list: ProductLifecycleListResponse = {
  items: [
    {
      productId: PRODUCT,
      name: "Linen shirt",
      styleCode: "LS-01",
      brandName: "Zee",
      archived: false,
      createdAt: "2026-12-01T09:00:00.000Z",
      variantCount: 2,
      onHandQuantity: 8,
      unitsSold: 3,
      lastSoldAt: "2026-12-04T12:00:00.000Z",
      lastActivityAt: "2026-12-05T10:00:00.000Z",
    },
  ],
  pageInfo: { hasMore: false, nextCursor: null },
};

const detail: ProductLifecycleResponse = {
  product: {
    productId: PRODUCT,
    name: "Linen shirt",
    styleCode: "LS-01",
    brandName: "Zee",
    categoryNames: ["Shirts"],
    archived: false,
    archivedAt: null,
    archiveReason: null,
    onWebsite: true,
    publishedAt: "2026-12-02T09:00:00.000Z",
    createdAt: "2026-12-01T09:00:00.000Z",
  },
  variants: [
    {
      variantId: SIZE_M,
      label: "M",
      sku: "LS-01-M",
      archived: false,
      priceMinor: 50000,
      currency: "EGP",
      unitCostMinor: 20000,
      onHandQuantity: 5,
      unitsSold: 2,
      createdAt: "2026-12-01T09:00:00.000Z",
    },
    {
      variantId: SIZE_L,
      label: "L",
      sku: "LS-01-L",
      archived: false,
      priceMinor: 50000,
      currency: "EGP",
      unitCostMinor: null,
      onHandQuantity: 3,
      unitsSold: 1,
      createdAt: "2026-12-01T09:00:00.000Z",
    },
  ],
  summary: {
    onHandQuantity: 8,
    unitsReceived: 12,
    unitsSold: 3,
    unitsReturned: 1,
    firstSoldAt: "2026-12-03T12:00:00.000Z",
    lastSoldAt: "2026-12-04T12:00:00.000Z",
    lastReceivedAt: "2026-12-01T10:00:00.000Z",
    salesByCurrency: [
      {
        currency: "EGP",
        orderCount: 2,
        unitsSold: 3,
        netSalesMinor: 145000,
        estimatedProfitMinor: 60000,
        unitsWithoutCost: 1,
      },
    ],
  },
  events: [
    {
      kind: "returned",
      at: "2026-12-05T10:00:00.000Z",
      variantId: SIZE_M,
      variantLabel: "M",
      quantity: 1,
      amountMinor: 50000,
      currency: "EGP",
      orderNumber: "101",
      channel: "pos",
      actorName: "Mona",
      reason: "Too small",
      restocked: true,
      toLocation: "Main shop",
    },
    {
      kind: "sold",
      at: "2026-12-04T12:00:00.000Z",
      variantId: SIZE_L,
      variantLabel: "L",
      quantity: 1,
      unitPriceMinor: 50000,
      amountMinor: 45000,
      currency: "EGP",
      orderNumber: "102",
      channel: "pos",
      actorName: "Ahmed",
      customerName: "Sara",
      cancelledLater: false,
    },
    {
      kind: "stock_received",
      at: "2026-12-01T10:00:00.000Z",
      variantId: SIZE_M,
      variantLabel: "M",
      quantity: 6,
      supplierName: "Cairo Textiles",
      reference: "INV-9",
      unitCostMinor: 20000,
      currency: "EGP",
      actorName: "Sherif",
      toLocation: "Main shop",
    },
    { kind: "product_created", at: "2026-12-01T09:00:00.000Z" },
  ],
  eventCount: 4,
  truncated: false,
};

function fakeClient(): LifecycleClient & {
  listProductLifecycle: ReturnType<typeof vi.fn>;
  getProductLifecycle: ReturnType<typeof vi.fn>;
} {
  return {
    listProductLifecycle: vi.fn(async () => list),
    getProductLifecycle: vi.fn(async () => detail),
  };
}

describe("Product lifecycle (حركة المنتج)", () => {
  it("lists every item and opens the one tapped", async () => {
    const client = fakeClient();
    const onOpen = vi.fn();
    render(<ProductLifecycleListScreen client={client} canRead onOpen={onOpen} onBack={back} />);
    fireEvent.click(await screen.findByTestId(`lifecycle-item-${PRODUCT}`));
    expect(onOpen).toHaveBeenCalledWith(PRODUCT);
    expect(client.listProductLifecycle).toHaveBeenCalledWith({ status: "active", limit: 50 });
    expect(screen.getByText("8 in stock")).toBeTruthy();

    fireEvent.click(screen.getByTestId("lifecycle-status-archived"));
    await waitFor(() =>
      expect(client.listProductLifecycle).toHaveBeenLastCalledWith({
        status: "archived",
        limit: 50,
      }),
    );
  });

  it("tells the item's story: who sold it, when, received stock and returns, with filters", async () => {
    const client = fakeClient();
    render(
      <ProductLifecycleDetailScreen client={client} canRead productId={PRODUCT} onBack={back} />,
    );
    expect(await screen.findByText("By Ahmed · Order 102")).toBeTruthy();
    expect(client.getProductLifecycle).toHaveBeenCalledWith(PRODUCT, { limit: 1000 });
    expect(screen.getByText("Customer: Sara")).toBeTruthy();
    expect(screen.getByText("Received 6 pcs")).toBeTruthy();
    expect(screen.getByText("Supplier: Cairo Textiles")).toBeTruthy();
    expect(screen.getByText("Reason: Too small")).toBeTruthy();
    expect(screen.getByText("Added to the shop's items")).toBeTruthy();

    fireEvent.click(screen.getByTestId("lifecycle-group-stock"));
    expect(screen.getByText("Received 6 pcs")).toBeTruthy();
    expect(screen.queryByText("Customer: Sara")).toBeNull();

    fireEvent.click(screen.getByTestId("lifecycle-group-all"));
    fireEvent.click(screen.getByTestId(`lifecycle-size-${SIZE_L}`));
    expect(screen.getByText("Customer: Sara")).toBeTruthy();
    expect(screen.queryByText("Received 6 pcs")).toBeNull();
  });

  it("explains when reports are not allowed", () => {
    render(
      <ProductLifecycleListScreen client={null} canRead={false} onOpen={back} onBack={back} />,
    );
    expect(screen.getAllByText("Product lifecycle").length).toBeGreaterThan(0);
  });
});
