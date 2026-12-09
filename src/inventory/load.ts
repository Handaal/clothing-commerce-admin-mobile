import type {
  InventoryListQuery,
  InventoryListResponse,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";

import { collectAllPages, DEFAULT_MAX_PAGES } from "../commerce/pagination";

export type InventoryItem = InventoryListResponse["items"][number];

/**
 * Safety bound on the number of pages the read surface will follow. A well-behaved API terminates
 * via `pageInfo.hasMore === false` long before this; the cap exists only so a pathological server
 * that keeps advancing the cursor can never cause an unbounded request loop. It is NOT a
 * page-one-only shortcut — see {@link loadAllInventory}.
 */
export const MAX_INVENTORY_PAGES = DEFAULT_MAX_PAGES;

/**
 * Loads the FULL tenant-scoped inventory by following the SDK's cursor until the server reports no
 * more pages (via the shared {@link collectAllPages} primitive). Page one is never silently
 * presented as the whole inventory; every advertised page is fetched and its items accumulated in
 * server order. Bounded by {@link MAX_INVENTORY_PAGES} so a misbehaving server cannot drive an
 * infinite pagination loop.
 *
 * This is a plain producer (no React), so it is unit-testable in isolation and is passed to
 * `useAsync` via a `useCallback` keyed on the tenant-scoped client — one bounded load per real input
 * change and on explicit retry, never on every render.
 */
export function loadAllInventory(
  client: Pick<TenantCommerceClient, "listInventory">,
  query: InventoryListQuery = {},
): Promise<InventoryItem[]> {
  return collectAllPages(
    (cursor) => client.listInventory({ ...query, cursor }),
    MAX_INVENTORY_PAGES,
  );
}

export type ProductStatus = "draft" | "active" | "archived";

/**
 * productId -> lifecycle status for every product (no status filter, so archived ones are included).
 * Inventory rows carry no product status; the Stock screen joins this map to mark archived products,
 * sink them to the bottom and leave them out of the totals.
 */
export async function loadProductStatuses(
  client: Pick<TenantCommerceClient, "listProducts">,
): Promise<Map<string, ProductStatus>> {
  const products = await collectAllPages(
    (cursor) => client.listProducts({ limit: 100, ...(cursor ? { cursor } : {}) }),
    MAX_INVENTORY_PAGES,
  );
  return new Map(products.map((p) => [p.id, p.status]));
}

/** API default for the business's running-low threshold, used only if a response somehow lacks it. */
export const DEFAULT_LOW_STOCK_THRESHOLD = 5;

export interface InventoryWithThreshold {
  items: InventoryItem[];
  /** The business's saved running-low threshold (1…N on hand is low), returned with every inventory page. */
  lowStockThreshold: number;
}

/** {@link loadAllInventory} plus the business's running-low threshold carried by the inventory response. */
export async function loadAllInventoryWithThreshold(
  client: Pick<TenantCommerceClient, "listInventory">,
  query: InventoryListQuery = {},
): Promise<InventoryWithThreshold> {
  let lowStockThreshold = DEFAULT_LOW_STOCK_THRESHOLD;
  const items = await collectAllPages(async (cursor) => {
    const page = await client.listInventory({ ...query, cursor });
    lowStockThreshold = page.lowStockThreshold ?? lowStockThreshold;
    return page;
  }, MAX_INVENTORY_PAGES);
  return { items, lowStockThreshold };
}
