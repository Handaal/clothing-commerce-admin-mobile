import type {
  CustomerDue,
  OrderListResponse,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useCallback } from "react";
import { StyleSheet, Text, View } from "react-native";

import { directionalIcon, endAlign, useI18n } from "../i18n";
import { DEFAULT_LOW_STOCK_THRESHOLD, type InventoryWithThreshold } from "../inventory/load";
import { formatOrderDate } from "../orders/display";
import { formatMoneyMinor } from "../products/display";
import { formatDate } from "../i18n/format-date";
import type { SupplierAdapter } from "../suppliers/adapter";
import type { SupplierDue } from "../suppliers/ledger";
import {
  Divider,
  LoadingBlock,
  SectionHeading,
  Surface,
  TextButton,
  webLift,
} from "../ui/components";
import { AppIcon, type AppIconName } from "../ui/Icon";
import { spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useAsync, type AsyncState } from "../ui/useAsync";
import { PressableScale } from "../ui/PressableScale";
import { useRowMotion } from "../ui/animated";
import {
  loadCustomerDuesSignal,
  loadInventorySignal,
  loadOrdersToShip,
  loadProductStatusSignal,
  lowStockRows,
} from "./signals";

const HOME_LIST_LIMIT = 3;

interface HomeOperationalFocusProps {
  client: TenantCommerceClient;
  canReadOrders: boolean;
  canReadInventory: boolean;
  /** Lets archived products be left out of the running-low list (as the Stock screen does). */
  canReadCatalog?: boolean;
  supplierAdapter: SupplierAdapter | null;
  onOpenOrder: (orderId: string) => void;
  onOpenOrders: () => void;
  onOpenInventory: () => void;
  onOpenSupplier: (supplierId: string) => void;
  onOpenSuppliers: () => void;
  /** Customers who owe installment balances (orders.read). Omit to hide the section. */
  onOpenCustomer?: (customerId: string) => void;
  onOpenCustomers?: () => void;
}

interface PlacedOrdersSnapshot {
  items: OrderListResponse["items"];
  hasMore: boolean;
  /**
   * "toShip": website orders still to ship, oldest first (SDK 0.51 list status), with their total.
   * "placed": an older server without that status — the latest placed orders, as before.
   */
  mode: "toShip" | "placed";
  total: number;
}

/**
 * Compact operational signals for the owner dashboard. Every value comes from an existing SDK read;
 * the low-stock threshold is the business's saved setting, carried by the inventory list response.
 */
export function HomeOperationalFocus({
  client,
  canReadOrders,
  canReadInventory,
  canReadCatalog = false,
  supplierAdapter,
  onOpenOrder,
  onOpenOrders,
  onOpenInventory,
  onOpenSupplier,
  onOpenSuppliers,
  onOpenCustomer,
  onOpenCustomers,
}: HomeOperationalFocusProps) {
  const { styles } = useStyles();
  const { t } = useI18n();
  // The owner's first job on Home is the website orders waiting to be packed and shipped (POS sales
  // are already complete at the till). Falls back to the latest placed orders on an older server.
  const loadPlacedOrders = useCallback(async (): Promise<PlacedOrdersSnapshot> => {
    if (!canReadOrders) return { items: [], hasMore: false, mode: "placed", total: 0 };
    const { items: queue, supported } = await loadOrdersToShip(client);
    if (supported) {
      return {
        items: queue.slice(0, HOME_LIST_LIMIT),
        hasMore: queue.length > HOME_LIST_LIMIT,
        mode: "toShip",
        total: queue.length,
      };
    }
    const response = await client.listOrders({ status: "placed", limit: HOME_LIST_LIMIT });
    return {
      items: response.items,
      hasMore: response.pageInfo.hasMore,
      mode: "placed",
      total: response.items.length,
    };
  }, [canReadOrders, client]);
  const loadInventory = useCallback(
    (): Promise<InventoryWithThreshold> =>
      canReadInventory
        ? Promise.all([
            loadInventorySignal(client),
            loadProductStatusSignal(client, canReadCatalog),
          ]).then(([data, statuses]) => ({
            items: lowStockRows(data, statuses),
            lowStockThreshold: data.lowStockThreshold,
          }))
        : Promise.resolve<InventoryWithThreshold>({
            items: [],
            lowStockThreshold: DEFAULT_LOW_STOCK_THRESHOLD,
          }),
    [canReadCatalog, canReadInventory, client],
  );
  const loadSupplierDues = useCallback(
    () => (supplierAdapter ? supplierAdapter.supplierDues() : Promise.resolve<SupplierDue[]>([])),
    [supplierAdapter],
  );

  const showCustomerDues = canReadOrders && onOpenCustomer !== undefined;
  const loadCustomerDues = useCallback(
    async (): Promise<CustomerDue[]> => (showCustomerDues ? loadCustomerDuesSignal(client) : []),
    [client, showCustomerDues],
  );
  const customerDues = useAsync(loadCustomerDues, { live: true });
  const orders = useAsync(loadPlacedOrders, { live: true });
  const inventory = useAsync(loadInventory, { live: true });
  const dues = useAsync(loadSupplierDues, { live: true });

  const hasAnyDomain = canReadOrders || canReadInventory || supplierAdapter !== null;
  // A balance group with nothing owed adds only a "nothing here" line, so it stays hidden.
  const customerDuesEmpty =
    customerDues.state.status === "success" &&
    customerDues.state.data.every((due) => due.outstandingMinor <= 0);
  const supplierDuesEmpty =
    dues.state.status === "success" && dues.state.data.every((due) => due.outstandingMinor <= 0);
  const showCustomerGroup = showCustomerDues && !customerDuesEmpty;
  const showSupplierGroup = supplierAdapter !== null && !supplierDuesEmpty;
  if (!hasAnyDomain) return null;

  return (
    <View style={styles.section}>
      <SectionHeading title={t("home.operationalFocus")} />
      <Surface style={styles.focusSurface}>
        {canReadOrders ? (
          <OperationalGroup
            icon="receipt-text-outline"
            title={
              orders.state.status === "success" && orders.state.data.mode === "toShip"
                ? orders.state.data.total > 0
                  ? t("home.ordersToShipCount", { count: orders.state.data.total })
                  : t("home.ordersToShip")
                : t("home.placedOrders")
            }
            actionLabel={t("home.viewAllOrders")}
            onAction={onOpenOrders}
          >
            <OrdersContent state={orders.state} onOpenOrder={onOpenOrder} />
          </OperationalGroup>
        ) : null}

        {canReadOrders && canReadInventory ? <Divider style={styles.divider} /> : null}

        {canReadInventory ? (
          <OperationalGroup
            icon="package-variant-closed"
            title={t("home.lowStockTitle")}
            actionLabel={t("home.openInventory")}
            onAction={onOpenInventory}
          >
            <InventoryContent state={inventory.state} />
          </OperationalGroup>
        ) : null}

        {showCustomerGroup ? (
          <>
            <Divider style={styles.divider} />
            <OperationalGroup
              icon="cash-clock"
              title={t("home.customerDues")}
              actionLabel={t("home.openCustomers")}
              onAction={onOpenCustomers ?? (() => undefined)}
            >
              <CustomerDuesContent
                state={customerDues.state}
                onOpenCustomer={onOpenCustomer ?? (() => undefined)}
              />
            </OperationalGroup>
          </>
        ) : null}

        {(canReadOrders || canReadInventory) && showSupplierGroup ? (
          <Divider style={styles.divider} />
        ) : null}

        {showSupplierGroup && supplierAdapter ? (
          <OperationalGroup
            icon="truck-outline"
            title={t("home.supplierDues")}
            actionLabel={t("home.openSuppliers")}
            onAction={onOpenSuppliers}
          >
            <SupplierDuesContent state={dues.state} onOpenSupplier={onOpenSupplier} />
          </OperationalGroup>
        ) : null}
      </Surface>
    </View>
  );
}

function OperationalGroup({
  icon,
  title,
  actionLabel,
  onAction,
  children,
}: {
  icon: AppIconName;
  title: string;
  actionLabel: string;
  onAction: () => void;
  children: React.ReactNode;
}) {
  const { styles, colors } = useStyles();
  const { isRTL } = useI18n();
  return (
    <View style={styles.group}>
      <View style={styles.groupHeader}>
        <View style={styles.groupTitleRow}>
          <View style={styles.groupIcon}>
            <AppIcon name={icon} size={18} color={colors.inkMuted} />
          </View>
          <Text style={styles.groupTitle}>{title}</Text>
        </View>
        <TextButton
          label={actionLabel}
          icon={directionalIcon("arrow-right", isRTL)}
          onPress={onAction}
        />
      </View>
      {children}
    </View>
  );
}

function OrdersContent({
  state,
  onOpenOrder,
}: {
  state: AsyncState<PlacedOrdersSnapshot>;
  onOpenOrder: (orderId: string) => void;
}) {
  const { styles } = useStyles();
  const { t } = useI18n();
  if (state.status === "loading")
    return <LoadingBlock variant="rows" label={t("home.loadingPlacedOrders")} />;
  if (state.status === "error") return <CompactUnavailable />;
  if (state.data.items.length === 0) {
    return (
      <CompactEmpty
        message={state.data.mode === "toShip" ? t("home.noOrdersToShip") : t("home.noPlacedOrders")}
      />
    );
  }
  return (
    <View style={styles.compactList}>
      {state.data.items.slice(0, HOME_LIST_LIMIT).map((order) => (
        <CompactPressableRow
          key={order.id}
          testID={`home-order-${order.id}`}
          title={order.orderNumber}
          detail={
            state.data.mode === "toShip"
              ? [order.customerName, order.deliveryCity, formatOrderDate(order.placedAt)]
                  .filter(Boolean)
                  .join(" · ")
              : t("home.orderMeta", {
                  channel: order.channel.toUpperCase(),
                  date: formatOrderDate(order.placedAt),
                })
          }
          trailing={formatMoneyMinor(order.totalMinor, order.currency)}
          onPress={() => onOpenOrder(order.id)}
        />
      ))}
      {state.data.hasMore ? (
        <Text style={styles.moreHint}>
          {state.data.mode === "toShip" ? t("home.moreOrdersToShip") : t("home.morePlacedOrders")}
        </Text>
      ) : null}
    </View>
  );
}

function InventoryContent({ state }: { state: AsyncState<InventoryWithThreshold> }) {
  const { styles } = useStyles();
  const { t } = useI18n();
  if (state.status === "loading")
    return <LoadingBlock variant="rows" label={t("home.loadingLowStock")} />;
  if (state.status === "error") return <CompactUnavailable />;
  const { lowStockThreshold } = state.data;
  const lowStock = state.data.items
    .filter((item) => item.onHand <= lowStockThreshold)
    .sort((left, right) => left.onHand - right.onHand)
    .slice(0, HOME_LIST_LIMIT);
  if (lowStock.length === 0) return <CompactEmpty message={t("home.noLowStockRows")} />;
  return (
    <View style={styles.compactList}>
      {lowStock.map((item) => (
        <View key={`${item.inventoryLocationId}:${item.variantId}`} style={styles.compactRow}>
          <View style={styles.rowCopy}>
            <Text numberOfLines={1} style={styles.rowTitle}>
              {item.productName}
            </Text>
            <Text numberOfLines={1} style={styles.rowDetail}>
              {item.sku}
            </Text>
          </View>
          <Text style={[styles.rowTrailing, item.onHand === 0 && styles.rowTrailingDanger]}>
            {t("home.unitsRemaining", { count: item.onHand })}
          </Text>
        </View>
      ))}
      <Text style={styles.thresholdNote}>
        {t("home.lowStockThresholdNote", { count: lowStockThreshold })}
      </Text>
    </View>
  );
}

/** Overdue first (promised date passed), then the biggest balances. */
function CustomerDuesContent({
  state,
  onOpenCustomer,
}: {
  state: AsyncState<CustomerDue[]>;
  onOpenCustomer: (customerId: string) => void;
}) {
  const { styles } = useStyles();
  const { t } = useI18n();
  if (state.status === "loading")
    return <LoadingBlock variant="rows" label={t("home.loadingCustomerDues")} />;
  if (state.status === "error") return <CompactUnavailable />;
  const owing = state.data
    .filter((due) => due.outstandingMinor > 0)
    .sort(
      (left, right) =>
        Number(right.isOverdue) - Number(left.isOverdue) ||
        right.outstandingMinor - left.outstandingMinor,
    );
  if (owing.length === 0) return <CompactEmpty message={t("home.noCustomerDues")} />;
  const overdue = owing.filter((due) => due.isOverdue).length;
  return (
    <View style={styles.compactList}>
      {overdue > 0 ? (
        <Text style={styles.overdueNote} testID="home-customer-overdue-count">
          {t("home.customersOverdue", { count: overdue })}
        </Text>
      ) : null}
      {owing.slice(0, HOME_LIST_LIMIT).map((due) => (
        <CompactPressableRow
          key={due.customerId}
          testID={`home-customer-due-${due.customerId}`}
          title={due.customerName}
          detail={
            due.isOverdue
              ? t("home.customerOverdue")
              : due.nextDueDate
                ? t("home.customerPayBy", { date: formatDate(due.nextDueDate) })
                : due.phone
          }
          trailing={formatMoneyMinor(due.outstandingMinor, due.currency ?? "EGP")}
          onPress={() => onOpenCustomer(due.customerId)}
        />
      ))}
    </View>
  );
}

function SupplierDuesContent({
  state,
  onOpenSupplier,
}: {
  state: AsyncState<SupplierDue[]>;
  onOpenSupplier: (supplierId: string) => void;
}) {
  const { styles } = useStyles();
  const { t } = useI18n();
  if (state.status === "loading")
    return <LoadingBlock variant="rows" label={t("home.loadingSupplierDues")} />;
  if (state.status === "error") return <CompactUnavailable />;
  const outstanding = state.data
    .filter((due) => due.outstandingMinor > 0)
    .sort((left, right) => right.outstandingMinor - left.outstandingMinor)
    .slice(0, HOME_LIST_LIMIT);
  if (outstanding.length === 0) return <CompactEmpty message={t("home.noSupplierDues")} />;
  return (
    <View style={styles.compactList}>
      {outstanding.map((due) => (
        <CompactPressableRow
          key={`${due.supplierId}:${due.currency}`}
          testID={`home-supplier-due-${due.supplierId}`}
          title={due.supplierName}
          detail={due.supplierCode ?? t("home.supplierBalance")}
          trailing={formatMoneyMinor(due.outstandingMinor, due.currency)}
          onPress={() => onOpenSupplier(due.supplierId)}
        />
      ))}
    </View>
  );
}

function CompactPressableRow({
  testID,
  title,
  detail,
  trailing,
  onPress,
}: {
  testID: string;
  title: string;
  detail: string;
  trailing: string;
  onPress: () => void;
}) {
  const { styles, colors } = useStyles();
  const { isRTL, dir } = useI18n();
  const motion = useRowMotion();
  return (
    <PressableScale
      {...motion}
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      {...webLift}
      style={({ pressed }) => [styles.compactRow, { direction: dir }, pressed && styles.pressed]}
    >
      <View style={styles.rowCopy}>
        <Text numberOfLines={1} style={styles.rowTitle}>
          {title}
        </Text>
        <Text numberOfLines={1} style={styles.rowDetail}>
          {detail}
        </Text>
      </View>
      <Text style={[styles.rowTrailing, { textAlign: endAlign(isRTL) }]}>{trailing}</Text>
      <AppIcon name={directionalIcon("chevron-right", isRTL)} size={19} color={colors.inkSubtle} />
    </PressableScale>
  );
}

function CompactEmpty({ message }: { message: string }) {
  const { styles, colors } = useStyles();
  return (
    <View style={styles.compactMessage}>
      <AppIcon name="check-circle-outline" size={18} color={colors.success} />
      <Text style={styles.compactMessageText}>{message}</Text>
    </View>
  );
}

function CompactUnavailable() {
  const { styles, colors } = useStyles();
  const { t } = useI18n();
  return (
    <View style={styles.compactMessage}>
      <AppIcon name="cloud-alert-outline" size={18} color={colors.warning} />
      <Text style={styles.compactMessageText}>{t("home.signalUnavailable")}</Text>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    section: { gap: spacing.md },
    focusSurface: { paddingVertical: spacing.sm, gap: 0 },
    group: { gap: spacing.xs },
    groupHeader: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    groupTitleRow: {
      flex: 1,
      minWidth: 0,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
    },
    groupIcon: { width: 24, alignItems: "center", justifyContent: "center" },
    groupTitle: { flexShrink: 1, color: colors.ink, ...typography.cardTitle },
    divider: { marginVertical: spacing.sm },
    compactList: { gap: 0 },
    overdueNote: {
      ...typography.caption,
      color: colors.danger,
      fontWeight: "700",
      paddingVertical: spacing.xs,
    },
    compactRow: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.borderSoft,
    },
    rowCopy: { flex: 1, minWidth: 0, gap: 2 },
    rowTitle: { color: colors.ink, ...typography.bodySmall, fontWeight: "800" },
    rowDetail: { color: colors.inkMuted, ...typography.micro, fontWeight: "600" },
    rowTrailing: {
      flexShrink: 0,
      maxWidth: "45%",
      color: colors.ink,
      ...typography.caption,
      fontWeight: "800",
    },
    rowTrailingDanger: { color: colors.danger },
    compactMessage: {
      minHeight: 50,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingVertical: spacing.sm,
      borderTopWidth: 1,
      borderTopColor: colors.borderSoft,
    },
    compactMessageText: { flex: 1, color: colors.inkMuted, ...typography.caption },
    thresholdNote: { color: colors.inkSubtle, ...typography.micro, fontWeight: "600" },
    moreHint: { color: colors.inkSubtle, ...typography.micro, fontWeight: "700" },
    pressed: { opacity: 0.72 },
  });
  return { colors, styles };
});
