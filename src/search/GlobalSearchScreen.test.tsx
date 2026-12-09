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
  productList,
  productListItem,
} from "../test-support/fixtures";
import {
  GlobalSearchScreen,
  matchesOrder,
  matchesProduct,
  normalizeSearch,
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

  it("normalizes text and keeps phone digits", () => {
    expect(normalizeSearch(" 010-12 ")).toEqual({ text: "010-12", digits: "01012" });
  });
});

describe("GlobalSearchScreen", () => {
  it("groups results and opens the record", async () => {
    const onOpenOrder = vi.fn();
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
        onOpenOrder={onOpenOrder}
        onOpenProduct={() => undefined}
        onOpenCustomer={() => undefined}
        onBack={() => undefined}
      />,
    );
    fireEvent.change(screen.getByTestId("global-search"), { target: { value: "linen" } });
    expect(await screen.findByTestId("search-product-p1")).toBeTruthy();
    fireEvent.click(await screen.findByTestId("search-order-o1"));
    expect(onOpenOrder).toHaveBeenCalledWith("o1");
  });
});
