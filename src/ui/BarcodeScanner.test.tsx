// @vitest-environment jsdom
import { describe, expect, it } from "vitest";

import { itemsForScannedCode } from "../inventory/scan";
import type { InventoryItem } from "../inventory/load";
import { productForScannedCode, type VariantCode } from "../search/GlobalSearchScreen";
import { cleanScannedCode, scanningAvailable } from "./BarcodeScanner";

const variant = (over: Partial<VariantCode>): VariantCode => ({
  variantId: "v1",
  productId: "p1",
  productName: "Linen shirt",
  sku: "LS-M",
  barcode: "6221234567890",
  onHand: 3,
  ...over,
});

describe("barcode scanning helpers", () => {
  it("strips spaces and line breaks from a scanned code", () => {
    expect(cleanScannedCode(" 6221 2345\n67890 ")).toBe("6221234567890");
  });

  it("is never offered on the web build", () => {
    expect(scanningAvailable()).toBe(false);
  });

  it("opens the one product a code belongs to, sizes counted once", () => {
    const variants = [
      variant({}),
      variant({ variantId: "v2", sku: "LS-L", barcode: "6221234567891" }),
      variant({ variantId: "v3", productId: "p2", sku: "JN-32", barcode: "999" }),
    ];
    expect(productForScannedCode(variants, "6221234567890")).toBe("p1");
    expect(productForScannedCode(variants, "ls-l")).toBe("p1");
    expect(productForScannedCode(variants, "000")).toBeNull();
  });

  it("lists instead of opening when a code is on two products", () => {
    const variants = [variant({}), variant({ variantId: "v9", productId: "p9" })];
    expect(productForScannedCode(variants, "6221234567890")).toBeNull();
  });

  it("finds stock rows by exact SKU or barcode in the chosen location", () => {
    const row = (over: Partial<InventoryItem>) =>
      ({
        variantId: "v1",
        productId: "p1",
        productName: "Linen shirt",
        sku: "LS-M",
        barcode: "6221234567890",
        onHand: 2,
        inventoryLocationId: "shop",
        ...over,
      }) as InventoryItem;
    const items = [row({}), row({ inventoryLocationId: "store-room" })];
    expect(itemsForScannedCode(items, "6221234567890", null)).toHaveLength(2);
    expect(itemsForScannedCode(items, "6221234567890", "shop")).toHaveLength(1);
    expect(itemsForScannedCode(items, "LS", null)).toHaveLength(0);
  });
});
