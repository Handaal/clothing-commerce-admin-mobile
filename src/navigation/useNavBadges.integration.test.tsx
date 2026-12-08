// @vitest-environment jsdom
import { act, cleanup, renderHook } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { createConfiguredCommerceClient } from "../commerce/client";
import {
  INVENTORY_LOCATION_A,
  TENANT_A,
  VARIANT_A,
  VARIANT_B,
  inventoryItem,
  inventoryList,
  meContext,
  receiveResponse,
} from "../test-support/fixtures";

vi.mock("react-native", () => ({
  AppState: {
    currentState: "active",
    addEventListener: () => ({ remove: () => {} }),
  },
}));

import { useNavBadges } from "./useNavBadges";

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("refreshes the real cached SDK inventory from 3 low rows to 2 when a receipt commits", async () => {
  let received = false;
  let completeReceipt!: () => void;
  const receiptCommitted = new Promise<void>((resolve) => {
    completeReceipt = resolve;
  });
  const fetch = vi.fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>(
    async (input, init) => {
      const path = new URL(String(input)).pathname;
      if (init?.method === "POST") {
        expect(path).toBe("/api/v1/inventory/receipts");
        await receiptCommitted;
        received = true;
        return Response.json(receiveResponse({ observedOnHand: 11 }));
      }
      expect(path).toBe("/api/v1/inventory");
      return Response.json(
        inventoryList([
          inventoryItem({ variantId: VARIANT_A, onHand: received ? 11 : 1 }),
          inventoryItem({ variantId: VARIANT_B, onHand: 2 }),
          inventoryItem({ variantId: "abababab-abab-4bab-8bab-abababababab", onHand: 3 }),
        ]),
      );
    },
  );
  const client = createConfiguredCommerceClient({
    baseUrl: "https://commerce.example.test",
    getToken: async () => "session-token",
    fetch,
  }).withTenant(TENANT_A);
  const context = meContext(TENANT_A, {
    orders: { canRead: false },
    inventory: { canRead: true },
    catalog: { canRead: false },
  });
  const { result } = renderHook(() => useNavBadges(client, context, vi.fn()));
  await act(async () => {});
  expect(result.current.inventory).toBe(3);
  expect(fetch).toHaveBeenCalledTimes(1);

  const receipt = client.receiveInventory({
    variantId: VARIANT_A,
    inventoryLocationId: INVENTORY_LOCATION_A,
    quantity: 10,
    idempotencyKey: "restock-variant-a",
  });
  await act(async () => {});
  expect(result.current.inventory).toBe(3);
  expect(fetch).toHaveBeenCalledTimes(2);

  await act(async () => {
    completeReceipt();
    await receipt;
  });
  // No clock advancement: the 20-second cache and five-minute poll have not elapsed.
  expect(result.current.inventory).toBe(2);
  expect(fetch).toHaveBeenCalledTimes(3);
});
