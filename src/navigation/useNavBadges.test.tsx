// @vitest-environment jsdom
import {
  createCommerceClient,
  type MeContextResponse,
  type TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { OrdersToShip } from "../home/signals";
import type { InventoryWithThreshold } from "../inventory/load";
import type { OrderListItem } from "../orders/load";
import {
  inventoryItem,
  meContext,
  orderListItem,
  TENANT_A,
  TENANT_B,
} from "../test-support/fixtures";

const mocks = vi.hoisted(() => ({
  orders: vi.fn<(client: TenantCommerceClient) => Promise<OrdersToShip>>(),
  inventory: vi.fn<(client: TenantCommerceClient) => Promise<InventoryWithThreshold>>(),
  invalidate: vi.fn(),
  listeners: new Set<(state: string) => void>(),
}));

vi.mock("react-native", () => ({
  AppState: {
    currentState: "active",
    addEventListener: (_event: string, listener: (state: string) => void) => {
      mocks.listeners.add(listener);
      return { remove: () => mocks.listeners.delete(listener) };
    },
  },
}));
vi.mock("../home/signals", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../home/signals")>()),
  loadOrdersToShip: mocks.orders,
  loadInventorySignal: mocks.inventory,
  loadProductStatusSignal: async () => new Map(),
  invalidateHomeSignals: mocks.invalidate,
}));

import { useNavBadges } from "./useNavBadges";
import { INVENTORY_CHANGED, ORDERS_CHANGED, notifyCommerceChanged } from "../commerce/changes";

const api = createCommerceClient({ baseUrl: "https://commerce.example.test" });
const clientA = api.withTenant(TENANT_A);
const clientB = api.withTenant(TENANT_B);
const contextA = meContext(TENANT_A, { inventory: { canRead: true } });
const contextB = meContext(TENANT_B, { inventory: { canRead: true } });
const orderA = orderListItem({ id: "existing-a" });
const orderB = orderListItem({ id: "existing-b" });
const newOrderB = orderListItem({ id: "new-b" });
const orders = (...items: OrderListItem[]): OrdersToShip => ({ items, supported: true });
const stock = (count: number): InventoryWithThreshold => ({
  items: Array.from({ length: count }, (_, index) =>
    inventoryItem({ variantId: "variant-" + index, onHand: 1 }),
  ),
  lowStockThreshold: 5,
});

function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((finish) => {
    resolve = finish;
  });
  return { promise, resolve };
}

interface Props {
  client: TenantCommerceClient | null;
  context: MeContextResponse | null;
  notify: (order: OrderListItem) => void;
}

function renderBadges() {
  const notify = vi.fn<(order: OrderListItem) => void>();
  const initialProps: Props = { client: clientA, context: contextA, notify };
  return {
    ...renderHook(({ client, context, notify }: Props) => useNavBadges(client, context, notify), {
      initialProps,
    }),
    notify,
  };
}

async function flush() {
  await act(async () => {});
}

async function foreground() {
  await act(async () => {
    for (const listener of mocks.listeners) listener("active");
  });
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.resetAllMocks();
  mocks.listeners.clear();
  mocks.orders.mockResolvedValue(orders(orderA));
  mocks.inventory.mockResolvedValue(stock(3));
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("useNavBadges business scope", () => {
  it("refreshes a 3-to-2 stock badge immediately after a confirmed stock action", async () => {
    const { result, notify } = renderBadges();
    await flush();
    expect(result.current.inventory).toBe(3);
    const orderReads = mocks.orders.mock.calls.length;
    mocks.inventory.mockResolvedValue(stock(2));
    await act(async () => notifyCommerceChanged(clientA, INVENTORY_CHANGED));
    expect(result.current.inventory).toBe(2);
    expect(mocks.orders).toHaveBeenCalledTimes(orderReads);
    expect(notify).not.toHaveBeenCalled();
  });

  it("removes a fulfilled order from the badge without waiting for the timer", async () => {
    const { result, notify } = renderBadges();
    await flush();
    expect(result.current.orders).toBe(1);
    const stockReads = mocks.inventory.mock.calls.length;
    mocks.orders.mockResolvedValue(orders());
    await act(async () => notifyCommerceChanged(clientA, ORDERS_CHANGED));
    expect(result.current.orders).toBe(0);
    expect(mocks.inventory).toHaveBeenCalledTimes(stockReads);
    expect(notify).not.toHaveBeenCalled();
  });

  it("does not let an older stock response overwrite the post-action count", async () => {
    const earlier = deferred<InventoryWithThreshold>();
    mocks.inventory.mockReturnValueOnce(earlier.promise);
    const { result } = renderBadges();
    await flush();
    mocks.inventory.mockResolvedValue(stock(2));
    await act(async () => notifyCommerceChanged(clientA, INVENTORY_CHANGED));
    expect(result.current.inventory).toBe(2);
    await act(async () => earlier.resolve(stock(3)));
    expect(result.current.inventory).toBe(2);
  });

  it("does not let an earlier order read restore an order fulfilled by an action", async () => {
    const earlier = deferred<OrdersToShip>();
    mocks.orders.mockReturnValueOnce(earlier.promise);
    const { result, notify } = renderBadges();
    await flush();
    mocks.orders.mockResolvedValue(orders());
    await act(async () => notifyCommerceChanged(clientA, ORDERS_CHANGED));
    expect(result.current.orders).toBe(0);
    await act(async () => earlier.resolve(orders(orderA)));
    expect(result.current.orders).toBe(0);
    expect(notify).not.toHaveBeenCalled();
  });

  it("ignores writes from an inactive business after switching clients", async () => {
    const { result, rerender, notify } = renderBadges();
    await flush();
    mocks.orders.mockResolvedValue(orders(orderB));
    mocks.inventory.mockResolvedValue(stock(2));
    rerender({ client: clientB, context: contextB, notify });
    await flush();
    const reads = mocks.inventory.mock.calls.length;
    await act(async () => notifyCommerceChanged(clientA, INVENTORY_CHANGED));
    expect(mocks.inventory).toHaveBeenCalledTimes(reads);
    expect(result.current.inventory).toBe(2);
  });

  it("silently baselines existing orders, then announces each new order only once", async () => {
    const { result, notify } = renderBadges();
    await flush();
    expect(result.current).toEqual({ orders: 1, inventory: 3, more: 0 });
    expect(notify).not.toHaveBeenCalled();

    mocks.orders.mockResolvedValue(orders(orderA, newOrderB));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(result.current.orders).toBe(2);
    expect(notify).toHaveBeenCalledExactlyOnceWith(newOrderB);
    await foreground();
    expect(notify).toHaveBeenCalledTimes(1);
  });

  it("clears counts immediately on a business switch and silently establishes the new baseline", async () => {
    const { result, rerender, notify } = renderBadges();
    await flush();
    const nextOrders = deferred<OrdersToShip>();
    const nextStock = deferred<InventoryWithThreshold>();
    mocks.orders.mockReturnValueOnce(nextOrders.promise);
    mocks.inventory.mockReturnValueOnce(nextStock.promise);

    rerender({ client: clientB, context: contextB, notify });
    expect(result.current).toEqual({ orders: 0, inventory: 0, more: 0 });
    await act(async () => nextOrders.resolve(orders(orderB)));
    expect(result.current).toEqual({ orders: 1, inventory: 0, more: 0 });
    expect(notify).not.toHaveBeenCalled();
    await act(async () => nextStock.resolve(stock(2)));
    expect(result.current).toEqual({ orders: 1, inventory: 2, more: 0 });

    mocks.orders.mockResolvedValue(orders(orderB, newOrderB));
    await foreground();
    expect(notify).toHaveBeenCalledExactlyOnceWith(newOrderB);
  });

  it("keeps a failed first read empty and treats the first successful retry as the baseline", async () => {
    const { result, rerender, notify } = renderBadges();
    await flush();
    mocks.orders.mockRejectedValue(new Error("unreachable"));
    mocks.inventory.mockRejectedValue(new Error("unreachable"));
    rerender({ client: clientB, context: contextB, notify });
    await flush();
    expect(result.current).toEqual({ orders: 0, inventory: 0, more: 0 });
    expect(notify).not.toHaveBeenCalled();

    mocks.orders.mockResolvedValue(orders(orderB));
    mocks.inventory.mockResolvedValue(stock(1));
    await act(async () => vi.advanceTimersByTimeAsync(60_000));
    expect(result.current).toEqual({ orders: 1, inventory: 0, more: 0 });
    expect(notify).not.toHaveBeenCalled();
    await act(async () => vi.advanceTimersByTimeAsync(240_000));
    expect(result.current).toEqual({ orders: 1, inventory: 1, more: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("ignores late orders and stock from the previous business, including notification candidates", async () => {
    const oldOrders = deferred<OrdersToShip>();
    const oldStock = deferred<InventoryWithThreshold>();
    mocks.inventory.mockReturnValueOnce(oldStock.promise);
    const { result, rerender, notify } = renderBadges();
    await flush();
    mocks.orders.mockReturnValueOnce(oldOrders.promise);
    await foreground();
    mocks.orders.mockResolvedValue(orders(orderB));
    mocks.inventory.mockResolvedValue(stock(2));
    rerender({ client: clientB, context: contextB, notify });
    await flush();
    expect(result.current).toEqual({ orders: 1, inventory: 2, more: 0 });

    await act(async () => {
      oldOrders.resolve(orders(orderA, orderListItem({ id: "late-a" })));
      oldStock.resolve(stock(9));
    });
    expect(result.current).toEqual({ orders: 1, inventory: 2, more: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("resets across sign-out even when signing back in reuses the same tenant client", async () => {
    const { result, rerender, notify } = renderBadges();
    await flush();
    rerender({ client: null, context: null, notify });
    expect(result.current).toEqual({ orders: 0, inventory: 0, more: 0 });
    expect(mocks.listeners.size).toBe(0);

    const returning = deferred<OrdersToShip>();
    mocks.orders.mockReturnValueOnce(returning.promise);
    mocks.inventory.mockResolvedValue(stock(1));
    rerender({ client: clientA, context: contextA, notify });
    expect(result.current).toEqual({ orders: 0, inventory: 0, more: 0 });
    await act(async () => returning.resolve(orders(orderA, orderB)));
    expect(result.current).toEqual({ orders: 2, inventory: 1, more: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("clears revoked capabilities and re-baselines when access is restored", async () => {
    const { result, rerender, notify } = renderBadges();
    await flush();
    const denied = meContext(TENANT_A, {
      orders: { canRead: false },
      inventory: { canRead: false },
    });
    rerender({ client: clientA, context: denied, notify });
    expect(result.current).toEqual({ orders: 0, inventory: 0, more: 0 });
    const reads = mocks.orders.mock.calls.length;
    await act(async () => vi.advanceTimersByTimeAsync(300_000));
    expect(mocks.orders).toHaveBeenCalledTimes(reads);

    mocks.orders.mockResolvedValue(orders(orderA, orderB));
    rerender({ client: clientA, context: contextA, notify });
    await flush();
    expect(result.current).toEqual({ orders: 2, inventory: 3, more: 0 });
    expect(notify).not.toHaveBeenCalled();
  });

  it("keeps polling history across equivalent context renders and uses the latest callback", async () => {
    const { rerender, notify } = renderBadges();
    await flush();
    const latestNotify = vi.fn();
    rerender({
      client: clientA,
      context: meContext(TENANT_A, { inventory: { canRead: true } }),
      notify: latestNotify,
    });
    expect(mocks.orders).toHaveBeenCalledTimes(1);
    mocks.orders.mockResolvedValue(orders(orderA, orderB));
    await foreground();
    expect(notify).not.toHaveBeenCalled();
    expect(latestNotify).toHaveBeenCalledExactlyOnceWith(orderB);
  });
});
