import type {
  CreateBusinessRequest,
  MeContextResponse,
  ShopSetup,
  ShopSetupStepId,
} from "@shifted/clothing-commerce-sdk";

/** The same five stages the POS shows. */
export const SETUP_STAGES = [
  "business",
  "shop",
  "tills",
  "team",
  "review",
] as const satisfies readonly ShopSetupStepId[];

export function savedStages(data: Pick<ShopSetup, "steps">): ShopSetupStepId[] {
  return data.steps.filter((step) => step.done).map((step) => step.id);
}

export function firstUnfinishedStage(data: Pick<ShopSetup, "steps">): ShopSetupStepId {
  const saved = savedStages(data);
  return SETUP_STAGES.find((id) => !saved.includes(id)) ?? "review";
}

/** Both apps work in Egyptian pounds only (see `OPERATING_CURRENCY`), so setup shows this instead of asking. */
export const SETUP_REGION = {
  countryCode: "EG",
  currency: "EGP",
  timezone: "Africa/Cairo",
} as const satisfies Pick<CreateBusinessRequest, "countryCode" | "currency" | "timezone">;

export function canRunShopSetup(context: MeContextResponse) {
  return Boolean(
    context.access.settings?.canManage &&
    context.access.settings.canRead &&
    context.access.staff?.canManage &&
    context.access.staff.canRead &&
    context.access.catalog.canRead &&
    context.access.catalog.tenantWide &&
    context.access.inventory.canRead &&
    context.access.inventory.tenantWide,
  );
}
