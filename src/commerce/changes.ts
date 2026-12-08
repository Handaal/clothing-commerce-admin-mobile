import { clearCachedReads } from "./read-cache";

export interface CommerceChange {
  readonly inventory: boolean;
  readonly orders: boolean;
}

export const INVENTORY_CHANGED: CommerceChange = { inventory: true, orders: false };
export const ORDERS_CHANGED: CommerceChange = { inventory: false, orders: true };
export const STOCK_AND_ORDERS_CHANGED: CommerceChange = { inventory: true, orders: true };

type Listener = (change: CommerceChange) => void;
const listeners = new WeakMap<object, Set<Listener>>();
const anyChangeListeners = new Set<() => void>();

/** Runs after any confirmed write in this app; live lists reread their own data with it. */
export function subscribeAnyCommerceChange(listener: () => void): () => void {
  anyChangeListeners.add(listener);
  return () => {
    anyChangeListeners.delete(listener);
  };
}

/** Subscribe by client identity so another business's writes cannot refresh this business's UI. */
export function subscribeCommerceChanges(owner: object, listener: Listener): () => void {
  let subscriptions = listeners.get(owner);
  if (!subscriptions) {
    subscriptions = new Set();
    listeners.set(owner, subscriptions);
  }
  subscriptions.add(listener);
  return () => {
    subscriptions.delete(listener);
    if (subscriptions.size === 0 && listeners.get(owner) === subscriptions) listeners.delete(owner);
  };
}

/** Publish only confirmed changes. Invalidate before listeners start any authoritative rereads. */
export function notifyCommerceChanged(owner: object, change: CommerceChange): void {
  clearCachedReads(owner);
  for (const listener of [...(listeners.get(owner) ?? []), ...anyChangeListeners]) {
    try {
      listener(change);
    } catch {
      // A presentation subscriber must never turn an accepted mutation into a failed operation.
      console.warn("A commerce refresh subscriber failed.");
    }
  }
}
