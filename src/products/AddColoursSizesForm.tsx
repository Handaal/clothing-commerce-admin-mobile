import type {
  MeContextResponse,
  ProductDetailResponse,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useMemo, useRef, useState } from "react";
import { StyleSheet, View } from "react-native";

import { formatMinorToInput, parseAmountToMinor } from "../catalog/money";
import { describeCatalogWriteError } from "../catalog/write-errors";
import { OPERATING_CURRENCY } from "../commerce/currency";
import { useI18n } from "../i18n";
import {
  addName,
  cellKey,
  existingGrid,
  planGridVariants,
  withOptionNames,
} from "../inventory/colour-size-grid";
import type { IdempotencyKeyFactory } from "../inventory/idempotency";
import {
  APPAREL_SIZES,
  createStepKeys,
  emptyProgress,
  NewStockStepError,
  runReceiveNewStock,
  SHOE_SIZES,
  type NewStockProgress,
} from "../inventory/receive-new-stock";
import { ColourSizeGrid, InlineAdd, SizeGroup } from "../inventory/stock-form-parts";
import { useInventoryJournal } from "../inventory/useInventoryJournal";
import { describeInventoryWriteError } from "../inventory/write-errors";
import { useSession } from "../session/SessionProvider";
import {
  Notice,
  PrimaryButton,
  SectionHeading,
  SelectField,
  type SelectOption,
  TextField,
} from "../ui/components";
import { useToast } from "../ui/Toast";
import { spacing } from "../ui/theme";

/**
 * Add colours and sizes to a product that already exists (owner request 2026-12-17), the same as the POS:
 * a new colour of the jacket joins the same product (same website card, next barcodes) instead of becoming
 * a second product. Saving can be retried safely: every step keeps its key and its progress.
 */
export function AddColoursSizesForm(props: {
  tenantId: string;
  client: TenantCommerceClient;
  data: ProductDetailResponse;
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
}) {
  const { state } = useSession();
  if (state.phase !== "ready") return null;
  return <AddColoursSizes {...props} context={state.context} />;
}

function AddColoursSizes({
  tenantId,
  client,
  data,
  generateKey,
  reload,
  context,
}: {
  tenantId: string;
  client: TenantCommerceClient;
  data: ProductDetailResponse;
  generateKey: IdempotencyKeyFactory;
  reload: () => void;
  context: MeContextResponse;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const { journal } = useInventoryJournal(tenantId, context);
  const grid = useMemo(() => existingGrid(data), [data]);
  const locationOptions = useMemo<SelectOption[]>(
    () =>
      context.access.inventory.write.locations
        .filter((location) => location.canReceive)
        .map((location) => ({ value: location.id, label: location.name })),
    [context.access.inventory.write.locations],
  );
  const startPrice = data.prices.find((price) => price.currency === OPERATING_CURRENCY);

  const [colours, setColours] = useState<string[]>([]);
  const [extraSizes, setExtraSizes] = useState<string[]>([]);
  const [customSize, setCustomSize] = useState("");
  const [quantities, setQuantities] = useState<Record<string, string>>({});
  const [existingColour, setExistingColour] = useState("");
  const [price, setPrice] = useState(startPrice ? formatMinorToInput(startPrice.amountMinor) : "");
  const [cost, setCost] = useState("");
  const [locationId, setLocationId] = useState<string | null>(locationOptions[0]?.value ?? null);
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const progressRef = useRef<NewStockProgress>(emptyProgress());
  const keysRef = useRef(createStepKeys(generateKey));

  const namedExisting = existingColour.trim();
  const offerExistingColour = grid.colours.length === 0 && grid.withoutColour.length > 0;
  const lockedColours = [
    ...grid.colours,
    ...(offerExistingColour && namedExisting ? [namedExisting] : []),
  ];
  const isLocked = (colour: string) =>
    lockedColours.some((locked) => locked.toLowerCase() === colour.toLowerCase());
  const allColours = [...lockedColours, ...colours.filter((colour) => !isLocked(colour))];
  const sizes = extraSizes.reduce((list, size) => addName(list, size), grid.sizes);
  const existingCells = new Set(grid.cells);
  if (offerExistingColour && namedExisting)
    for (const size of [...grid.sizes, null])
      if (existingCells.delete(cellKey(null, size)))
        existingCells.add(cellKey(namedExisting, size));
  const planned = withOptionNames(
    planGridVariants({
      base: data.product.styleCode ?? data.product.name,
      colours: allColours,
      sizes,
      quantities,
      existingCells,
      takenSkus: grid.skus,
    }),
    grid,
  );
  const totalUnits = planned.reduce((sum, variant) => sum + variant.quantity, 0);

  const toggleSize = (size: string) => {
    if (grid.sizes.some((s) => s.toLowerCase() === size.toLowerCase())) return;
    setExtraSizes((current) =>
      current.includes(size) ? current.filter((s) => s !== size) : [...current, size],
    );
  };
  const extraCustom = extraSizes.filter(
    (size) => !APPAREL_SIZES.includes(size as never) && !SHOE_SIZES.includes(size as never),
  );

  async function save() {
    if (busy) return;
    if (planned.length === 0) return setProblem(t("grid.errNothing"));
    const priceParsed = parseAmountToMinor(price);
    if (!priceParsed.ok || priceParsed.amountMinor <= 0) return setProblem(t("receive.errPrice"));
    const costParsed = cost.trim() ? parseAmountToMinor(cost) : null;
    if (costParsed && (!costParsed.ok || costParsed.amountMinor < 0))
      return setProblem(t("receive.errCost"));
    if (totalUnits > 0 && !locationId) return setProblem(t("receive.errLocation"));
    setProblem(null);
    setBusy(true);
    try {
      await runReceiveNewStock({
        client,
        journal,
        progress: progressRef.current,
        keyFor: keysRef.current,
        plan: {
          productId: data.product.id,
          ...(offerExistingColour && namedExisting
            ? {
                recolour: grid.withoutColour.map((old) => ({
                  variantId: old.variantId,
                  options: [...old.options, { name: grid.colourName, value: namedExisting }],
                })),
              }
            : {}),
          brandId: data.product.brandId,
          name: data.product.name,
          currency: OPERATING_CURRENCY,
          priceMinor: priceParsed.amountMinor,
          costMinor: costParsed && costParsed.ok ? costParsed.amountMinor : null,
          inventoryLocationId: locationId ?? "",
          variants: planned.map((variant) => ({
            label: variant.size,
            sku: variant.sku,
            quantity: variant.quantity,
            options: variant.options,
            displayName: variant.displayName,
          })),
          categoryId: null,
          publish: false,
        },
      });
      toast.success(t("grid.added", { count: planned.length, name: data.product.name }));
      progressRef.current = emptyProgress();
      keysRef.current = createStepKeys(generateKey);
      setColours([]);
      setExtraSizes([]);
      setQuantities({});
      setExistingColour("");
      reload();
    } catch (error) {
      if (error instanceof NewStockStepError) {
        const described =
          error.step.kind === "stock"
            ? describeInventoryWriteError(error.error)
            : describeCatalogWriteError(error.error);
        setProblem(`${described.message} ${t("receive.resumeHint")}`);
      } else setProblem(t("err.unknown"));
    } finally {
      setBusy(false);
    }
  }

  return (
    <View style={styles.body} testID="add-colours-sizes">
      <SectionHeading title={t("grid.addTitle")} detail={t("grid.addDetail")} />
      {offerExistingColour ? (
        <TextField
          label={t("grid.existingColour", { count: grid.withoutColour.length })}
          value={existingColour}
          onChangeText={busy ? () => undefined : setExistingColour}
          placeholder={t("receive.colourExample")}
          hint={t("grid.existingColourHint")}
          testID="grid-existing-colour"
        />
      ) : null}
      <SizeGroup
        title={t("receive.clothingSizes")}
        sizes={[...APPAREL_SIZES, ...extraCustom]}
        selected={sizes}
        onToggle={busy ? () => undefined : toggleSize}
      />
      <SizeGroup
        title={t("receive.shoeSizes")}
        sizes={[...SHOE_SIZES]}
        selected={sizes}
        onToggle={busy ? () => undefined : toggleSize}
      />
      {busy ? null : (
        <InlineAdd
          value={customSize}
          onChange={setCustomSize}
          onAdd={() => {
            const size = customSize.trim().toUpperCase();
            if (size) setExtraSizes((current) => addName(current, size));
            setCustomSize("");
          }}
          placeholder={t("receive.customSize")}
          label={t("receive.add")}
          testID="grid-custom-size"
        />
      )}
      <ColourSizeGrid
        colours={allColours}
        onColoursChange={(next) => setColours(next.filter((colour) => !isLocked(colour)))}
        lockedColours={lockedColours}
        sizes={sizes}
        quantities={quantities}
        onQuantityChange={(key, value) => setQuantities((c) => ({ ...c, [key]: value }))}
        existingCells={existingCells}
        disabled={busy}
        testID="product-grid"
      />
      <View style={styles.twoCol}>
        <View style={styles.col}>
          <TextField
            label={t("receive.price", { currency: OPERATING_CURRENCY })}
            value={price}
            onChangeText={busy ? () => undefined : setPrice}
            placeholder="0.00"
            testID="grid-price"
          />
        </View>
        <View style={styles.col}>
          <TextField
            label={t("receive.cost", { currency: OPERATING_CURRENCY })}
            value={cost}
            onChangeText={busy ? () => undefined : setCost}
            placeholder="0.00"
            testID="grid-cost"
          />
        </View>
      </View>
      {locationOptions.length > 0 ? (
        <SelectField
          label={t("receive.location")}
          options={locationOptions}
          selected={locationId}
          onSelect={busy ? () => undefined : setLocationId}
          testIDPrefix="grid-location"
        />
      ) : null}
      {problem ? <Notice tone="warning" message={problem} testID="grid-problem" /> : null}
      <PrimaryButton
        label={busy ? t("receive.saving") : t("grid.save", { count: planned.length })}
        icon="plus"
        testID="grid-save"
        disabled={busy || planned.length === 0}
        onPress={() => void save()}
      />
    </View>
  );
}

const styles = StyleSheet.create({
  body: { gap: spacing.md },
  twoCol: { flexDirection: "row", gap: spacing.md },
  col: { flex: 1, minWidth: 0 },
});
