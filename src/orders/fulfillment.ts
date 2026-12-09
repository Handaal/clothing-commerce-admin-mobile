import type { OrderDetailResponse, OrderSummary } from "@shifted/clothing-commerce-sdk";

import { t } from "../i18n";

export type FulfillmentStatus = OrderDetailResponse["fulfillmentProgress"]["status"];
export type FulfillmentLine = OrderDetailResponse["fulfillmentProgress"]["lines"][number];

/**
 * Human label for the server's overall fulfillment status. Display-only: the enum value comes from
 * `fulfillmentProgress.status` and is authoritative — this function never derives or overrides it.
 */
export function fulfillmentStatusLabel(status: FulfillmentStatus): string {
  switch (status) {
    case "unfulfilled":
      return t("fulfill.unfulfilled");
    case "partially_fulfilled":
      return t("fulfill.partial");
    case "fulfilled":
      return t("fulfill.fulfilled");
  }
}

/**
 * A new website order waits for staff to confirm it with the customer before anything is packed (SDK
 * 0.66). `undefined` means an older server without confirmation: treat the order as confirmed.
 */
export function awaitingConfirmation(
  order: Pick<OrderSummary, "channel" | "status" | "confirmedAt">,
  status: FulfillmentStatus | undefined,
): boolean {
  return (
    order.channel === "online" &&
    order.status === "placed" &&
    order.confirmedAt === null &&
    (status === undefined || status === "unfulfilled")
  );
}

/**
 * Presentational per-line quantity summary, e.g. `(1, 2) → "1 / 2 fulfilled"`. Reads the explicit
 * `fulfilledQuantity` / `orderedQuantity` fields verbatim — it is NOT used as business or
 * authorization state, only as a read-only label.
 */
export function fulfillmentQuantityLabel(fulfilled: number, ordered: number): string {
  return t("fulfill.quantityLabel", { fulfilled, ordered });
}

/**
 * Indexes fulfillment lines by their `lineNumber` so an order line can be paired with its
 * fulfillment progress for display. Purely a lookup; no quantities are combined or inferred.
 */
export function fulfillmentByLineNumber(
  progress: OrderDetailResponse["fulfillmentProgress"],
): Map<number, FulfillmentLine> {
  return new Map(progress.lines.map((line) => [line.lineNumber, line]));
}
