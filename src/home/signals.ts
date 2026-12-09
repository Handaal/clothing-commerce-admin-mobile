import type {
  CustomerDue,
  MeContextResponse,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";

import {
  loadAllInventoryWithThreshold,
  loadProductStatuses,
  type InventoryWithThreshold,
  type ProductStatus,
} from "../inventory/load";
import { loadAllOrders, type OrderListItem } from "../orders/load";
import { notifyCommerceChanged, STOCK_AND_ORDERS_CHANGED } from "../commerce/changes";
import { cachedRead } from "../commerce/read-cache";

export { cachedRead } from "../commerce/read-cache";

/**
 * The owner's "what needs me" signals, shared by the Home Today tiles, the Home inbox and the bottom
 * bar badges. Each read is cached per tenant client for a short window so those three surfaces cost a
 * single request each; `invalidateHomeSignals` (pull-to-refresh, after a mutation) drops the cache.
 * Every value comes from an existing SDK read — no business rule is decided here.
 */
export function invalidateHomeSignals(owner: object): void {
  notifyCommerceChanged(owner, STOCK_AND_ORDERS_CHANGED);
}

export interface OrdersToShip {
  /** Website orders still to ship, oldest first. */
  items: OrderListItem[];
  /** False on an older server that does not report fulfillment status. */
  supported: boolean;
}

export function loadOrdersToShip(
  client: Pick<TenantCommerceClient, "listOrders">,
): Promise<OrdersToShip> {
  return cachedRead(client, "ordersToShip", async () => {
    const online = await loadAllOrders(client, { channel: "online", status: "placed" });
    const supported = online.every((order) => order.fulfillmentStatus !== undefined);
    if (!supported) return { items: [], supported };
    return {
      items: online.filter((order) => order.fulfillmentStatus !== "fulfilled").reverse(),
      supported,
    };
  });
}

export function loadInventorySignal(
  client: Pick<TenantCommerceClient, "listInventory">,
): Promise<InventoryWithThreshold> {
  return cachedRead(client, "inventory", () => loadAllInventoryWithThreshold(client));
}

/**
 * Product statuses, so archived products never count as "running low" (the Stock screen leaves them
 * out of every total too). Best effort: without catalog access or on a failed read, nothing is archived.
 */
export function loadProductStatusSignal(
  client: Pick<TenantCommerceClient, "listProducts">,
  canReadCatalog: boolean,
): Promise<Map<string, ProductStatus>> {
  if (!canReadCatalog) return Promise.resolve(new Map());
  return cachedRead(client, "productStatuses", () =>
    loadProductStatuses(client).catch(() => new Map<string, ProductStatus>()),
  );
}

/** Live rows at or under the business's running-low level, emptiest first. */
export function lowStockRows(
  data: InventoryWithThreshold,
  statuses: ReadonlyMap<string, ProductStatus> = new Map(),
) {
  return data.items
    .filter(
      (item) =>
        item.onHand <= data.lowStockThreshold && statuses.get(item.productId) !== "archived",
    )
    .sort((left, right) => left.onHand - right.onHand);
}

export function loadCustomerDuesSignal(
  client: Pick<TenantCommerceClient, "listCustomerDues">,
): Promise<CustomerDue[]> {
  return cachedRead(client, "customerDues", async () => (await client.listCustomerDues()).items);
}

export function loadOpenReturnRequestCount(
  client: Pick<TenantCommerceClient, "listReturnRequests">,
): Promise<number> {
  return cachedRead(client, "returnRequests", async () => {
    // The server reports how many requests are still waiting for an approve/decline decision.
    const response = await client.listReturnRequests({ status: "open", limit: 1 });
    return response.awaitingDecision;
  });
}

export function loadOpenSyncConflictCount(
  client: Pick<TenantCommerceClient, "listPosSyncConflicts">,
): Promise<number> {
  return cachedRead(client, "syncConflicts", async () => {
    const response = await client.listPosSyncConflicts({ status: "open", limit: 200 });
    return response.items.length;
  });
}

/** Which signals this account may read (navigation guidance only; the API still authorizes). */
export function homeSignalAccess(context: MeContextResponse) {
  return {
    orders: context.access.orders.canRead,
    inventory: context.access.inventory.canRead,
    catalog: context.access.catalog.canRead,
    returnRequests: context.access.orders.canRead,
    syncConflicts: context.access.orders.canRead && context.access.orders.tenantWide,
  };
}
