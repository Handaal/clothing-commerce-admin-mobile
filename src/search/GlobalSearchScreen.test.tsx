// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "../i18n";
import {
  TENANT_A,
  meContext,
  orderList,
  orderListItem,
  inventoryItem,
  productList,
  productListItem,
} from "../test-support/fixtures";
import { matchDestinations, searchDestinations } from "./destinations";
import {
  GlobalSearchScreen,
  codeMatchScore,
  matchVariantCodes,
  matchesAny,
  matchesOrder,
  matchesProduct,
  normalizeSearch,
  toVariantCodes,
} from "./GlobalSearchScreen";

beforeEach(() => setLocale("en"));
afterEach(() => cleanup());

describe("search matching", () => {
  const order = orderListItem({
    orderNumber: "2003",
    customerName: "Ahmed Ali",
    customerPhone: "+20 101 234 5678",
  });

  it("finds orders by number, customer name or the phone's digits", () => {
    expect(matchesOrder(order, "#2003")).toBe(true);
    expect(matchesOrder(order, "ahmed")).toBe(true);
    expect(matchesOrder(order, "0101 234")).toBe(true);
    expect(matchesOrder(order, "99")).toBe(false);
    expect(matchesOrder(order, "  ")).toBe(false);
  });

  it("finds products by name or style code", () => {
    const product = productListItem("p1", "Linen Shirt", { styleCode: "LS-01" });
    expect(matchesProduct(product, "linen")).toBe(true);
    expect(matchesProduct(product, "ls-0")).toBe(true);
    expect(matchesProduct(product, "denim")).toBe(false);
  });

  it("matches any text field, and phones only from four digits", () => {
    expect(matchesAny("acme", ["Acme Textiles"])).toBe(true);
    expect(matchesAny("1234", [], ["+20 100 123 4567"])).toBe(true);
    expect(matchesAny("123", [], ["+20 100 123 4567"])).toBe(false);
    expect(matchesAny("zz", [null, undefined])).toBe(false);
  });

  it("finds pages by their English or Arabic name, whatever the app language", () => {
    const pages = searchDestinations(meContext(TENANT_A));
    expect(matchDestinations(pages, "custom").map((page) => page.href)).toContain("/customers");
    expect(matchDestinations(pages, "العملاء").map((page) => page.href)).toContain("/customers");
    expect(matchDestinations(pages, "   ")).toEqual([]);
  });

  it("finds variants by SKU or barcode, whole codes first, stock summed per variant", () => {
    const variants = toVariantCodes([
      inventoryItem({ variantId: "v1", sku: "LS-001-M", barcode: "6221234567890", onHand: 2 }),
      inventoryItem({
        variantId: "v1",
        sku: "LS-001-M",
        barcode: "6221234567890",
        onHand: 3,
        inventoryLocationId: "loc-2",
      }),
      inventoryItem({ variantId: "v2", sku: "LS-001", barcode: null, onHand: 1 }),
    ]);
    expect(variants).toHaveLength(2);
    expect(variants.find((v) => v.variantId === "v1")?.onHand).toBe(5);
    expect(codeMatchScore(variants[0]!, "6221234567890")).toBe(2);
    expect(codeMatchScore(variants[0]!, "4567")).toBe(1);
    expect(codeMatchScore(variants[0]!, "45")).toBe(0);
    expect(codeMatchScore(variants[0]!, "ls-001-m")).toBe(2);
    expect(matchVariantCodes(variants, "LS-001").map((v) => v.variantId)).toEqual(["v2", "v1"]);
  });

  it("normalizes text and keeps phone digits", () => {
    expect(normalizeSearch(" 010-12 ")).toEqual({ text: "010-12", digits: "01012" });
  });
});

describe("GlobalSearchScreen", () => {
  it("groups results and opens the record", async () => {
    const onOpen = vi.fn();
    const client = {
      listOrders: vi.fn(async () =>
        orderList([orderListItem({ id: "o1", orderNumber: "2003", customerName: "Linen Lover" })]),
      ),
      listProducts: vi.fn(async () => productList([productListItem("p1", "Linen Shirt")])),
      listCustomers: vi.fn(async () => ({
        items: [],
        pageInfo: { hasMore: false, nextCursor: null },
      })),
    } as unknown as TenantCommerceClient;
    render(
      <GlobalSearchScreen
        client={client}
        context={meContext(TENANT_A)}
        onOpen={onOpen}
        onBack={() => undefined}
      />,
    );
    fireEvent.change(screen.getByTestId("global-search"), { target: { value: "linen" } });
    expect(await screen.findByTestId("search-product-p1")).toBeTruthy();
    fireEvent.click(await screen.findByTestId("search-order-o1"));
    expect(onOpen).toHaveBeenCalledWith("/orders/o1");
  });
});
