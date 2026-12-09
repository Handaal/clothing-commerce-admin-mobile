import type { MeContextResponse } from "@shifted/clothing-commerce-sdk";
import { useCallback, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useI18n, type MessageKey } from "../i18n";
import { errorHeading, formatMoneyMinor, isRetryable } from "../products/display";
import { useSession } from "../session/SessionProvider";
import {
  ChannelBadge,
  StatusBadge,
  EmptyState,
  FilterChips,
  HeaderIconButton,
  Notice,
  PageHeader,
  PressableRow,
  PrimaryButton,
  ReadOnlyChip,
  ResponsiveList,
  ScrollScreen,
  SearchField,
  SkeletonRows,
  SummaryStrip,
  type SummaryMetric,
} from "../ui/components";
import type { AppIconName } from "../ui/Icon";
import { spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useAsync } from "../ui/useAsync";
import { formatOrderDate } from "./display";
import { awaitingConfirmation } from "./fulfillment";
import { loadAllOrders, type OrderListItem } from "./load";
import { contactActions } from "../ui/contact";
import { SwipeRow } from "../ui/SwipeRow";

export interface OrdersListScreenProps {
  tenantId: string;
  context: MeContextResponse;
  onOpenOrder: (orderId: string) => void;
  onBack?: () => void;
  /** Which list to open on (Home tiles land on "today" or "toShip"). Defaults to every order. */
  initialFilter?: OrderListFilter;
}

/**
 * "today": today's sales (placed today, not cancelled) - what the Home "Sales today" tile counts.
 * "toShip": website orders still waiting to ship, oldest first - the Home "To ship" tile.
 */
export type OrderListFilter = "all" | "today" | "toShip" | "pos" | "online";

const FILTER_META = [
  { value: "all", labelKey: "orderChannel.all", icon: "format-list-bulleted" },
  { value: "today", labelKey: "orderFilter.today", icon: "calendar-today" },
  { value: "toShip", labelKey: "orderFilter.toShip", icon: "truck-fast-outline" },
  { value: "pos", labelKey: "orderChannel.pos", icon: "store-outline" },
  { value: "online", labelKey: "orderChannel.online", icon: "web" },
] as const satisfies readonly {
  value: OrderListFilter;
  labelKey: MessageKey;
  icon: AppIconName;
}[];

/** Maps a route's `?view=` value onto a list filter; anything unknown opens every order. */
export function orderFilterFromParam(value: string | string[] | undefined): OrderListFilter {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw === "today") return "today";
  if (raw === "to-ship" || raw === "toShip") return "toShip";
  if (raw === "pos" || raw === "online") return raw;
  return "all";
}

function isSameLocalDay(iso: string, now: Date): boolean {
  const date = new Date(iso);
  return (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  );
}

export function matchesOrderFilter(
  order: OrderListItem,
  filter: OrderListFilter,
  now: Date = new Date(),
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "today":
      return order.status !== "cancelled" && isSameLocalDay(order.placedAt, now);
    case "toShip":
      // The same rule as the Home "To ship" tile: open website orders not yet fully shipped.
      return (
        order.channel === "online" &&
        order.status === "placed" &&
        order.fulfillmentStatus !== "fulfilled"
      );
    case "pos":
      return order.channel !== "online";
    case "online":
      return order.channel === "online";
  }
}

/** Read-only order visibility across every authorized sales channel. */
export function OrdersListScreen({
  tenantId,
  context,
  onOpenOrder,
  initialFilter,
}: OrdersListScreenProps) {
  const { t } = useI18n();
  if (!context.access.orders.canRead) {
    return (
      <ScrollScreen wide>
        <PageHeader
          eyebrow={t("orders.eyebrow")}
          title={t("orders.title")}
          icon="receipt-text-outline"
        />
        <Notice tone="warning" title={t("orders.accessTitle")} message={t("orders.accessBody")} />
      </ScrollScreen>
    );
  }

  return (
    <OrdersListContent
      tenantId={tenantId}
      context={context}
      onOpenOrder={onOpenOrder}
      initialFilter={initialFilter}
    />
  );
}

function OrdersListContent({
  tenantId,
  context,
  onOpenOrder,
  initialFilter = "all",
}: Omit<OrdersListScreenProps, "onBack">) {
  const { orderStyles } = useStyles();
  const { getTenantClient } = useSession();
  const client = getTenantClient(tenantId);
  const { t } = useI18n();
  const [channel, setChannel] = useState<OrderListFilter>(initialFilter);
  const [query, setQuery] = useState("");
  // Load the full set once; channel + search filtering happen client-side so switching is instant and
  // the chip counts stay accurate across channels.
  const load = useCallback(() => loadAllOrders(client, {}), [client]);
  const { state, reload, refresh, refreshing } = useAsync<OrderListItem[]>(load, { live: true });

  const allOrders = useMemo(() => (state.status === "success" ? state.data : []), [state]);
  const channelCounts = useMemo(() => {
    const now = new Date();
    const counts: Record<OrderListFilter, number> = {
      all: 0,
      today: 0,
      toShip: 0,
      pos: 0,
      online: 0,
    };
    for (const order of allOrders) {
      for (const meta of FILTER_META) {
        if (matchesOrderFilter(order, meta.value, now)) counts[meta.value] += 1;
      }
    }
    return counts;
  }, [allOrders]);

  const channelOptions = FILTER_META.map((meta) => ({
    value: meta.value,
    label: t(meta.labelKey),
    icon: meta.icon,
    count: channelCounts[meta.value],
  }));

  const normalizedQuery = query.trim().toLowerCase();
  const visibleOrders = useMemo(() => {
    const now = new Date();
    const filtered = allOrders.filter((order) => matchesOrderFilter(order, channel, now));
    // Shipping works oldest first, so the order waiting longest sits at the top.
    const byChannel =
      channel === "toShip"
        ? [...filtered].sort((left, right) => left.placedAt.localeCompare(right.placedAt))
        : filtered;
    if (!normalizedQuery) return byChannel;
    // SDK 0.51 summaries carry the customer, so staff can find "Omar" or "0101…" without the number.
    const digits = normalizedQuery.replace(/[^0-9]/g, "");
    return byChannel.filter(
      (order) =>
        order.orderNumber.toLowerCase().includes(normalizedQuery) ||
        (order.customerName?.toLowerCase().includes(normalizedQuery) ?? false) ||
        (digits.length >= 3 &&
          (order.customerPhone?.replace(/[^0-9]/g, "").includes(digits.replace(/^0/, "")) ??
            false)),
    );
  }, [allOrders, channel, normalizedQuery]);

  return (
    <ScrollScreen wide onRefresh={refresh} refreshing={refreshing}>
      <PageHeader
        title={t("orders.title")}
        action={
          state.status === "success" && allOrders.length > 0 ? (
            <HeaderIconButton
              label={t("orders.refresh")}
              icon="refresh"
              testID="refresh-orders-persistent"
              onPress={refresh}
            />
          ) : undefined
        }
      />

      {/* Online orders can be fulfilled/cancelled from their detail page, so "View only" is shown
          only when this account can do neither. */}
      {context.access.orders.canFulfill || context.access.orders.canCancel ? null : (
        <ReadOnlyChip testID="orders-readonly" label={t("orders.readonlyChip")} />
      )}

      {state.status === "success" && allOrders.length > 0 ? (
        <SearchField
          testID="orders-search"
          value={query}
          onChangeText={setQuery}
          placeholder={t("orders.searchPlaceholder")}
        />
      ) : null}

      <FilterChips
        options={channelOptions}
        selected={channel}
        onSelect={setChannel}
        testIDPrefix="order-channel-filter"
      />

      {state.status === "success" && (channel === "today" || channel === "toShip") ? (
        <FilterSummary filter={channel} orders={visibleOrders} />
      ) : null}

      {state.status === "loading" ? <SkeletonRows testID="orders-loading" /> : null}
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
      {state.status === "success" &&
      allOrders.length > 0 &&
      visibleOrders.length === 0 &&
      normalizedQuery ? (
        <EmptyState
          icon="magnify"
          title={t("common.noResultsTitle")}
          message={t("common.noResultsBody", { query: query.trim() })}
          action={
            <PrimaryButton
              label={t("common.clearSearch")}
              icon="close"
              onPress={() => setQuery("")}
            />
          }
        />
      ) : null}
      {state.status === "success" &&
      allOrders.length > 0 &&
      visibleOrders.length === 0 &&
      !normalizedQuery ? (
        <EmptyState
          icon="receipt-text-outline"
          title={t("orders.emptyTitle")}
          message={
            channel === "today"
              ? t("orderFilter.emptyToday")
              : channel === "toShip"
                ? t("orderFilter.emptyToShip")
                : t("orders.emptyFilteredBody", {
                    channel:
                      channel === "pos"
                        ? t("orderChannel.posInline")
                        : t("orderChannel.onlineInline"),
                  })
          }
          action={
            <PrimaryButton
              label={t("orders.showAll")}
              icon="format-list-bulleted"
              onPress={() => setChannel("all")}
            />
          }
        />
      ) : null}
      {state.status === "success" && allOrders.length === 0 ? (
        <EmptyState
          icon="receipt-text-outline"
          title={t("orders.emptyTitle")}
          message={t("orders.emptyAllBody")}
          action={<PrimaryButton label={t("orders.refresh")} icon="refresh" onPress={refresh} />}
        />
      ) : null}
      {state.status === "success" && visibleOrders.length > 0 ? (
        <ResponsiveList>
          {visibleOrders.map((order) => (
            <SwipeRow
              key={order.id}
              testID={`order-swipe-${order.id}`}
              actions={contactActions(order.customerPhone, t)}
            >
              <PressableRow
                testID={`order-row-${order.id}`}
                onPress={() => onOpenOrder(order.id)}
                density="compact"
              >
                <View style={orderStyles.orderCopy}>
                  <View style={orderStyles.titleRow}>
                    <Text numberOfLines={1} style={orderStyles.orderNumber}>
                      {order.orderNumber}
                    </Text>
                    <Text style={orderStyles.totalValue}>
                      {formatMoneyMinor(order.totalMinor, order.currency)}
                    </Text>
                  </View>
                  <View style={orderStyles.metadataRow}>
                    <ChannelBadge
                      channel={order.channel}
                      testID={`order-channel-badge-${order.id}`}
                    />
                    {/* An open online order shows how far it has shipped (To fulfil / Partly / Fulfilled),
                      which is what staff act on; cancelled and POS orders keep the order status. */}
                    <StatusBadge
                      status={
                        awaitingConfirmation(order, order.fulfillmentStatus)
                          ? "to_confirm"
                          : order.channel === "online" &&
                              order.status === "placed" &&
                              order.fulfillmentStatus
                            ? order.fulfillmentStatus
                            : order.status
                      }
                      testID={`order-status-${order.id}`}
                    />
                    <Text
                      testID={`order-channel-${order.id}`}
                      numberOfLines={1}
                      style={orderStyles.dateText}
                    >
                      {formatOrderDate(order.placedAt)}
                      {order.customerName ? ` · ${order.customerName}` : ""}
                    </Text>
                  </View>
                </View>
              </PressableRow>
            </SwipeRow>
          ))}
        </ResponsiveList>
      ) : null}
    </ScrollScreen>
  );
}

/** The numbers behind a Home tile, so the list opens with the same headline the owner tapped. */
function FilterSummary({
  filter,
  orders,
}: {
  filter: "today" | "toShip";
  orders: OrderListItem[];
}) {
  const { t } = useI18n();
  // Totals stay per currency; the currency with the most value leads.
  const totals = new Map<string, number>();
  for (const order of orders) {
    totals.set(order.currency, (totals.get(order.currency) ?? 0) + order.totalMinor);
  }
  const [currency, totalMinor] = [...totals.entries()].sort((a, b) => b[1] - a[1])[0] ?? ["EGP", 0];
  const oldest = filter === "toShip" ? orders[0] : undefined;
  const items: SummaryMetric[] = [
    {
      label: filter === "today" ? t("orderFilter.ordersToday") : t("orderFilter.waiting"),
      value: String(orders.length),
      icon: filter === "today" ? "receipt-text-outline" : "truck-fast-outline",
    },
    {
      label: filter === "today" ? t("orderFilter.salesValue") : t("orderFilter.toShipValue"),
      value: formatMoneyMinor(totalMinor, currency),
      icon: "cash",
      tone: "accent",
    },
  ];
  if (oldest) {
    items.push({
      label: t("orderFilter.oldest"),
      value: formatOrderDate(oldest.placedAt),
      icon: "clock-outline",
      tone: "neutral",
    });
  }
  return <SummaryStrip testID={`orders-summary-${filter}`} items={items} />;
}

const useStyles = createThemedStyles((colors) => {
  const orderStyles = StyleSheet.create({
    orderCopy: { flex: 1, minWidth: 0, gap: spacing.sm },
    orderNumber: {
      flex: 1,
      minWidth: 0,
      color: colors.ink,
      ...typography.cardTitle,
      fontWeight: "700",
    },
    titleRow: {
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    metadataRow: {
      flexDirection: "row",
      flexWrap: "wrap",
      alignItems: "center",
      gap: spacing.sm,
    },
    dateText: {
      flexGrow: 1,
      flexShrink: 1,
      flexBasis: 120,
      color: colors.inkMuted,
      ...typography.caption,
    },
    totalValue: { color: colors.ink, ...typography.label, fontWeight: "800" },
  });
  return { colors, orderStyles };
});
