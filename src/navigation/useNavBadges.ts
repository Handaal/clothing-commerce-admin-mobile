import type { MeContextResponse, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { useEffect, useMemo, useRef, useState } from "react";
import { AppState } from "react-native";

import {
  homeSignalAccess,
  loadInventorySignal,
  loadOpenReturnRequestCount,
  loadOrdersToShip,
  loadProductStatusSignal,
  lowStockRows,
} from "../home/signals";
import type { OrderListItem } from "../orders/load";
import { subscribeCommerceChanges } from "../commerce/changes";
import { clearCachedReads } from "../commerce/read-cache";

const ORDERS_POLL_MS = 60_000;
const STOCK_POLL_MS = 5 * 60_000;

export interface NavBadges {
  orders: number;
  inventory: number;
  /** Customers' return requests waiting for an answer (under More, Storefront). */
  more: number;
}

const EMPTY_BADGES: NavBadges = { orders: 0, inventory: 0, more: 0 };

interface BadgeScope {
  client: TenantCommerceClient | null;
  canOrders: boolean;
  canStock: boolean;
  canCatalog: boolean;
  canReturns: boolean;
}

interface BadgeSnapshot {
  scope: BadgeScope;
  badges: NavBadges;
}

/**
 * Counts for the bottom bar — website orders waiting to ship and items running low — refreshed while
 * the app is in the foreground. `onNewOrder` fires for each website order that appears after the
 * first successful load for the current scope, so existing orders never become new-order alerts
 * after a business/session/access change. Reads only; the badges
 * are a reminder, never an authorization decision.
 */
export function useNavBadges(
  client: TenantCommerceClient | null,
  context: MeContextResponse | null,
  onNewOrder: (order: OrderListItem) => void,
): NavBadges {
  const [snapshot, setSnapshot] = useState<BadgeSnapshot | null>(null);
  const notify = useRef(onNewOrder);
  useEffect(() => {
    notify.current = onNewOrder;
  });
  const canOrders = context ? homeSignalAccess(context).orders : false;
  const canStock = context ? homeSignalAccess(context).inventory : false;
  const canCatalog = context ? homeSignalAccess(context).catalog : false;
  const canReturns = context ? homeSignalAccess(context).returnRequests : false;
  // A new scope also covers sign-out -> sign-in with the same cached tenant client. Keeping the
  // snapshot tagged hides previous counts during render, before any new request/effect completes.
  const scope = useMemo<BadgeScope>(
    () => ({ client, canOrders, canStock, canCatalog, canReturns }),
    [client, canOrders, canStock, canCatalog, canReturns],
  );

  useEffect(() => {
    const { client, canOrders } = scope;
    if (!client || !canOrders) return;
    let active = true;
    let sequence = 0;
    let seenOrders: Set<string> | null = null;
    const poll = async (fresh: boolean) => {
      const request = ++sequence;
      try {
        if (fresh) clearCachedReads(client);
        const { items } = await loadOrdersToShip(client);
        if (!active || request !== sequence) return;
        setSnapshot((previous) => ({
          scope,
          badges: {
            ...(previous?.scope === scope ? previous.badges : EMPTY_BADGES),
            orders: items.length,
          },
        }));
        if (seenOrders === null) {
          seenOrders = new Set(items.map((order) => order.id));
          return;
        }
        for (const order of items) {
          if (!seenOrders.has(order.id)) {
            seenOrders.add(order.id);
            notify.current(order);
          }
        }
      } catch {
        // A missed poll keeps the last count; the next one tries again.
      }
    };
    const unsubscribe = subscribeCommerceChanges(client, (change) => {
      if (change.orders) void poll(false);
    });
    void poll(false);
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void poll(true);
    }, ORDERS_POLL_MS);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void poll(true);
    });
    return () => {
      active = false;
      unsubscribe();
      clearInterval(timer);
      subscription.remove();
    };
  }, [scope]);

  useEffect(() => {
    const { client, canStock, canCatalog } = scope;
    if (!client || !canStock) return;
    let active = true;
    let sequence = 0;
    const poll = async (fresh: boolean) => {
      const request = ++sequence;
      try {
        if (fresh) clearCachedReads(client);
        const [data, statuses] = await Promise.all([
          loadInventorySignal(client),
          loadProductStatusSignal(client, canCatalog),
        ]);
        if (active && request === sequence)
          setSnapshot((previous) => ({
            scope,
            badges: {
              ...(previous?.scope === scope ? previous.badges : EMPTY_BADGES),
              inventory: lowStockRows(data, statuses).length,
            },
          }));
      } catch {
        // Keep the last count.
      }
    };
    const unsubscribe = subscribeCommerceChanges(client, (change) => {
      if (change.inventory) void poll(false);
    });
    void poll(false);
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void poll(true);
    }, STOCK_POLL_MS);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") void poll(true);
    });
    return () => {
      active = false;
      unsubscribe();
      clearInterval(timer);
      subscription.remove();
    };
  }, [scope]);

  useEffect(() => {
    const { client, canReturns } = scope;
    if (!client || !canReturns) return;
    let active = true;
    let sequence = 0;
    const poll = async (fresh: boolean) => {
      const request = ++sequence;
      try {
        if (fresh) clearCachedReads(client);
        const more = await loadOpenReturnRequestCount(client);
        if (active && request === sequence)
          setSnapshot((previous) => ({
            scope,
            badges: { ...(previous?.scope === scope ? previous.badges : EMPTY_BADGES), more },
          }));
      } catch {
        // Keep the last count.
      }
    };
    const unsubscribe = subscribeCommerceChanges(client, (change) => {
      if (change.orders) void poll(false);
    });
    void poll(false);
    const timer = setInterval(() => {
      if (AppState.currentState === "active") void poll(true);
    }, STOCK_POLL_MS);
    return () => {
      active = false;
      unsubscribe();
      clearInterval(timer);
    };
  }, [scope]);

  return snapshot?.scope === scope ? snapshot.badges : EMPTY_BADGES;
}
