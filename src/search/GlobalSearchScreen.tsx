import type {
  CategoryListResponse,
  CollectionListResponse,
  CustomerListResponse,
  MeContextResponse,
  ProductListResponse,
  PromotionSummary,
  TenantCommerceClient,
  VendorListResponse,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { collectAllPages } from "../commerce/pagination";
import { cachedRead } from "../home/signals";
import { useI18n } from "../i18n";
import { loadAllInventory, type InventoryItem } from "../inventory/load";
import { formatOrderDate } from "../orders/display";
import { loadAllOrders, type OrderListItem } from "../orders/load";
import { formatMoneyMinor } from "../products/display";
import { promotionCapabilities } from "../promotions/capabilities";
import { loadAllPromotions } from "../promotions/load";
import { resolveStaffAdapter } from "../staff/adapter";
import { staffCapabilities } from "../staff/capabilities";
import { loadAllStaff } from "../staff/load";
import type { StaffSummary } from "../staff/model";
import { resolveSupplierAdapter } from "../suppliers/adapter";
import { loadAllSuppliers } from "../suppliers/load";
import type { SupplierSummary } from "../suppliers/model";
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
import { matchDestinations, searchDestinations } from "./destinations";

type ProductItem = ProductListResponse["items"][number];
type CustomerItem = CustomerListResponse["items"][number];
type CollectionItem = CollectionListResponse["collections"][number];
type BrandItem = VendorListResponse["vendors"][number];
type CategoryItem = CategoryListResponse["categories"][number];

const GROUP_LIMIT = 5;
const CUSTOMER_DEBOUNCE_MS = 350;

/** Lower-case, and digits-only for phone-like input so "010 1234" finds "+20101234…". */
export function normalizeSearch(value: string): { text: string; digits: string } {
  const text = value.trim().toLowerCase();
  const digits = text.replace(/\D/g, "");
  return { text, digits };
}

/** True when any of the texts contains the query, or (4+ digits typed) any phone contains them. */
export function matchesAny(
  query: string,
  texts: readonly (string | null | undefined)[],
  phones: readonly (string | null | undefined)[] = [],
): boolean {
  const { text, digits } = normalizeSearch(query);
  if (!text) return false;
  if (texts.some((value) => value?.toLowerCase().includes(text))) return true;
  if (digits.length >= 4 && phones.some((phone) => phone?.replace(/\D/g, "").includes(digits))) {
    return true;
  }
  return false;
}

export function matchesOrder(order: OrderListItem, query: string): boolean {
  const { text } = normalizeSearch(query);
  if (!text) return false;
  const number = order.orderNumber.toLowerCase().replace(/^#/, "");
  if (number.includes(text.replace(/^#/, ""))) return true;
  return matchesAny(query, [order.customerName], [order.customerPhone]);
}

export function matchesProduct(product: ProductItem, query: string): boolean {
  return matchesAny(query, [product.name, product.styleCode]);
}

export function matchesSupplier(supplier: SupplierSummary, query: string): boolean {
  return matchesAny(
    query,
    [supplier.name, supplier.referenceCode, supplier.contactPerson, supplier.email],
    [supplier.phone],
  );
}

/** One size/colour of a product with its codes; stock summed across every location. */
export interface VariantCode {
  variantId: string;
  productId: string;
  productName: string;
  sku: string;
  barcode: string | null;
  onHand: number;
}

/** Inventory has one row per variant per location: fold them into one entry per variant. */
export function toVariantCodes(items: readonly InventoryItem[]): VariantCode[] {
  const byVariant = new Map<string, VariantCode>();
  for (const item of items) {
    const existing = byVariant.get(item.variantId);
    if (existing) {
      existing.onHand += item.onHand;
      if (!existing.barcode && item.barcode) existing.barcode = item.barcode;
    } else {
      byVariant.set(item.variantId, {
        variantId: item.variantId,
        productId: item.productId,
        productName: item.productName,
        sku: item.sku,
        barcode: item.barcode ?? null,
        onHand: item.onHand,
      });
    }
  }
  return [...byVariant.values()];
}

/** Codes are compared ignoring spaces and letter case (scanners and people type them differently). */
function compactCode(value: string): string {
  return value.replace(/\s+/g, "").toLowerCase();
}

/**
 * How well a variant's SKU or barcode matches: 2 = the whole code (a scanned barcode), 1 = part of
 * it, 0 = no match. Barcodes need 3+ characters so short words don't flood the list.
 */
export function codeMatchScore(variant: VariantCode, query: string): 0 | 1 | 2 {
  const text = compactCode(query);
  if (!text) return 0;
  const sku = compactCode(variant.sku);
  const barcode = variant.barcode ? compactCode(variant.barcode) : "";
  if (sku === text || (barcode && barcode === text)) return 2;
  if (sku.includes(text)) return 1;
  if (barcode && text.length >= 3 && barcode.includes(text)) return 1;
  return 0;
}

/** Variants whose SKU or barcode matches, whole-code matches first. */
export function matchVariantCodes(
  variants: readonly VariantCode[],
  query: string,
  limit = GROUP_LIMIT,
): VariantCode[] {
  const scored: { variant: VariantCode; score: number }[] = [];
  for (const variant of variants) {
    const score = codeMatchScore(variant, query);
    if (score > 0) scored.push({ variant, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.variant);
}

/**
 * The one product a scanned code belongs to, or null when the code matches nothing or several
 * products (then the person picks from the list). Sizes of the same product count as one.
 */
export function productForScannedCode(
  variants: readonly VariantCode[],
  code: string,
): string | null {
  const products = new Set(
    variants.filter((variant) => codeMatchScore(variant, code) === 2).map((v) => v.productId),
  );
  return products.size === 1 ? [...products][0]! : null;
}

/** Everything else the box covers, loaded once (cached briefly) and filtered on the phone. */
interface SearchIndex {
  variants: VariantCode[];
  staff: StaffSummary[];
  suppliers: SupplierSummary[];
  promotions: PromotionSummary[];
  collections: CollectionItem[];
  brands: BrandItem[];
  categories: CategoryItem[];
}

/** A list the account cannot read, or one that fails, is simply left out of the results. */
function safe<T>(read: () => Promise<T[]>): Promise<T[]> {
  return read().catch(() => []);
}

function loadSearchIndex(
  client: TenantCommerceClient,
  context: MeContextResponse,
): Promise<SearchIndex> {
  const canCatalog = context.access.catalog.canRead;
  const staffAdapter = staffCapabilities(context).canRead ? resolveStaffAdapter(client) : null;
  const supplierAdapter = context.access.suppliers?.canRead ? resolveSupplierAdapter(client) : null;
  const canPromotions = promotionCapabilities(context).canRead;
  const canInventory = context.access.inventory.canRead;
  return cachedRead(client, "search-index", async () => {
    const [variants, staff, suppliers, promotions, collections, brands, categories] =
      await Promise.all([
        canInventory
          ? safe(() => loadAllInventory(client).then(toVariantCodes))
          : Promise.resolve([]),
        staffAdapter ? safe(() => loadAllStaff(staffAdapter, {})) : Promise.resolve([]),
        supplierAdapter ? safe(() => loadAllSuppliers(supplierAdapter, {})) : Promise.resolve([]),
        canPromotions ? safe(() => loadAllPromotions(client)) : Promise.resolve([]),
        canCatalog
          ? safe(() => client.listCollections().then((r) => r.collections))
          : Promise.resolve([]),
        canCatalog ? safe(() => client.listVendors().then((r) => r.vendors)) : Promise.resolve([]),
        canCatalog
          ? safe(() => client.listCategories().then((r) => r.categories))
          : Promise.resolve([]),
      ]);
    return { variants, staff, suppliers, promotions, collections, brands, categories };
  });
}

/**
 * The search results for one query: screens and actions to jump to, orders (number, customer, phone),
 * products (name, style code), customers (server search by name or phone), staff, suppliers, offers,
 * collections, brands and categories. Grouped, five per group, and each row opens its page. Read-only:
 * it never changes anything. Used under the Home search bar and on the full Search screen.
 */
export function GlobalSearchResults({
  client,
  context,
  query,
  onOpen,
  scannedCode,
}: {
  client: TenantCommerceClient;
  context: MeContextResponse;
  query: string;
  /** Opens an app route, e.g. `/orders/123` or `/reports/daily`. */
  onOpen: (href: string) => void;
  /**
   * A code just read by the camera. When it belongs to exactly one product, that product opens
   * straight away; otherwise the matches are listed as usual.
   */
  scannedCode?: string | null;
}) {
  const { styles, colors } = useStyles();
  const { t } = useI18n();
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
  const loadIndex = useCallback(() => loadSearchIndex(client, context), [client, context]);
  const orders = useAsync(loadOrders);
  const products = useAsync(loadProducts);
  const index = useAsync(loadIndex);
  const destinations = useMemo(() => searchDestinations(context), [context]);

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

  const pageHits = useMemo(() => matchDestinations(destinations, query), [destinations, query]);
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
  useEffect(() => {
    if (!scannedCode || query !== scannedCode || index.state.status !== "success") return;
    const productId = productForScannedCode(index.state.data.variants, scannedCode);
    if (productId) onOpen(`/products/${productId}`);
  }, [index.state, onOpen, query, scannedCode]);

  const indexHits = useMemo(() => {
    if (index.state.status !== "success") return null;
    const data = index.state.data;
    const pick = <T,>(items: T[], test: (item: T) => boolean) =>
      items.filter(test).slice(0, GROUP_LIMIT);
    return {
      variants: matchVariantCodes(data.variants, query),
      staff: pick(data.staff, (member) => matchesAny(query, [member.displayName])),
      suppliers: pick(data.suppliers, (supplier) => matchesSupplier(supplier, query)),
      promotions: pick(data.promotions, (promotion) => matchesAny(query, [promotion.name])),
      collections: pick(data.collections, (collection) =>
        matchesAny(query, [collection.name, collection.slug]),
      ),
      brands: pick(data.brands, (brand) => matchesAny(query, [brand.name, brand.slug])),
      categories: pick(data.categories, (category) =>
        matchesAny(query, [category.name, category.slug]),
      ),
    };
  }, [index.state, query]);
  const customerHits = customerState.status === "done" ? customerState.items : [];

  const searching = query.trim().length > 0;
  const loading =
    orders.state.status === "loading" ||
    products.state.status === "loading" ||
    index.state.status === "loading" ||
    customerState.status === "loading";
  const anyHits =
    pageHits.length > 0 ||
    orderHits.length > 0 ||
    productHits.length > 0 ||
    customerHits.length > 0 ||
    (indexHits !== null && Object.values(indexHits).some((group) => group.length > 0));
  const nothing = searching && !loading && !anyHits;

  if (!searching) {
    return (
      <View style={styles.tips}>
        <Tip icon="compass-outline" label={t("search.tipPages")} color={colors.inkMuted} />
        <Tip icon="receipt-text-outline" label={t("search.tipOrders")} color={colors.inkMuted} />
        <Tip icon="tag-outline" label={t("search.tipProducts")} color={colors.inkMuted} />
        <Tip icon="account-outline" label={t("search.tipCustomers")} color={colors.inkMuted} />
        <Tip icon="account-group-outline" label={t("search.tipMore")} color={colors.inkMuted} />
      </View>
    );
  }

  return (
    <View style={styles.results} testID="search-results">
      {loading && !anyHits ? <SkeletonRows rows={3} /> : null}

      {nothing ? (
        <EmptyState
          icon="magnify-close"
          title={t("search.noResults")}
          message={t("search.noResultsBody")}
        />
      ) : null}

      {pageHits.length > 0 ? (
        <View style={styles.group} testID="search-pages">
          <SectionHeading title={t("search.pages")} />
          {pageHits.map((page) => (
            <SimpleRow
              key={page.id}
              testID={`search-page-${page.id}`}
              icon={page.icon}
              title={t(page.labelKey)}
              detail={page.descriptionKey ? t(page.descriptionKey) : undefined}
              onPress={() => onOpen(page.href)}
            />
          ))}
        </View>
      ) : null}

      {orderHits.length > 0 ? (
        <View style={styles.group} testID="search-orders">
          <SectionHeading title={t("search.orders")} />
          {orderHits.map((order) => (
            <PressableRow
              key={order.id}
              testID={`search-order-${order.id}`}
              density="compact"
              onPress={() => onOpen(`/orders/${order.id}`)}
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
              onPress={() => onOpen(`/products/${product.id}`)}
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

      {indexHits && indexHits.variants.length > 0 ? (
        <View style={styles.group} testID="search-codes">
          <SectionHeading title={t("search.codes")} />
          {indexHits.variants.map((variant) => (
            <SimpleRow
              key={variant.variantId}
              testID={`search-code-${variant.variantId}`}
              icon="barcode"
              title={variant.productName}
              detail={[variant.sku, variant.barcode, t("search.inStock", { count: variant.onHand })]
                .filter(Boolean)
                .join(" · ")}
              onPress={() => onOpen(`/products/${variant.productId}`)}
            />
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
              onPress={() => onOpen(`/customers/${customer.id}`)}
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

      {indexHits && indexHits.staff.length > 0 ? (
        <View style={styles.group} testID="search-staff">
          <SectionHeading title={t("search.staff")} />
          {indexHits.staff.map((member) => (
            <SimpleRow
              key={member.membershipId}
              testID={`search-staff-${member.membershipId}`}
              icon="account-tie-outline"
              title={member.displayName}
              detail={member.roleSummaries.map((role) => role.label).join(", ") || undefined}
              onPress={() => onOpen(`/staff/${member.membershipId}`)}
            />
          ))}
        </View>
      ) : null}

      {indexHits && indexHits.suppliers.length > 0 ? (
        <View style={styles.group} testID="search-suppliers">
          <SectionHeading title={t("search.suppliers")} />
          {indexHits.suppliers.map((supplier) => (
            <SimpleRow
              key={supplier.id}
              testID={`search-supplier-${supplier.id}`}
              icon="truck-outline"
              title={supplier.name}
              detail={
                [supplier.contactPerson, supplier.phone].filter(Boolean).join(" · ") || undefined
              }
              onPress={() => onOpen(`/suppliers/${supplier.id}`)}
            />
          ))}
        </View>
      ) : null}

      {indexHits && indexHits.promotions.length > 0 ? (
        <View style={styles.group} testID="search-promotions">
          <SectionHeading title={t("search.promotions")} />
          {indexHits.promotions.map((promotion) => (
            <SimpleRow
              key={promotion.id}
              testID={`search-promotion-${promotion.id}`}
              icon="ticket-percent-outline"
              title={promotion.name}
              status={promotion.status}
              onPress={() => onOpen(`/promotions/${promotion.id}`)}
            />
          ))}
        </View>
      ) : null}

      {indexHits && indexHits.collections.length > 0 ? (
        <View style={styles.group} testID="search-collections">
          <SectionHeading title={t("search.collections")} />
          {indexHits.collections.map((collection) => (
            <SimpleRow
              key={collection.id}
              testID={`search-collection-${collection.id}`}
              icon="shape-outline"
              title={collection.name}
              status={collection.status}
              onPress={() => onOpen(`/collections/${collection.id}`)}
            />
          ))}
        </View>
      ) : null}

      {indexHits && indexHits.brands.length > 0 ? (
        <View style={styles.group} testID="search-brands">
          <SectionHeading title={t("search.brands")} />
          {indexHits.brands.map((brand) => (
            <SimpleRow
              key={brand.id}
              testID={`search-brand-${brand.id}`}
              icon="label-outline"
              title={brand.name}
              status={brand.status}
              onPress={() => onOpen("/brands")}
            />
          ))}
        </View>
      ) : null}

      {indexHits && indexHits.categories.length > 0 ? (
        <View style={styles.group} testID="search-categories">
          <SectionHeading title={t("search.categories")} />
          {indexHits.categories.map((category) => (
            <SimpleRow
              key={category.id}
              testID={`search-category-${category.id}`}
              icon="file-tree-outline"
              title={category.name}
              status={category.status}
              onPress={() => onOpen("/categories")}
            />
          ))}
        </View>
      ) : null}
    </View>
  );
}

/** The full Search screen: a header, the search box (keyboard open) and the results. */
export function GlobalSearchScreen({
  client,
  context,
  initialQuery = "",
  onOpen,
  onBack,
}: {
  client: TenantCommerceClient;
  context: MeContextResponse;
  initialQuery?: string;
  onOpen: (href: string) => void;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [query, setQuery] = useState(initialQuery);
  const [scanned, setScanned] = useState<string | null>(null);
  return (
    <ScrollScreen>
      <PageHeader title={t("search.title")} icon="magnify" onBack={onBack} />
      <SearchField
        testID="global-search"
        value={query}
        onChangeText={setQuery}
        placeholder={t("search.placeholder")}
        autoFocus
        onScan={setScanned}
      />
      <GlobalSearchResults
        client={client}
        context={context}
        query={query}
        scannedCode={scanned}
        onOpen={(href) => {
          setScanned(null);
          onOpen(href);
        }}
      />
    </ScrollScreen>
  );
}

function SimpleRow({
  testID,
  icon,
  title,
  detail,
  status,
  onPress,
}: {
  testID: string;
  icon: AppIconName;
  title: string;
  detail?: string;
  status?: string;
  onPress: () => void;
}) {
  const { styles, colors } = useStyles();
  return (
    <PressableRow testID={testID} density="compact" onPress={onPress}>
      <View style={styles.simpleRow}>
        <AppIcon name={icon} size={20} color={colors.brand} />
        <View style={styles.simpleCopy}>
          <Text numberOfLines={1} style={styles.rowTitle}>
            {title}
          </Text>
          {detail ? (
            <Text numberOfLines={1} style={styles.rowDetail}>
              {detail}
            </Text>
          ) : null}
        </View>
        {status ? <StatusBadge status={status} /> : null}
      </View>
    </PressableRow>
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
    results: { gap: spacing.lg },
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
    simpleRow: { flexDirection: "row", alignItems: "center", gap: spacing.md },
    simpleCopy: { flex: 1, minWidth: 0, gap: 2 },
  });
  return { colors, styles };
});
