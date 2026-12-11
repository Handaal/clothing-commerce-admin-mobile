import type { InventoryItem } from "./load";

/**
 * Stock rows whose SKU or barcode is exactly the scanned code (spaces and letter case ignored),
 * limited to one location when given.
 */
export function itemsForScannedCode(
  items: readonly InventoryItem[],
  code: string,
  location: string | null,
): InventoryItem[] {
  const compact = (value: string) => value.replace(/\s+/g, "").toLowerCase();
  const wanted = compact(code);
  if (!wanted) return [];
  return items.filter(
    (item) =>
      (location === null || item.inventoryLocationId === location) &&
      (compact(item.sku) === wanted || (item.barcode ? compact(item.barcode) === wanted : false)),
  );
}
