import type { MeContextResponse, UnstockedVariantsResponse } from "@shifted/clothing-commerce-sdk";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useI18n } from "../i18n";
import { errorHeading, isRetryable } from "../products/display";
import { useSession } from "../session/SessionProvider";
import { resolveSupplierAdapter } from "../suppliers/adapter";
import { loadAllSuppliers } from "../suppliers/load";
import type { SupplierSummary } from "../suppliers/model";
import {
  Badge,
  EmptyState,
  FilterChips,
  FormSection,
  Notice,
  PageHeader,
  PressableRow,
  PrimaryButton,
  screenList,
  ScrollScreen,
  SearchField,
  type SelectOption,
  SkeletonRows,
  SummaryStrip,
  TextButton,
} from "../ui/components";
import { AppIcon } from "../ui/Icon";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useAsync } from "../ui/useAsync";
import { quarantineLegacyV1 } from "./journal/durable-store";
import { InventoryRecoveryPanel } from "./journal/InventoryRecoveryPanel";
import {
  DEFAULT_LOW_STOCK_THRESHOLD,
  loadAllInventoryWithThreshold,
  loadProductStatuses,
  type InventoryItem,
  type InventoryWithThreshold,
  type ProductStatus,
} from "./load";
import { itemsForScannedCode } from "./scan";
import { StockItemSheet } from "./StockItemSheet";
import { useInventoryJournal } from "./useInventoryJournal";

type UnstockedVariant = UnstockedVariantsResponse["items"][number];

export interface InventoryScreenProps {
  tenantId: string;
  context: MeContextResponse;
  onBack?: () => void;
  /** Open "Receive new stock" (the POS Add-product flow). */
  onReceiveNew?: () => void;
  /** Open the Website / POS stock split (ADR-042). */
  onOpenSplit?: () => void;
  /** "low" opens on the running-low rows (the Home "Running low" tile). Defaults to all stock. */
  initialStockView?: StockView;
}

const ALL_LOCATIONS = "all";

/** "low": live rows at or under the business's running-low level, emptiest first. */
export type StockView = "all" | "low";

export function stockViewFromParam(value: string | string[] | undefined): StockView {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "low" ? "low" : "all";
}

/**
 * Stock — the POS inventory desk on mobile. "Receive new stock" adds a brand-new item with its sizes and
 * quantities; tapping any item opens its actions (Edit details · Restock · Count · Transfer).
 */
export function InventoryScreen({
  tenantId,
  context,
  onReceiveNew,
  onOpenSplit,
  initialStockView,
}: InventoryScreenProps) {
  const { t } = useI18n();
  if (!context.access.inventory.canRead) {
    return (
      <ScrollScreen wide>
        <PageHeader title={t("inventory.title")} icon="warehouse" />
        <Notice
          tone="warning"
          title={t("inventory.accessTitle")}
          message={t("inventory.accessBody")}
        />
      </ScrollScreen>
    );
  }
  return (
    <StockContent
      tenantId={tenantId}
      context={context}
      onReceiveNew={onReceiveNew}
      onOpenSplit={onOpenSplit}
      initialStockView={initialStockView}
    />
  );
}

function StockContent({
  tenantId,
  context,
  onReceiveNew,
  onOpenSplit,
  initialStockView = "all",
}: Omit<InventoryScreenProps, "onBack">) {
  const { styles, colors } = useStyles();
  const { getTenantClient } = useSession();
  const client = getTenantClient(tenantId);
  const { t } = useI18n();
  const { journal, detectLegacy } = useInventoryJournal(tenantId, context);
  // The business's own running-low level (set in the POS), the same one Home uses.
  const load = useCallback(() => loadAllInventoryWithThreshold(client), [client]);
  const { state, reload, refresh, refreshing } = useAsync<InventoryWithThreshold>(load, {
    live: true,
  });
  const LOW_STOCK =
    state.status === "success" ? state.data.lowStockThreshold : DEFAULT_LOW_STOCK_THRESHOLD;
  // Product statuses (to mark archived products). Best effort: without catalog access, or if the read
  // fails, every item is treated as live, exactly as before.
  const canReadCatalog = context.access.catalog.canRead;
  const loadStatuses = useCallback(
    () =>
      canReadCatalog
        ? loadProductStatuses(client).catch(() => new Map<string, ProductStatus>())
        : Promise.resolve(new Map<string, ProductStatus>()),
    [canReadCatalog, client],
  );
  const statuses = useAsync<Map<string, ProductStatus>>(loadStatuses);
  // Sizes on sale that were never received anywhere: they have no stock row, so they get their own list.
  const receiveInto =
    context.access.inventory.write.locations.find((l) => l.canReceive)?.id ?? null;
  const loadUnstocked = useCallback(
    () =>
      canReadCatalog && receiveInto
        ? Promise.resolve()
            .then(() => client.listUnstockedVariants({ inventoryLocationId: receiveInto }))
            .then((response) => response.items)
            .catch(() => [])
        : Promise.resolve([]),
    [canReadCatalog, client, receiveInto],
  );
  const unstocked = useAsync(loadUnstocked);
  const statusOf = useCallback(
    (item: InventoryItem): ProductStatus | undefined =>
      statuses.state.status === "success" ? statuses.state.data.get(item.productId) : undefined,
    [statuses.state],
  );
  const isArchived = useCallback(
    (item: InventoryItem) => statusOf(item) === "archived",
    [statusOf],
  );
  const reloadStatuses = statuses.reload;
  const reloadUnstocked = unstocked.reload;
  const reloadAll = useCallback(() => {
    reload();
    reloadStatuses();
    reloadUnstocked();
  }, [reload, reloadStatuses, reloadUnstocked]);

  const supplierAdapter = useMemo(
    () => (context.access.suppliers?.canRead ? resolveSupplierAdapter(client) : null),
    [client, context.access.suppliers?.canRead],
  );
  const loadSuppliers = useCallback(
    () =>
      supplierAdapter
        ? loadAllSuppliers(supplierAdapter, { status: "active" })
        : Promise.resolve<SupplierSummary[]>([]),
    [supplierAdapter],
  );
  const suppliers = useAsync<SupplierSummary[]>(loadSuppliers);
  const supplierOptions = useMemo<SelectOption[] | undefined>(
    () =>
      suppliers.state.status === "success"
        ? suppliers.state.data.map((s) => ({
            value: s.id,
            label: s.referenceCode ? `${s.name} · ${s.referenceCode}` : s.name,
          }))
        : undefined,
    [suppliers.state],
  );

  const locationNames = useMemo(
    () => new Map(context.access.inventory.locations.map((l) => [l.id, l.name])),
    [context.access.inventory.locations],
  );
  const locationName = useCallback((id: string) => locationNames.get(id) ?? id, [locationNames]);

  // Fail closed: stock changes stay hidden until the recovery journal has been checked.
  const [writesReady, setWritesReady] = useState(false);
  const [storageFailed, setStorageFailed] = useState(false);
  const onAvailabilityChange = useCallback((available: boolean) => {
    setWritesReady(available);
    if (available) setStorageFailed(false);
  }, []);
  const writesAvailable = writesReady && !storageFailed;

  const [selected, setSelected] = useState<InventoryItem | null>(null);
  const [conflictNotice, setConflictNotice] = useState(false);
  const [search, setSearch] = useState("");
  const [location, setLocation] = useState<string>(ALL_LOCATIONS);
  const [stockView, setStockView] = useState<StockView>(initialStockView);

  const onConflict = useCallback(() => {
    setSelected(null);
    setConflictNotice(true);
    reloadAll();
  }, [reloadAll]);

  const items = useMemo(() => (state.status === "success" ? state.data.items : []), [state]);
  const locationsWithStock = useMemo(
    () => [...new Set(items.map((i) => i.inventoryLocationId))],
    [items],
  );
  const visibleItems = useMemo(() => {
    const term = search.trim().toLowerCase();
    const matching = items.filter((item) => {
      if (location !== ALL_LOCATIONS && item.inventoryLocationId !== location) return false;
      if (!term) return true;
      return [
        item.productName,
        item.sku,
        item.barcode ?? "",
        item.optionSummary ?? "",
        locationName(item.inventoryLocationId),
      ].some((v) => v.toLowerCase().includes(term));
    });
    // Archived products sit at the bottom (each group keeps the server's order).
    return [...matching.filter((i) => !isArchived(i)), ...matching.filter(isArchived)];
  }, [isArchived, items, location, locationName, search]);
  // Archived counts as deleted: every total covers live products only.
  const liveItems = visibleItems.filter((item) => !isArchived(item));
  // The same rows the Home "Running low" tile counts: live, at or under the level, emptiest first.
  const lowItems = liveItems
    .filter((item) => item.onHand <= LOW_STOCK)
    .sort((left, right) => left.onHand - right.onHand);
  // Never received at all: the server answers for one location, so drop sizes stocked at another.
  const stockedVariants = new Set(items.map((item) => item.variantId));
  const neverReceived =
    unstocked.state.status === "success"
      ? unstocked.state.data.filter((variant) => !stockedVariants.has(variant.variantId))
      : [];
  const listedItems = stockView === "low" ? lowItems : visibleItems;
  // One item = one product however many sizes/colours it has; each size/colour is a SKU (one row).
  const productCount = new Set(liveItems.map((item) => item.productId)).size;
  const skuCount = new Set(liveItems.map((item) => item.variantId)).size;
  const archivedCount = new Set(visibleItems.filter(isArchived).map((item) => item.productId)).size;
  const units = liveItems.reduce((sum, item) => sum + item.onHand, 0);
  const lowCount = liveItems.filter((item) => item.onHand <= LOW_STOCK).length;

  const canReceiveNew =
    !!onReceiveNew && context.access.inventory.write.canReceive && context.access.catalog.canRead;

  const stockRows = screenList(
    listedItems,
    (item) => `${item.inventoryLocationId}:${item.variantId}`,
    (item) => {
      const key = `${item.inventoryLocationId}:${item.variantId}`;
      const archived = isArchived(item);
      return (
        <PressableRow
          testID={`inventory-row-${key}`}
          density="compact"
          onPress={() => setSelected(item)}
        >
          <View style={[styles.row, archived && styles.archivedRow]}>
            <View style={styles.icon}>
              <AppIcon name="hanger" size={20} color={colors.brand} />
            </View>
            <View style={styles.copy}>
              <Text numberOfLines={2} style={styles.name}>
                {item.productName}
              </Text>
              <Text numberOfLines={1} style={styles.meta}>
                {[item.optionSummary, item.sku, locationName(item.inventoryLocationId)]
                  .filter(Boolean)
                  .join(" · ")}
              </Text>
            </View>
            {archived ? (
              <Badge
                label={t("stock.archived")}
                tone="neutral"
                testID={`inventory-archived-${key}`}
              />
            ) : null}
            <Badge
              label={String(item.onHand)}
              tone={
                archived
                  ? "neutral"
                  : item.onHand === 0
                    ? "danger"
                    : item.onHand <= LOW_STOCK
                      ? "warning"
                      : "neutral"
              }
              testID={`inventory-onhand-${key}`}
            />
          </View>
        </PressableRow>
      );
    },
  );

  return (
    <ScrollScreen
      wide
      onRefresh={refresh}
      refreshing={refreshing}
      list={state.status === "success" && listedItems.length > 0 ? stockRows : undefined}
    >
      <PageHeader title={t("inventory.title")} icon="warehouse" />

      {canReceiveNew && onReceiveNew ? (
        <PrimaryButton
          testID="stock-receive-new"
          icon="package-variant-plus"
          label={t("receive.title")}
          onPress={onReceiveNew}
        />
      ) : null}
      {onOpenSplit && context.access.inventory.locations.length > 0 ? (
        <PrimaryButton
          testID="stock-open-split"
          icon="call-split"
          variant="secondary"
          label={t("split.entry")}
          onPress={onOpenSplit}
        />
      ) : null}

      {conflictNotice ? (
        <Notice
          testID="inventory-concurrency-notice"
          tone="warning"
          title={t("inventory.changedTitle")}
          message={t("inventory.changedBody")}
          action={
            <PrimaryButton
              label={t("common.dismiss")}
              variant="secondary"
              onPress={() => setConflictNotice(false)}
            />
          }
        />
      ) : null}

      {state.status === "success" ? (
        <InventoryRecoveryPanel
          journal={journal}
          client={client}
          items={state.data.items}
          locations={context.access.inventory.locations}
          onResolved={reload}
          detectLegacy={detectLegacy}
          quarantineLegacy={quarantineLegacyV1}
          onAvailabilityChange={onAvailabilityChange}
        />
      ) : null}
      {storageFailed ? (
        <Notice
          testID="inventory-writes-unavailable"
          tone="danger"
          title={t("invOps.storagePausedTitle")}
          message={t("invOps.storagePausedMsg")}
        />
      ) : null}

      {state.status === "loading" ? <SkeletonRows testID="inventory-loading" /> : null}
      {state.status === "error" ? (
        <Notice
          tone="danger"
          title={errorHeading(state.error.kind)}
          message={state.error.message}
          action={
            isRetryable(state.error.kind) ? (
              <PrimaryButton label={t("common.tryAgain")} icon="refresh" onPress={reload} />
            ) : undefined
          }
        />
      ) : null}

      {state.status === "success" && items.length === 0 ? (
        <EmptyState
          icon="package-variant-closed"
          title={t("inventory.emptyTitle")}
          message={t("inventory.emptyBody")}
        />
      ) : null}

      {state.status === "success" && items.length > 0 ? (
        <>
          {locationsWithStock.length > 1 ? (
            <FilterChips
              testIDPrefix="stock-location"
              selected={location}
              onSelect={setLocation}
              options={[
                { value: ALL_LOCATIONS, label: t("stock.allLocations") },
                ...locationsWithStock.map((id) => ({ value: id, label: locationName(id) })),
              ]}
            />
          ) : null}
          <FilterChips<StockView>
            testIDPrefix="stock-view"
            selected={stockView}
            onSelect={setStockView}
            options={[
              { value: "all", label: t("stock.viewAll"), icon: "format-list-bulleted" },
              {
                value: "low",
                label: t("stock.viewLow"),
                icon: "alert-circle-outline",
                count: lowCount,
              },
            ]}
          />
          <SearchField
            value={search}
            onChangeText={setSearch}
            placeholder={t("inventory.searchPlaceholder")}
            testID="inventory-search"
            onScan={(code) => {
              // A tag that belongs to a single stock row opens it straight away.
              const exact = itemsForScannedCode(
                items,
                code,
                location === ALL_LOCATIONS ? null : location,
              );
              if (exact.length === 1) setSelected(exact[0]!);
            }}
          />
          <SummaryStrip
            testID="inventory-summary"
            items={[
              { label: t("stock.items"), value: String(productCount), icon: "hanger" },
              { label: t("stock.skus"), value: String(skuCount), icon: "barcode", tone: "neutral" },
              {
                label: t("stock.units"),
                value: String(units),
                icon: "package-variant",
                tone: "accent",
              },
              { label: t("stock.low"), value: String(lowCount), icon: "alert-circle-outline" },
            ]}
          />
          {stockView === "low" ? (
            <Text style={styles.archivedNote} testID="inventory-low-note">
              {t("stock.lowNote", { count: LOW_STOCK })}
            </Text>
          ) : null}
          {archivedCount > 0 && stockView === "all" ? (
            <Text style={styles.archivedNote} testID="inventory-archived-note">
              {t("stock.archivedNote", { count: archivedCount })}
            </Text>
          ) : null}

          {stockView === "low" && lowItems.length === 0 && !search.trim() ? (
            <EmptyState
              icon="check-circle-outline"
              title={t("stock.noLowTitle")}
              message={t("stock.noLowBody", { count: LOW_STOCK })}
              action={
                <PrimaryButton
                  label={t("stock.viewAll")}
                  icon="format-list-bulleted"
                  variant="secondary"
                  onPress={() => setStockView("all")}
                />
              }
            />
          ) : listedItems.length === 0 ? (
            <EmptyState
              icon="magnify"
              title={t("inventory.noMatchTitle")}
              message={t("inventory.noMatchBody")}
              action={
                <PrimaryButton
                  label={t("inventory.clearSearch")}
                  icon="close-circle-outline"
                  onPress={() => {
                    setSearch("");
                    setLocation(ALL_LOCATIONS);
                  }}
                />
              }
            />
          ) : null}
        </>
      ) : null}

      {neverReceived.length > 0 && stockView === "all" ? (
        <UnstockedList
          items={neverReceived}
          search={search}
          onOpen={(variant) =>
            setSelected({
              variantId: variant.variantId,
              productId: variant.productId,
              productName: variant.productName,
              sku: variant.sku,
              inventoryLocationId: receiveInto!,
              onHand: 0,
              version: 0,
              barcode: variant.barcode,
            } as InventoryItem)
          }
        />
      ) : null}

      <StockItemSheet
        // Remount on every open so the sheet always starts at the action menu.
        key={selected ? `${selected.inventoryLocationId}:${selected.variantId}` : "closed"}
        item={selected}
        client={client}
        journal={journal}
        write={context.access.inventory.write}
        canEditDetails={context.access.catalog.canRead}
        neverStocked={
          selected !== null && !items.some((item) => item.variantId === selected.variantId)
        }
        productStatus={selected ? statusOf(selected) : undefined}
        locationName={locationName}
        suppliers={supplierOptions}
        writesAvailable={writesAvailable}
        onClose={() => setSelected(null)}
        onChanged={reloadAll}
        onConcurrencyConflict={onConflict}
        onStorageUnavailable={() => setStorageFailed(true)}
      />
    </ScrollScreen>
  );
}

const UNSTOCKED_SHOWN = 5;

/** "Not received yet": tap one to receive its first pieces. */
function UnstockedList({
  items,
  search,
  onOpen,
}: {
  items: readonly UnstockedVariant[];
  search: string;
  onOpen: (variant: UnstockedVariant) => void;
}) {
  const { styles } = useStyles();
  const { t } = useI18n();
  const [all, setAll] = useState(false);
  const term = search.trim().toLowerCase();
  const matching = term
    ? items.filter((item) =>
        [item.productName, item.sku, item.barcode ?? "", item.optionSummary ?? ""].some((value) =>
          value.toLowerCase().includes(term),
        ),
      )
    : items;
  if (matching.length === 0) return null;
  return (
    <FormSection
      title={t("stock.unstockedTitle", { count: matching.length })}
      description={t("stock.unstockedBody")}
      icon="package-variant"
    >
      {(all ? matching : matching.slice(0, UNSTOCKED_SHOWN)).map((item) => (
        <PressableRow
          key={item.variantId}
          density="compact"
          testID={`unstocked-${item.variantId}`}
          onPress={() => onOpen(item)}
        >
          <View style={styles.copy}>
            <Text numberOfLines={2} style={styles.name}>
              {item.productName}
            </Text>
            <Text numberOfLines={1} style={styles.meta}>
              {[item.optionSummary, item.sku].filter(Boolean).join(" · ")}
            </Text>
          </View>
        </PressableRow>
      ))}
      {!all && matching.length > UNSTOCKED_SHOWN ? (
        <TextButton
          label={t("stock.unstockedAll", { count: matching.length })}
          testID="unstocked-show-all"
          onPress={() => setAll(true)}
        />
      ) : null}
    </FormSection>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    row: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    icon: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    copy: { flex: 1, minWidth: 0, gap: 2 },
    name: { color: colors.ink, ...typography.cardTitle },
    meta: { color: colors.inkMuted, ...typography.caption },
    archivedRow: { opacity: 0.55 },
    archivedNote: { color: colors.inkMuted, ...typography.caption },
  });
  return { colors, styles };
});
