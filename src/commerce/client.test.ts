import { describe, expect, it, vi } from "vitest";

import { ADMIN_MOBILE_CLIENT } from "../config/client-metadata";
import {
  MEMBERSHIP_A,
  TENANT_A,
  TENANT_B,
  INVENTORY_LOCATION_A,
  VARIANT_A,
  PRODUCT_A,
  ORDER_A,
  receiveResponse,
  inventoryItem,
  inventoryList,
  orderDetail,
  productWriteResponse,
  recordingFetch,
  tenant,
  type RecordedRequest,
} from "../test-support/fixtures";
import { createConfiguredCommerceClient } from "./client";
import { INVENTORY_CHANGED, STOCK_AND_ORDERS_CHANGED, subscribeCommerceChanges } from "./changes";
import { cachedRead } from "./read-cache";

const BASE = "https://api.example.test";
const receiptIntent = {
  variantId: VARIANT_A,
  inventoryLocationId: INVENTORY_LOCATION_A,
  quantity: 10,
  idempotencyKey: "receive-same-key",
};

describe("createConfiguredCommerceClient boundary", () => {
  it("invalidates only the confirmed writer's cached stock before notifying its subscribers", async () => {
    const recorded: RecordedRequest[] = [];
    const client = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => "t",
      fetch: recordingFetch(receiveResponse(), recorded),
    });
    const a = client.withTenant(TENANT_A);
    const b = client.withTenant(TENANT_B);
    await cachedRead(a, "inventory", async () => 3);
    await cachedRead(b, "inventory", async () => 7);
    const readAfterChange = vi.fn();
    const changed = vi.fn(() => {
      readAfterChange(cachedRead(a, "inventory", async () => 2));
    });
    const otherChanged = vi.fn();
    const stopA = subscribeCommerceChanges(a, changed);
    const stopB = subscribeCommerceChanges(b, otherChanged);
    try {
      expect(await a.receiveInventory(receiptIntent)).toEqual(receiveResponse());
      expect(changed).toHaveBeenCalledExactlyOnceWith(INVENTORY_CHANGED);
      await expect(readAfterChange.mock.calls[0][0]).resolves.toBe(2);
      expect(otherChanged).not.toHaveBeenCalled();
      await expect(cachedRead(b, "inventory", async () => 99)).resolves.toBe(7);
      expect(recorded[0].headers["X-Tenant-Id"]).toBe(TENANT_A);
      expect(recorded[0].headers["Idempotency-Key"]).toBe("receive-same-key");
    } finally {
      stopA();
      stopB();
    }
  });

  it("waits for the server-confirmed, validated result before emitting a refresh", async () => {
    let finish!: (response: Response) => void;
    const pending = new Promise<Response>((resolve) => {
      finish = resolve;
    });
    const fetch = vi
      .fn<(input: RequestInfo | URL, init?: RequestInit) => Promise<Response>>()
      .mockReturnValue(pending);
    const a = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => "t",
      fetch,
    }).withTenant(TENANT_A);
    const changed = vi.fn();
    const stop = subscribeCommerceChanges(a, changed);
    try {
      const write = a.receiveInventory(receiptIntent);
      await Promise.resolve();
      expect(changed).not.toHaveBeenCalled();
      finish(new Response(JSON.stringify(receiveResponse())));
      await write;
      expect(changed).toHaveBeenCalledExactlyOnceWith(INVENTORY_CHANGED);
    } finally {
      stop();
    }
  });

  it.each([
    { label: "HTTP rejection", status: 409 },
    { label: "invalid success response", status: 200 },
  ])("does not announce or invalidate a $label", async ({ status }) => {
    const a = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => "t",
      fetch: recordingFetch({}, [], status),
    }).withTenant(TENANT_A);
    await cachedRead(a, "inventory", async () => 3);
    const changed = vi.fn();
    const stop = subscribeCommerceChanges(a, changed);
    try {
      await expect(a.receiveInventory(receiptIntent)).rejects.toThrow();
      expect(changed).not.toHaveBeenCalled();
      await expect(cachedRead(a, "inventory", async () => 99)).resolves.toBe(3);
    } finally {
      stop();
    }
  });

  it("refreshes stock and order summaries after fulfillment", async () => {
    const a = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => "t",
      fetch: recordingFetch(orderDetail(), []),
    }).withTenant(TENANT_A);
    const changed = vi.fn();
    const stop = subscribeCommerceChanges(a, changed);
    try {
      await a.fulfillOrder({
        orderId: ORDER_A,
        lines: [{ lineNumber: 1, quantity: 1 }],
        idempotencyKey: "fulfill-key",
      });
      expect(changed).toHaveBeenCalledExactlyOnceWith(STOCK_AND_ORDERS_CHANGED);
    } finally {
      stop();
    }
  });

  it("refreshes stock presentation after product archive", async () => {
    const a = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => "t",
      fetch: recordingFetch(productWriteResponse({ status: "archived" }), []),
    }).withTenant(TENANT_A);
    const changed = vi.fn();
    const stop = subscribeCommerceChanges(a, changed);
    try {
      await a.setProductStatus({
        productId: PRODUCT_A,
        status: "archived",
        idempotencyKey: "archive-key",
      });
      expect(changed).toHaveBeenCalledExactlyOnceWith(INVENTORY_CHANGED);
    } finally {
      stop();
    }
  });

  it("does not publish changes for ordinary inventory reads", async () => {
    const a = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => "t",
      fetch: recordingFetch(inventoryList([inventoryItem()]), []),
    }).withTenant(TENANT_A);
    const changed = vi.fn();
    const stop = subscribeCommerceChanges(a, changed);
    try {
      await a.listInventory();
      expect(changed).not.toHaveBeenCalled();
    } finally {
      stop();
    }
  });

  it("keeps an accepted write successful even if a refresh subscriber throws", async () => {
    const a = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => "t",
      fetch: recordingFetch(receiveResponse(), []),
    }).withTenant(TENANT_A);
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stop = subscribeCommerceChanges(a, () => {
      throw new Error("view failed");
    });
    try {
      await expect(a.receiveInventory(receiptIntent)).resolves.toEqual(receiveResponse());
      expect(warn).toHaveBeenCalledOnce();
    } finally {
      stop();
      warn.mockRestore();
    }
  });

  it("supplies the Clerk token via the getToken callback as a Bearer header", async () => {
    const recorded: RecordedRequest[] = [];
    let tokenCalls = 0;
    const client = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => {
        tokenCalls += 1;
        return "clerk-session-token";
      },
      fetch: recordingFetch([tenant(TENANT_A, "Acme", MEMBERSHIP_A)], recorded),
    });

    await client.getMyTenants();

    expect(tokenCalls).toBe(1);
    expect(recorded[0].headers["Authorization"]).toBe("Bearer clerk-session-token");
  });

  it("sends admin-mobile client metadata headers", async () => {
    const recorded: RecordedRequest[] = [];
    const client = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => "t",
      fetch: recordingFetch([], recorded),
    });

    await client.getMyTenants();

    expect(recorded[0].headers["X-Client-Type"]).toBe(ADMIN_MOBILE_CLIENT.type);
    expect(recorded[0].headers["X-Client-Type"]).toBe("admin-mobile");
    expect(recorded[0].headers["X-Client-Version"]).toBe(ADMIN_MOBILE_CLIENT.version);
  });

  it("omits Authorization when the token callback yields no token", async () => {
    const recorded: RecordedRequest[] = [];
    const client = createConfiguredCommerceClient({
      baseUrl: BASE,
      getToken: async () => null,
      fetch: recordingFetch([], recorded),
    });

    await client.getMyTenants();

    expect(recorded[0].headers["Authorization"]).toBeUndefined();
  });
});
