import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";

/** SDK-owned Promotion and Catalog methods used by this feature. No wire DTO is duplicated locally. */
export type PromotionClient = Pick<
  TenantCommerceClient,
  | "listPromotions"
  | "getPromotion"
  | "createPromotion"
  | "updatePromotion"
  | "setPromotionStatus"
  | "createPromotionCode"
  | "setPromotionCodeStatus"
  | "deletePromotion"
  | "listProducts"
  | "getProduct"
> &
  // SDK 0.73: the offer's Arabic name for the website (optional so narrow fakes still fit).
  Partial<Pick<TenantCommerceClient, "listStorefrontTranslations" | "updateStorefrontTranslation">>;
