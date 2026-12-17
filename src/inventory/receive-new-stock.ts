import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";

import { classifyCommerceError, type ClassifiedCommerceError } from "../commerce/errors";
import { slugify } from "../catalog/operations";
import type { IdempotencyKeyFactory } from "./idempotency";
import { runJournaledCommand } from "./journal/command-runner";
import type { InventoryJournal } from "./journal/journal";
import { normalizeReceivePayload, payloadIdentity } from "./journal/model";
import { describeInventoryWriteError } from "./write-errors";

// "Receive new stock" — the same flow as the POS "Add product" desk: name the item, pick a brand and
// a category (and optionally a subcategory), set one selling price (and optional unit cost), tick the
// sizes you received with a quantity for each, and choose where the stock goes. It runs create product
// → activate → for each size (create variant → price → cost → opening stock) → category → optional
// online listing. Categories are the catalogue categories (the same tree the POS, the website menu and
// filters use), not collections.
//
// Unlike the POS, every step here is RESUMABLE: each step keeps its own idempotency key and records
// what it finished in `progress`, so pressing "Try again" after a dropped connection continues where it
// stopped and can never create a duplicate product or count stock twice. Opening stock is written
// through the durable inventory journal, so an unconfirmed receipt also shows up on the Stock page to be
// finished safely.

export const APPAREL_SIZES = ["XS", "S", "M", "L", "XL", "XXL", "XXXL"] as const;
export const SHOE_SIZES = ["36", "37", "38", "39", "40", "41", "42", "43", "44"] as const;

export type NewStockClient = Pick<
  TenantCommerceClient,
  | "createProduct"
  | "setProductStatus"
  | "createVariant"
  | "setVariantOptions"
  | "setVariantPrice"
  | "setVariantCost"
  | "receiveInventory"
  | "adjustInventory"
  | "transferInventory"
  | "setProductCategories"
  | "publishProduct"
>;

export interface NewStockVariant {
  /** Size label shown to shoppers ("M", "42"); null for a one-size item. */
  label: string | null;
  sku: string;
  quantity: number;
  /**
   * The item's own options and name (colour × size grid, 2026-12-17). When set they are used as they are;
   * when absent the item gets its size and the plan's single colour, as before.
   */
  options?: { name: string; value: string }[];
  displayName?: string | null;
}

export interface NewStockPlan {
  /**
   * Add to this product instead of creating one (Add colours & sizes). Its name, brand, category and
   * listing are left as they are.
   */
  productId?: string;
  /** Items already in the shop that get a colour named for them before the new ones are added. */
  recolour?: { variantId: string; options: { name: string; value: string }[] }[];
  brandId: string;
  name: string;
  styleCode?: string;
  currency: string;
  priceMinor: number;
  costMinor: number | null;
  inventoryLocationId: string;
  variants: NewStockVariant[];
  /** One colour for every size of this item, as on the till; blank when it has none. */
  colour?: string;
  /** The most specific category chosen (the subcategory when one is picked). */
  categoryId: string | null;
  publish: boolean;
}

/** What has already been done, so a retry skips it. Owned by the caller (kept across attempts). */
export interface NewStockProgress {
  productId?: string;
  activated?: boolean;
  variants: Record<
    string,
    { variantId?: string; priced?: boolean; costed?: boolean; received?: boolean }
  >;
  categorized?: boolean;
  published?: boolean;
  recoloured?: string[];
}

export type NewStockStep =
  | { kind: "product" }
  | { kind: "variant"; sku: string }
  | { kind: "stock"; sku: string }
  | { kind: "category" }
  | { kind: "publish" };

export interface NewStockResult {
  productId: string;
  totalUnits: number;
  /** Set when the item was created but listing it online failed (non-fatal). */
  publishError?: ClassifiedCommerceError;
}

/** Thrown when a step fails. The plan can be re-run with the same progress + keys to continue. */
export class NewStockStepError extends Error {
  constructor(
    readonly step: NewStockStep,
    readonly error: ClassifiedCommerceError,
  ) {
    super(error.message);
    this.name = "NewStockStepError";
  }
}

function slugSuffix(key: string): string {
  return (
    key
      .toLowerCase()
      .replace(/[^a-z0-9]/g, "")
      .slice(-4) || "item"
  );
}

export function emptyProgress(): NewStockProgress {
  return { variants: {} };
}

/** SKU-safe token: uppercase letters, digits and dashes. */
export function skuToken(value: string): string {
  return value
    .trim()
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

/** Builds the per-size SKUs exactly like the POS: `<STYLE or NAME>-<SIZE>`, or the base for one size. */
export function buildVariants(
  name: string,
  styleCode: string,
  sizes: readonly { size: string; quantity: number }[],
  standardQuantity: number,
  colour = "",
): NewStockVariant[] {
  const named = colour.trim() ? `-${skuToken(colour) || "COLOUR"}` : "";
  const base = `${skuToken(styleCode) || skuToken(name) || "ITEM"}${named}`;
  if (sizes.length === 0)
    return [{ label: null, sku: base, quantity: Math.max(0, standardQuantity) }];
  return sizes.map(({ size, quantity }) => ({
    label: size,
    sku: `${base}-${skuToken(size)}`,
    quantity: Math.max(0, quantity),
  }));
}

/**
 * Stable idempotency key per step: the first attempt mints it, every retry reuses it, so an ambiguous
 * failure can be retried without duplicating anything.
 */
export function createStepKeys(generate: IdempotencyKeyFactory): (step: string) => string {
  const keys = new Map<string, string>();
  return (step) => {
    let key = keys.get(step);
    if (!key) {
      key = generate();
      keys.set(step, key);
    }
    return key;
  };
}

export async function runReceiveNewStock(args: {
  client: NewStockClient;
  journal: InventoryJournal;
  plan: NewStockPlan;
  progress: NewStockProgress;
  keyFor: (step: string) => string;
  onStep?: (step: NewStockStep) => void;
}): Promise<NewStockResult> {
  const { client, journal, plan, progress, keyFor, onStep } = args;

  async function step<T>(info: NewStockStep, run: () => Promise<T>): Promise<T> {
    onStep?.(info);
    try {
      return await run();
    } catch (error) {
      if (error instanceof NewStockStepError) throw error;
      throw new NewStockStepError(info, classifyCommerceError(error));
    }
  }

  // 1. Product (+ activate so it can be sold straight away, as the POS does). An existing product is
  // used as it is.
  if (plan.productId && !progress.productId) {
    progress.productId = plan.productId;
    progress.activated = true;
  }
  if (!progress.productId) {
    const created = await step({ kind: "product" }, () =>
      client.createProduct({
        idempotencyKey: keyFor("product"),
        brandId: plan.brandId,
        name: plan.name,
        // Like the POS, a short suffix keeps the web address unique (names in Arabic slugify to
        // nothing). Derived from this step's key, so a retry sends the identical request.
        slug: `${slugify(plan.name) || "product"}-${slugSuffix(keyFor("product"))}`,
        ...(plan.styleCode ? { styleCode: plan.styleCode } : {}),
      }),
    );
    progress.productId = created.productId;
    progress.activated = created.status === "active";
  }
  const productId = progress.productId;
  if (!progress.activated) {
    await step({ kind: "product" }, () =>
      client.setProductStatus({ idempotencyKey: keyFor("activate"), productId, status: "active" }),
    );
    progress.activated = true;
  }

  // 1b. Pieces already in the shop get the colour named for them, so they sit under it on the website.
  for (const old of plan.recolour ?? []) {
    const recoloured = (progress.recoloured ??= []);
    if (recoloured.includes(old.variantId)) continue;
    await step({ kind: "variant", sku: old.variantId }, () =>
      client.setVariantOptions({
        idempotencyKey: keyFor(`recolour:${old.variantId}`),
        productId,
        variantId: old.variantId,
        options: old.options,
      }),
    );
    recoloured.push(old.variantId);
  }

  const colour = plan.colour?.trim() ?? "";
  // 2. Each size: variant → price → cost → opening stock.
  for (const variant of plan.variants) {
    const done = (progress.variants[variant.sku] ??= {});
    if (!done.variantId) {
      const created = await step({ kind: "variant", sku: variant.sku }, () =>
        client.createVariant({
          idempotencyKey: keyFor(`variant:${variant.sku}`),
          productId,
          sku: variant.sku,
          // Each size MUST carry its option value: a variant without options gets the product's single
          // "default" option signature, so the second size would collide with the first (the API's
          // per-product unique option signature) and the whole add would fail. Same as the POS.
          ...(variant.options
            ? variant.options.length > 0
              ? { displayName: variant.displayName ?? variant.sku, options: variant.options }
              : {}
            : variant.label || colour
              ? {
                  displayName: [variant.label, colour].filter(Boolean).join(" / "),
                  options: [
                    ...(variant.label ? [{ name: "Size", value: variant.label }] : []),
                    ...(colour ? [{ name: "Colour", value: colour }] : []),
                  ],
                }
              : {}),
        }),
      );
      done.variantId = created.variantId;
    }
    const variantId = done.variantId;
    if (!done.priced) {
      await step({ kind: "variant", sku: variant.sku }, () =>
        client.setVariantPrice({
          idempotencyKey: keyFor(`price:${variant.sku}`),
          variantId,
          currency: plan.currency,
          amountMinor: plan.priceMinor,
        }),
      );
      done.priced = true;
    }
    if (!done.costed && plan.costMinor !== null) {
      const unitCostMinor = plan.costMinor;
      await step({ kind: "variant", sku: variant.sku }, () =>
        client.setVariantCost({
          idempotencyKey: keyFor(`cost:${variant.sku}`),
          variantId,
          unitCostMinor,
        }),
      );
      done.costed = true;
    }
    if (!done.received && variant.quantity > 0) {
      await step({ kind: "stock", sku: variant.sku }, () =>
        receiveThroughJournal(client, journal, {
          variantId,
          inventoryLocationId: plan.inventoryLocationId,
          quantity: variant.quantity,
        }),
      );
      done.received = true;
    }
  }

  // 3. Category: a brand-new item, so its category list is exactly the one chosen.
  if (plan.categoryId && !progress.categorized) {
    const categoryId = plan.categoryId;
    await step({ kind: "category" }, () =>
      client.setProductCategories({
        idempotencyKey: keyFor("category"),
        productId,
        categoryIds: [categoryId],
      }),
    );
    progress.categorized = true;
  }

  const totalUnits = plan.variants.reduce((sum, v) => sum + v.quantity, 0);

  // 4. Online listing is secondary: the item is already created and stocked, so a failure here is a
  // warning, never a failure that would tempt the owner to create the item again.
  if (plan.publish && !progress.published) {
    onStep?.({ kind: "publish" });
    try {
      await client.publishProduct({ idempotencyKey: keyFor("publish"), productId });
      progress.published = true;
    } catch (error) {
      return { productId, totalUnits, publishError: classifyCommerceError(error) };
    }
  }

  return { productId, totalUnits };
}

/**
 * One opening-stock receipt through the durable journal: persisted before sending, marked accepted on
 * success and acknowledged. A definitive rejection is recorded; an ambiguous one is left unresolved so
 * the Stock page's recovery panel can finish it with the same key.
 */
async function receiveThroughJournal(
  client: NewStockClient,
  journal: InventoryJournal,
  args: { variantId: string; inventoryLocationId: string; quantity: number },
): Promise<void> {
  const payload = normalizeReceivePayload(args);
  const identity = payloadIdentity(payload);
  const entry =
    (await journal.findEquivalentUnresolved(payload)) ?? (await journal.prepare(payload));
  await journal.markSent(entry.commandKey, identity);
  try {
    const result = await runJournaledCommand(client, entry.payload, entry.commandKey);
    await journal.recordAccepted(entry.commandKey, result, identity);
    await journal.acknowledge(entry.commandKey, identity).catch(() => undefined);
  } catch (error) {
    const classified = classifyCommerceError(error);
    if (describeInventoryWriteError(classified).recovery !== "retry") {
      await journal.recordRejected(entry.commandKey, identity).catch(() => undefined);
    }
    throw error;
  }
}
