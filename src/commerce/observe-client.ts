import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";

import {
  INVENTORY_CHANGED,
  ORDERS_CHANGED,
  STOCK_AND_ORDERS_CHANGED,
  notifyCommerceChanged,
  type CommerceChange,
} from "./changes";

/**
 * Refresh presentation summaries only after the SDK has confirmed and validated a related write.
 * Keeping this at the shared client boundary covers forms, adapters and journal recovery equally.
 * Arguments, results, authorization and idempotency remain entirely owned by the existing SDK.
 */
export function observeTenantClient(client: TenantCommerceClient): TenantCommerceClient {
  function afterSuccess<Args extends unknown[], Result>(
    operation: (...args: Args) => Promise<Result>,
    change: CommerceChange,
  ): (...args: Args) => Promise<Result> {
    return async (...args) => {
      const result = await operation(...args);
      notifyCommerceChanged(observed, change);
      return result;
    };
  }
  const observed: TenantCommerceClient = {
    ...client,
    receiveInventory: afterSuccess(client.receiveInventory, INVENTORY_CHANGED),
    adjustInventory: afterSuccess(client.adjustInventory, INVENTORY_CHANGED),
    transferInventory: afterSuccess(client.transferInventory, INVENTORY_CHANGED),
    recordSupplierPurchase: afterSuccess(client.recordSupplierPurchase, INVENTORY_CHANGED),
    setProductStatus: afterSuccess(client.setProductStatus, INVENTORY_CHANGED),
    updateBusinessSettings: afterSuccess(client.updateBusinessSettings, INVENTORY_CHANGED),
    fulfillOrder: afterSuccess(client.fulfillOrder, STOCK_AND_ORDERS_CHANGED),
    cancelOrder: afterSuccess(client.cancelOrder, STOCK_AND_ORDERS_CHANGED),
    createReturn: afterSuccess(client.createReturn, STOCK_AND_ORDERS_CHANGED),
    collectOrderPayment: afterSuccess(client.collectOrderPayment, ORDERS_CHANGED),
    settleRefund: afterSuccess(client.settleRefund, ORDERS_CHANGED),
  };
  return observed;
}
