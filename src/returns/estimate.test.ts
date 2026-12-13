import type {
  OrderDetailResponse,
  ReturnEligibilityResponse,
} from "@shifted/clothing-commerce-sdk";
import { describe, expect, it } from "vitest";

import { estimateReturn } from "./create";

/** Two items at 100.00 sold for 180.00 after a discount, plus 20.00 delivery. */
const order = {
  header: { totalMinor: 20_000 },
  commerce: { deliveryFeeMinor: 2_000 },
  lines: [{ lineTotalMinor: 10_000 }, { lineTotalMinor: 10_000 }],
} as unknown as OrderDetailResponse;

function eligibility(extra: Partial<ReturnEligibilityResponse> = {}): ReturnEligibilityResponse {
  return {
    maxRefundableMinor: 18_000,
    lines: [
      { orderLineId: "a", unitPriceMinor: 10_000 },
      { orderLineId: "b", unitPriceMinor: 10_000 },
    ],
    ...extra,
  } as unknown as ReturnEligibilityResponse;
}
const line = { orderLineId: "a", quantity: 1, reason: "x", disposition: "restock" as const };

describe("estimateReturn", () => {
  it("refunds the share that was really paid, never delivery", () => {
    expect(estimateReturn(order, eligibility(), [line])).toEqual({
      refundMinor: 9_000,
      offDebtMinor: 0,
      discounted: true,
    });
  });
  it("takes what is still owed off first", () => {
    const debt = { owedMinor: 4_000, balancePaidMinor: 0, balanceMethod: "cash" as const };
    expect(estimateReturn(order, eligibility({ debt }), [line])).toMatchObject({
      refundMinor: 5_000,
      offDebtMinor: 4_000,
    });
  });
  it("never shows more than can still be refunded", () => {
    expect(
      estimateReturn(order, eligibility({ maxRefundableMinor: 1_000 }), [line]).refundMinor,
    ).toBe(1_000);
  });
});
