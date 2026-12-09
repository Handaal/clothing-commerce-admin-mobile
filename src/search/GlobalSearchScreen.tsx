import type {
  CustomerListResponse,
  MeContextResponse,
  ProductListResponse,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { collectAllPages } from "../commerce/pagination";
import { cachedRead } from "../home/signals";
import { useI18n } from "../i18n";
import { formatOrderDate } from "../orders/display";
import { loadAllOrders, type OrderListItem } from "../orders/load";
import { formatMoneyMinor } from "../products/display";
import {
  ChannelBadge,
  EmptyState,
  PageHeader,
  PressableRow,
  ScrollScreen,
  SearchField,
  SectionHeading,
  SkeletonRows,
  StatusBadge,
} from "../ui/components";
import { AppIcon, type AppIconName } from "../ui/Icon";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useAsync } from "../ui/useAsync";

type ProductItem = ProductListResponse["items"][number];
type CustomerItem = CustomerListResponse["items"][number];

const GROUP_LIMIT = 5;
const CUSTOMER_DEBOUNCE_MS = 350;

/** Lower-case, and digits-only for phone-like input so "010 1234" finds "+20101234…". */
export function normalizeSearch(value: string): { text: string; digits: string } {
  const text = value.trim().toLowerCase();
  const digits = text.replace(/\D/g, "");
  return { text, digits };
}

export function matchesOrder(order: OrderListItem, query: string): boolean {
  const { text, digits } = normalizeSearch(query);
  if (!text) return false;
  const number = order.orderNumber.toLowerCase().replace(/^#/, "");
  if (number.includes(text.replace(/^#/, ""))) return true;
  if (order.customerName?.toLowerCase().includes(text)) return true;
  if (digits.length >= 4 && order.customerPhone?.replace(/\D/g, "").includes(digits)) return true;
  return false;
}

export function matchesProduct(product: ProductItem, query: string): boolean {
  const { text } = normalizeSearch(query);
  if (!text) return false;
  return (
    product.name.toLowerCase().includes(text) ||
    (product.styleCode?.toLowerCase().includes(text) ?? false)
  );
}

/**
 * One search box for the whole business: orders (number, customer, phone), products (name, style
 * code) and customers (server search by name or phone). Results are grouped, five per group, and each
 * row opens its record. Read-only: it never changes anything.
 */
export function GlobalSearchScreen({
  client,
  context,
  onOpenOrder,
  onOpenProduct,
  onOpenCustomer,
  onBack,
}: {
  client: TenantCommerceClient;
  context: MeContextResponse;
  onOpenOrder: (orderId: string) => void;
  onOpenProduct: (productId: string) => void;
  onOpenCustomer: (customerId: string) => void;
  onBack: () => void;
}) {
  const { styles, colors } = useStyles();
  const { t } = useI18n();
  const [query, setQuery] = useState("");
  const canOrders = context.access.orders.canRead;
  const canCatalog = context.access.catalog.canRead;

  const loadOrders = useCallback(
    () =>
      canOrders
        ? cachedRead(client, "search-orders", () => loadAllOrders(client))
        : Promise.resolve<OrderListItem[]>([]),
    [client, canOrders],
  );
  const loadProducts = useCallback(
    () =>
      canCatalog
        ? cachedRead(client, "search-products", () =>
            collectAllPages((cursor) => client.listProducts({ cursor })),
          )
        : Promise.resolve<ProductItem[]>([]),
    [client, canCatalog],
  );
  const orders = useAsync(loadOrders);
  const products = useAsync(loadProducts);

  // Customers are searched on the server, a moment after typing stops.
  const [customerResult, setCustomerResult] = useState<{ term: string; items: CustomerItem[] }>({
    term: "",
    items: [],
  });
  const customerTerm = query.trim();
  const customerState =
    customerTerm.length < 2
      ? ({ status: "idle" } as const)
      : customerResult.term === customerTerm
        ? ({ status: "done", items: customerResult.items } as const)
        : ({ status: "loading" } as const);
  useEffect(() => {
    const term = query.trim();
    if (term.length < 2) return;
    let active = true;
    const timer = setTimeout(() => {
      client
        .listCustomers({ search: term, limit: GROUP_LIMIT })
        .then((response) => active && setCustomerResult({ term, items: response.items }))
        .catch(() => active && setCustomerResult({ term, items: [] }));
    }, CUSTOMER_DEBOUNCE_MS);
    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [client, query]);

  const orderHits = useMemo(
    () =>
      orders.state.status === "success"
        ? orders.state.data.filter((order) => matchesOrder(order, query)).slice(0, GROUP_LIMIT)
        : [],
    [orders.state, query],
  );
  const productHits = useMemo(
    () =>
      products.state.status === "success"
        ? products.state.data
            .filter((product) => matchesProduct(product, query))
            .slice(0, GROUP_LIMIT)
        : [],
    [products.state, query],
  );
  const customerHits = customerState.status === "done" ? customerState.items : [];
  const searching = query.trim().length > 0;
  const loading =
    orders.state.status === "loading" ||
    products.state.status === "loading" ||
    customerState.status === "loading";
  const nothing =
    searching && !loading && !orderHits.length && !productHits.length && !customerHits.length;

  return (
    <ScrollScreen>
      <PageHeader title={t("search.title")} icon="magnify" onBack={onBack} />
      <SearchField
        testID="global-search"
        value={query}
        onChangeText={setQuery}
        placeholder={t("search.placeholder")}
      />

      {!searching ? (
        <View style={styles.tips}>
          <Tip icon="receipt-text-outline" label={t("search.tipOrders")} color={colors.inkMuted} />
          <Tip icon="tag-outline" label={t("search.tipProducts")} color={colors.inkMuted} />
          <Tip icon="account-outline" label={t("search.tipCustomers")} color={colors.inkMuted} />
        </View>
      ) : null}

      {searching && loading && !orderHits.length && !productHits.length ? (
        <SkeletonRows rows={3} />
      ) : null}

      {nothing ? (
        <EmptyState
          icon="magnify-close"
          title={t("search.noResults")}
          message={t("search.noResultsBody")}
        />
      ) : null}

      {orderHits.length > 0 ? (
        <View style={styles.group} testID="search-orders">
          <SectionHeading title={t("search.orders")} />
          {orderHits.map((order) => (
            <PressableRow
              key={order.id}
              testID={`search-order-${order.id}`}
              density="compact"
              onPress={() => onOpenOrder(order.id)}
            >
              <View style={styles.rowTop}>
                <Text numberOfLines={1} style={styles.rowTitle}>
                  {order.orderNumber}
                </Text>
                <Text style={styles.rowAmount}>
                  {formatMoneyMinor(order.totalMinor, order.currency)}
                </Text>
              </View>
              <View style={styles.rowMeta}>
                <ChannelBadge channel={order.channel} />
                <Text numberOfLines={1} style={styles.rowDetail}>
                  {[order.customerName, formatOrderDate(order.placedAt)]
                    .filter(Boolean)
                    .join(" · ")}
                </Text>
              </View>
            </PressableRow>
          ))}
        </View>
      ) : null}

      {productHits.length > 0 ? (
        <View style={styles.group} testID="search-products">
          <SectionHeading title={t("search.products")} />
          {productHits.map((product) => (
            <PressableRow
              key={product.id}
              testID={`search-product-${product.id}`}
              density="compact"
              onPress={() => onOpenProduct(product.id)}
            >
              <View style={styles.rowTop}>
                <Text numberOfLines={1} style={styles.rowTitle}>
                  {product.name}
                </Text>
              </View>
              <View style={styles.rowMeta}>
                <StatusBadge status={product.status} />
                {product.styleCode ? (
                  <Text numberOfLines={1} style={styles.rowDetail}>
                    {product.styleCode}
                  </Text>
                ) : null}
              </View>
            </PressableRow>
          ))}
        </View>
      ) : null}

      {customerHits.length > 0 ? (
        <View style={styles.group} testID="search-customers">
          <SectionHeading title={t("search.customers")} />
          {customerHits.map((customer) => (
            <PressableRow
              key={customer.id}
              testID={`search-customer-${customer.id}`}
              density="compact"
              onPress={() => onOpenCustomer(customer.id)}
            >
              <View style={styles.rowTop}>
                <Text numberOfLines={1} style={styles.rowTitle}>
                  {customer.name}
                </Text>
                {customer.outstandingMinor > 0 ? (
                  <Text style={[styles.rowAmount, { color: colors.warning }]}>
                    {formatMoneyMinor(customer.outstandingMinor, customer.currency ?? "EGP")}
                  </Text>
                ) : null}
              </View>
              <Text numberOfLines={1} style={styles.rowDetail}>
                {[customer.phone, t("search.ordersCount", { count: customer.orderCount })].join(
                  " · ",
                )}
              </Text>
            </PressableRow>
          ))}
        </View>
      ) : null}
    </ScrollScreen>
  );
}

function Tip({ icon, label, color }: { icon: AppIconName; label: string; color: string }) {
  const { styles } = useStyles();
  return (
    <View style={styles.tip}>
      <AppIcon name={icon} size={18} color={color} />
      <Text style={styles.tipText}>{label}</Text>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    tips: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceMuted,
    },
    tip: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    tipText: { flex: 1, minWidth: 0, color: colors.inkMuted, ...typography.bodySmall },
    group: { gap: spacing.sm },
    rowTop: {
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    rowTitle: {
      flex: 1,
      minWidth: 0,
      color: colors.ink,
      ...typography.cardTitle,
      fontWeight: "700",
    },
    rowAmount: { color: colors.ink, ...typography.label, fontWeight: "800" },
    rowMeta: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: spacing.sm },
    rowDetail: { flexShrink: 1, color: colors.inkMuted, ...typography.caption },
  });
  return { colors, styles };
});
