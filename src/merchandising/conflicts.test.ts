import type { PromotionDetail, PromotionSummary, Sale } from "@shifted/clothing-commerce-sdk";
import { describe, expect, it } from "vitest";

import {
  conflictNames,
  findOfferConflicts,
  findSaleConflicts,
  offersOverlap,
  salesOverlap,
  windowsOverlap,
  type OfferScope,
} from "./conflicts";

const P1 = "11111111-1111-4111-8111-111111111111";
const P2 = "22222222-2222-4222-8222-222222222222";
const NOW = new Date("2026-11-28T12:00:00Z");

const orderWide: OfferScope = {
  channel: "online",
  brandId: null,
  branchId: null,
  startsAt: null,
  endsAt: null,
  targetType: "order",
  targets: [],
};

function detail(overrides: Partial<PromotionDetail>): PromotionDetail {
  return {
    id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa",
    name: "Buy 3 get 2",
    status: "active",
    benefitType: "buy_x_get_y",
    targetType: "order",
    activationType: "automatic",
    channel: "online",
    redemptionCount: 0,
    globalRedemptionLimit: null,
    economicsLocked: false,
    createdAt: "2026-11-19T19:36:33.772Z",
    description: null,
    benefitPercentBp: null,
    benefitAmountMinor: null,
    benefitCurrency: null,
    buyQuantity: 3,
    getQuantity: 2,
    minSubtotalMinor: null,
    maxDiscountMinor: null,
    startsAt: null,
    endsAt: null,
    brandId: null,
    branchId: null,
    remainingRedemptions: null,
    targets: [],
    codes: [],
    ...overrides,
  } as PromotionDetail;
}

function sale(overrides: Partial<Sale>): Sale {
  return {
    id: "bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb",
    name: "Winter sale",
    status: "active",
    benefitType: "percentage",
    benefitPercentBp: 2000,
    benefitAmountMinor: null,
    benefitCurrency: null,
    scope: "all",
    collectionId: null,
    productIds: [],
    startsAt: null,
    endsAt: null,
    createdAt: "2026-11-01T00:00:00.000Z",
    updatedAt: "2026-11-01T00:00:00.000Z",
    ...overrides,
  } as Sale;
}

describe("windowsOverlap", () => {
  it("treats missing bounds as open and end as exclusive", () => {
    expect(windowsOverlap({ startsAt: null, endsAt: null }, { startsAt: null, endsAt: null })).toBe(
      true,
    );
    expect(
      windowsOverlap(
        { startsAt: null, endsAt: "2026-12-01T00:00:00Z" },
        { startsAt: "2026-12-01T00:00:00Z", endsAt: null },
      ),
    ).toBe(false);
  });
});

describe("offersOverlap", () => {
  it("flags two order-wide online offers (buy 2 get 1 vs buy 3 get 2)", () => {
    expect(offersOverlap(orderWide, { ...orderWide, id: "x" })).toBe(true);
  });

  it("ignores different channels, brands and disjoint product targets", () => {
    expect(offersOverlap(orderWide, { ...orderWide, channel: "pos" })).toBe(false);
    expect(offersOverlap({ ...orderWide, brandId: P1 }, { ...orderWide, brandId: P2 })).toBe(false);
    const scoped: OfferScope = {
      ...orderWide,
      targetType: "variant_scope",
      targets: [{ productId: P1, variantId: null }],
    };
    expect(
      offersOverlap(scoped, { ...scoped, targets: [{ productId: P2, variantId: null }] }),
    ).toBe(false);
    expect(offersOverlap(scoped, { ...scoped })).toBe(true);
    expect(offersOverlap(scoped, orderWide)).toBe(true);
  });

  it("treats an all-channel offer as overlapping an online one", () => {
    expect(offersOverlap({ ...orderWide, channel: null }, orderWide)).toBe(true);
  });
});

describe("salesOverlap", () => {
  it("is certain for all/shared products/same collection, maybe for mixed scopes", () => {
    const base = { startsAt: null, endsAt: null };
    expect(
      salesOverlap({ ...base, scope: "all" }, { ...base, scope: "products", productIds: [P1] }),
    ).toBe("certain");
    expect(
      salesOverlap(
        { ...base, scope: "products", productIds: [P1] },
        { ...base, scope: "products", productIds: [P2] },
      ),
    ).toBeNull();
    expect(
      salesOverlap(
        { ...base, scope: "collection", collectionId: P1 },
        { ...base, scope: "collection", collectionId: P1 },
      ),
    ).toBe("certain");
    expect(
      salesOverlap(
        { ...base, scope: "collection", collectionId: P1 },
        { ...base, scope: "products", productIds: [P2] },
      ),
    ).toBe("maybe");
  });
});

describe("findOfferConflicts", () => {
  const summary = (d: PromotionDetail): PromotionSummary => d;

  it("returns active automatic overlapping offers, skipping self, codes, paused and ended ones", async () => {
    const running = detail({});
    const self = detail({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", name: "Buy 2 get 1" });
    const code = detail({ id: "dddddddd-dddd-4ddd-8ddd-dddddddddddd", activationType: "code" });
    const paused = detail({ id: "eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee", status: "inactive" });
    const ended = detail({
      id: "ffffffff-ffff-4fff-8fff-ffffffffffff",
      endsAt: "2026-11-01T00:00:00.000Z",
    });
    const all = [running, self, code, paused, ended];
    const client = {
      listPromotions: async () => ({ total: all.length, items: all.map(summary) }),
      getPromotion: async (id: string) => all.find((item) => item.id === id) as PromotionDetail,
    };
    const conflicts = await findOfferConflicts(client, { ...orderWide, id: self.id }, NOW);
    expect(conflicts).toEqual([{ id: running.id, name: "Buy 3 get 2", certain: true }]);
  });
});

describe("findSaleConflicts", () => {
  it("returns live/scheduled overlapping sales only", async () => {
    const live = sale({});
    const paused = sale({ id: "cccccccc-cccc-4ccc-8ccc-cccccccccccc", status: "inactive" });
    const conflicts = await findSaleConflicts(
      { listSales: async () => ({ items: [live, paused] }) },
      { scope: "products", productIds: [P1], startsAt: null, endsAt: null },
      NOW,
    );
    expect(conflicts).toEqual([{ id: live.id, name: "Winter sale", certain: true }]);
  });
});

describe("conflictNames", () => {
  it("joins up to two names and summarises the rest", () => {
    const c = (name: string) => ({ id: name, name, certain: true });
    expect(conflictNames([c("A"), c("B")], "and", (n) => `${n} more`)).toBe("“A” and “B”");
    expect(conflictNames([c("A"), c("B"), c("C")], "and", (n) => `${n} more`)).toBe(
      "“A”, “B” and 1 more",
    );
  });
});
