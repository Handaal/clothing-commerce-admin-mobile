import type { MeContextResponse, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { useCallback } from "react";
import { StyleSheet, Text, View } from "react-native";

import { directionalIcon, useI18n } from "../i18n";
import { formatMoneyMinor } from "../products/display";
import type { ReportingAdapter } from "../reporting/adapter";
import { SectionHeading, webLift } from "../ui/components";
import { ZeeLoader } from "../ui/ZeeLoader";
import { AppIcon, type AppIconName } from "../ui/Icon";
import { ChangeChip, KpiGrid, KpiTile } from "../ui/insight";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useAsync, type AsyncState } from "../ui/useAsync";
import { PressableScale } from "../ui/PressableScale";
import { useRowMotion } from "../ui/animated";
import {
  cachedRead,
  homeSignalAccess,
  loadCustomerDuesSignal,
  loadInventorySignal,
  loadOpenReturnRequestCount,
  loadOpenSyncConflictCount,
  loadOrdersToShip,
  loadProductStatusSignal,
  lowStockRows,
} from "./signals";
import { LicenceNotice } from "../licence/Licence";

export interface HomeTodayProps {
  client: TenantCommerceClient;
  context: MeContextResponse;
  adapter: ReportingAdapter | null;
  /** Bumped by pull-to-refresh so every tile reloads. */
  refreshKey: number;
  /** Today's orders (the sales behind "Sales today"). */
  onOpenSalesToday: () => void;
  /** Website orders still waiting to ship. */
  onOpenOrdersToShip: () => void;
  /** Stock rows at or under the running-low level. */
  onOpenLowStock: () => void;
  /** Customers who still owe a balance. */
  onOpenCustomersOwing: () => void;
  /** Customers whose promised payment date has passed. */
  onOpenCustomersOverdue: () => void;
  onOpenReturnRequests: () => void;
  onOpenSyncConflicts: () => void;
  /** The cash drawer report, when a drawer did not match. */
  onOpenDrawer: () => void;
}

/**
 * The first thing an owner sees: four numbers for today and the jobs waiting on them. Each tile is a
 * door — tap it to land on the list behind the number. Signals the account cannot read never render.
 */
export function HomeToday({
  client,
  context,
  adapter,
  refreshKey,
  onOpenSalesToday,
  onOpenOrdersToShip,
  onOpenLowStock,
  onOpenCustomersOwing,
  onOpenCustomersOverdue,
  onOpenReturnRequests,
  onOpenSyncConflicts,
  onOpenDrawer,
}: HomeTodayProps) {
  const { styles } = useStyles();
  const { t } = useI18n();
  const access = homeSignalAccess(context);

  /* eslint-disable react-hooks/exhaustive-deps -- refreshKey deliberately re-runs each read */
  // Today and yesterday are asked for explicitly: the trend only lists days that had sales, so its
  // last point is not necessarily today.
  const loadSales = useCallback(async () => {
    if (!adapter) return null;
    const todayRange = { preset: "today" as const };
    const [today, yesterday] = await Promise.all([
      cachedRead(adapter, "dashboard-today", () => adapter.getDashboard({ range: todayRange })),
      cachedRead(adapter, "dashboard-yesterday", () =>
        adapter.getDashboard({ range: todayRange, previous: true }).catch(() => null),
      ),
    ]);
    return { today, yesterday };
  }, [adapter, refreshKey]);
  const loadToShip = useCallback(
    () => (access.orders ? loadOrdersToShip(client) : Promise.resolve(null)),
    [client, access.orders, refreshKey],
  );
  const loadLow = useCallback(
    () =>
      access.inventory
        ? Promise.all([
            loadInventorySignal(client),
            loadProductStatusSignal(client, access.catalog),
          ]).then(([data, statuses]) => lowStockRows(data, statuses).length)
        : Promise.resolve(null),
    [client, access.inventory, access.catalog, refreshKey],
  );
  const loadOwed = useCallback(
    () =>
      access.orders
        ? loadCustomerDuesSignal(client).then((dues) => {
            const owing = dues.filter((due) => due.outstandingMinor > 0);
            return {
              totalMinor: owing.reduce((sum, due) => sum + due.outstandingMinor, 0),
              currency: owing.find((due) => due.currency)?.currency ?? "EGP",
              overdue: owing.filter((due) => due.isOverdue).length,
            };
          })
        : Promise.resolve(null),
    [client, access.orders, refreshKey],
  );
  const loadReturns = useCallback(
    () => (access.returnRequests ? loadOpenReturnRequestCount(client) : Promise.resolve(0)),
    [client, access.returnRequests, refreshKey],
  );
  const loadConflicts = useCallback(
    () => (access.syncConflicts ? loadOpenSyncConflictCount(client) : Promise.resolve(0)),
    [client, access.syncConflicts, refreshKey],
  );
  // Drawers counted in the last two days that did not match what should have been in them.
  const loadDrawers = useCallback(async () => {
    if (!adapter) return [];
    const since = Date.now() - 48 * 60 * 60 * 1000;
    const report = await cachedRead(adapter, "drawers-7-days", () =>
      adapter.getCashShifts({ range: { preset: "7-days" } }),
    );
    return report.shifts.filter(
      (shift) =>
        (shift.differenceMinor ?? 0) !== 0 &&
        shift.closedAt !== null &&
        Date.parse(shift.closedAt) >= since,
    );
  }, [adapter, refreshKey]);
  /* eslint-enable react-hooks/exhaustive-deps */

  const sales = useAsync(loadSales, { live: true });
  const toShip = useAsync(loadToShip, { live: true });
  const low = useAsync(loadLow, { live: true });
  const owed = useAsync(loadOwed, { live: true });
  const returns = useAsync(loadReturns, { live: true });
  const conflicts = useAsync(loadConflicts, { live: true });
  const drawers = useAsync(loadDrawers, { live: true });

  const salesData = sales.state.status === "success" ? sales.state.data : null;
  const primary = salesData?.today.currencies[0] ?? null;
  const currency = primary?.currency ?? "EGP";
  const today = primary?.sales ?? null;
  const yesterday =
    salesData?.yesterday?.currencies.find((group) => group.currency === currency)?.sales ?? null;

  const alerts: { id: string; icon: AppIconName; label: string; onPress: () => void }[] = [];
  if (drawers.state.status === "success" && drawers.state.data.length > 0) {
    const first = drawers.state.data[0]!;
    const difference = first.differenceMinor ?? 0;
    alerts.push({
      id: "drawer",
      icon: "cash-register",
      label:
        drawers.state.data.length === 1
          ? t(difference < 0 ? "today.drawerShort" : "today.drawerOver", {
              amount: formatMoneyMinor(Math.abs(difference), first.currency),
              name: first.cashierName ?? first.openedByName ?? first.registerName,
            })
          : t("today.drawersOff", { count: drawers.state.data.length }),
      onPress: onOpenDrawer,
    });
  }
  if (returns.state.status === "success" && returns.state.data > 0) {
    alerts.push({
      id: "returns",
      icon: "keyboard-return",
      label: t("today.returnRequests", { count: returns.state.data }),
      onPress: onOpenReturnRequests,
    });
  }
  if (owed.state.status === "success" && owed.state.data && owed.state.data.overdue > 0) {
    alerts.push({
      id: "overdue",
      icon: "cash-clock",
      label: t("today.paymentsOverdue", { count: owed.state.data.overdue }),
      onPress: onOpenCustomersOverdue,
    });
  }
  if (conflicts.state.status === "success" && conflicts.state.data > 0) {
    alerts.push({
      id: "conflicts",
      icon: "sync-alert",
      label: t("today.syncProblems", { count: conflicts.state.data }),
      onPress: onOpenSyncConflicts,
    });
  }

  return (
    <View style={styles.section} testID="home-today">
      <LicenceNotice />
      <SectionHeading title={t("today.title")} />
      <KpiGrid>
        {adapter ? (
          <TileState state={sales.state}>
            <KpiTile
              testID="today-sales"
              icon="cash-register"
              label={t("today.salesToday")}
              value={formatMoneyMinor(today?.afterReturnsMinor ?? today?.netMinor ?? 0, currency)}
              detail={
                primary && primary.returns.acceptedReturnedMinor > 0
                  ? t("today.afterReturns", {
                      amount: formatMoneyMinor(primary.returns.acceptedReturnedMinor, currency),
                    })
                  : today && today.orders > 0
                    ? t("today.ordersCount", { count: today.orders })
                    : t("today.noSalesYet")
              }
              trailing={
                today && yesterday ? (
                  <ChangeChip
                    testID="today-sales-change"
                    current={today.afterReturnsMinor ?? today.netMinor}
                    previous={yesterday.afterReturnsMinor ?? yesterday.netMinor}
                  />
                ) : undefined
              }
              onPress={onOpenSalesToday}
            />
          </TileState>
        ) : null}
        {access.orders ? (
          <TileState state={toShip.state}>
            <KpiTile
              testID="today-to-ship"
              icon="truck-fast-outline"
              label={t("today.toShip")}
              value={
                toShip.state.status === "success" && toShip.state.data
                  ? String(toShip.state.data.items.length)
                  : "—"
              }
              tone={
                toShip.state.status === "success" && (toShip.state.data?.items.length ?? 0) > 0
                  ? "warning"
                  : "neutral"
              }
              detail={t("today.websiteOrders")}
              onPress={onOpenOrdersToShip}
            />
          </TileState>
        ) : null}
        {access.inventory ? (
          <TileState state={low.state}>
            <KpiTile
              testID="today-low-stock"
              icon="package-variant"
              label={t("today.runningLow")}
              value={low.state.status === "success" ? String(low.state.data ?? 0) : "—"}
              tone={
                low.state.status === "success" && (low.state.data ?? 0) > 0 ? "danger" : "neutral"
              }
              detail={t("today.items")}
              onPress={onOpenLowStock}
            />
          </TileState>
        ) : null}
        {access.orders ? (
          <TileState state={owed.state}>
            <KpiTile
              testID="today-owed"
              icon="hand-coin-outline"
              label={t("today.owedToYou")}
              value={
                owed.state.status === "success" && owed.state.data
                  ? formatMoneyMinor(owed.state.data.totalMinor, owed.state.data.currency)
                  : "—"
              }
              detail={t("today.byCustomers")}
              onPress={onOpenCustomersOwing}
            />
          </TileState>
        ) : null}
      </KpiGrid>

      {alerts.length > 0 ? (
        <View style={styles.alerts}>
          {alerts.map((alert) => (
            <AlertRow key={alert.id} testID={`today-alert-${alert.id}`} {...alert} />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** Keeps the grid stable while a tile loads; a failed signal shows a dash rather than an error wall. */
function TileState<T>({ state, children }: { state: AsyncState<T>; children: React.ReactNode }) {
  const { styles } = useStyles();
  if (state.status === "loading") {
    return (
      <View style={styles.tileSkeleton}>
        <ZeeLoader size={30} />
      </View>
    );
  }
  return <>{children}</>;
}

function AlertRow({
  icon,
  label,
  onPress,
  testID,
}: {
  icon: AppIconName;
  label: string;
  onPress: () => void;
  testID: string;
}) {
  const { styles, colors } = useStyles();
  const { isRTL } = useI18n();
  const motion = useRowMotion();
  return (
    <PressableScale
      {...motion}
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      {...webLift}
      style={({ pressed }) => [styles.alert, pressed && styles.pressed]}
    >
      <AppIcon name={icon} size={18} color={colors.warning} />
      <Text numberOfLines={2} style={styles.alertText}>
        {label}
      </Text>
      <AppIcon name={directionalIcon("chevron-right", isRTL)} size={18} color={colors.warning} />
    </PressableScale>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    section: { gap: spacing.sm },
    tileSkeleton: {
      flexGrow: 1,
      flexBasis: "46%",
      maxWidth: "48.5%",
      minWidth: 136,
      minHeight: 112,
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.sm,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.borderSoft,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
    },
    alerts: { gap: spacing.xs },
    alert: {
      minHeight: 48,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderWidth: 1,
      borderColor: colors.warningBorder,
      borderRadius: radius.md,
      backgroundColor: colors.warningSoft,
    },
    alertText: {
      flex: 1,
      minWidth: 0,
      color: colors.warning,
      ...typography.bodySmall,
      fontWeight: "700",
    },
    pressed: { opacity: 0.85 },
  });
  return { colors, styles };
});
