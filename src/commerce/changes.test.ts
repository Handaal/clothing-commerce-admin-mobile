import { describe, expect, it, vi } from "vitest";

import { INVENTORY_CHANGED, notifyCommerceChanged, subscribeCommerceChanges } from "./changes";
import { cachedRead } from "./read-cache";
import { invalidateHomeSignals } from "../home/signals";

describe("commerce change subscriptions", () => {
  it("clears a home-refresh cache and immediately notifies the matching business", async () => {
    const a = {};
    const b = {};
    await cachedRead(a, "inventory", async () => 3);
    const changedA = vi.fn();
    const changedB = vi.fn();
    const stopA = subscribeCommerceChanges(a, changedA);
    const stopB = subscribeCommerceChanges(b, changedB);
    try {
      invalidateHomeSignals(a);
      expect(changedA).toHaveBeenCalledExactlyOnceWith({ inventory: true, orders: true });
      expect(changedB).not.toHaveBeenCalled();
      await expect(cachedRead(a, "inventory", async () => 2)).resolves.toBe(2);
    } finally {
      stopA();
      stopB();
    }
  });

  it("does not let a repeated old unsubscribe detach a later subscription", () => {
    const owner = {};
    const old = vi.fn();
    const stopOld = subscribeCommerceChanges(owner, old);
    stopOld();
    const current = vi.fn();
    const stopCurrent = subscribeCommerceChanges(owner, current);
    try {
      stopOld();
      notifyCommerceChanged(owner, INVENTORY_CHANGED);
      expect(old).not.toHaveBeenCalled();
      expect(current).toHaveBeenCalledExactlyOnceWith(INVENTORY_CHANGED);
    } finally {
      stopCurrent();
    }
  });
});
