import type {
  ProductLifecycleEvent,
  ProductLifecycleEventKind,
  ProductLifecycleListItem,
  ProductLifecycleListResponse,
  ProductLifecycleResponse,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useEffect, useMemo, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useI18n, type MessageKey } from "../i18n";
import type { TParams } from "../i18n/translate";
import { formatDate, formatTime } from "../i18n/format-date";
import { startAlign } from "../i18n/rtl";
import { formatMoneyMinor } from "../products/display";
import {
  Badge,
  Body,
  ChannelBadge,
  Divider,
  Eyebrow,
  FilterChips,
  InfoRow,
  PressableRow,
  PrimaryButton,
  SearchField,
  SectionHeading,
  Surface,
} from "../ui/components";
import { AppIcon, type AppIconName } from "../ui/Icon";
import { KpiGrid, KpiTile } from "../ui/insight";
import { radius, spacing, typography } from "../ui/theme";
import { useAsync } from "../ui/useAsync";
import { createThemedStyles } from "../ui/useTheme";
import {
  ReportAsyncState,
  ReportPageFrame,
  ReportingUnavailable,
  ReportRow,
} from "./ReportingCommon";

// Product lifecycle ("حركة المنتج", SDK 0.67): every item in the shop, then one item's whole story —
// when it was added, stock received and moved, each sale (who, when, which order, which customer),
// cancellations, shipping, returns, offers, publishing and archiving. Newest first.

export type LifecycleClient = Pick<
  TenantCommerceClient,
  "listProductLifecycle" | "getProductLifecycle"
>;
type Status = "active" | "archived" | "all";
type Group = "all" | "sales" | "stock" | "returns" | "catalogue";
type Tone = "success" | "brand" | "warning" | "neutral";

const GROUP_OF: Record<ProductLifecycleEventKind, Exclude<Group, "all">> = {
  product_created: "catalogue",
  variant_added: "catalogue",
  price_set: "catalogue",
  added_to_sale: "catalogue",
  published_online: "catalogue",
  archived: "catalogue",
  variant_archived: "catalogue",
  opening_stock: "stock",
  stock_received: "stock",
  stock_adjusted: "stock",
  stock_corrected: "stock",
  stock_transferred: "stock",
  stock_issued: "stock",
  sold: "sales",
  sale_cancelled: "sales",
  order_shipped: "sales",
  returned: "returns",
};

const ICON: Record<ProductLifecycleEventKind, AppIconName> = {
  product_created: "star-outline",
  variant_added: "plus-circle-outline",
  price_set: "tag-outline",
  added_to_sale: "ticket-percent-outline",
  published_online: "web",
  archived: "archive-outline",
  variant_archived: "archive-outline",
  opening_stock: "package-variant",
  stock_received: "truck-delivery-outline",
  stock_adjusted: "plus-minus-variant",
  stock_corrected: "clipboard-check-outline",
  stock_transferred: "swap-horizontal",
  stock_issued: "package-up",
  sold: "cash-register",
  sale_cancelled: "close-circle-outline",
  order_shipped: "truck-fast-outline",
  returned: "keyboard-return",
};

const TONE: Record<Exclude<Group, "all">, Tone> = {
  sales: "success",
  stock: "brand",
  returns: "warning",
  catalogue: "neutral",
};

type Translate = (key: MessageKey, params?: TParams) => string;
const signed = (n: number): string => (n > 0 ? `+${n}` : String(n));

/** The headline and the supporting facts of one event, in plain words. */
export function describeLifecycleEvent(
  event: ProductLifecycleEvent,
  t: Translate,
  fallbackCurrency: string,
): { title: string; facts: string[] } {
  const currency = event.currency ?? fallbackCurrency;
  const money = (minor: number | null | undefined) =>
    minor === null || minor === undefined ? "—" : formatMoneyMinor(minor, currency);
  const n = Math.abs(event.quantity ?? 0);
  const facts: string[] = [];
  const add = (key: MessageKey, value: string | null | undefined) => {
    if (value) facts.push(t(key, { value }));
  };
  let title: string;
  switch (event.kind) {
    case "product_created":
      title = t("lifecycle.ev.product_created");
      break;
    case "variant_added":
      title = t("lifecycle.ev.variant_added");
      break;
    case "price_set":
      title = t("lifecycle.ev.price_set", { amount: money(event.amountMinor) });
      break;
    case "opening_stock":
      title = t("lifecycle.ev.opening_stock", { n: signed(event.quantity ?? 0) });
      add("lifecycle.fact.at", event.toLocation);
      break;
    case "stock_received":
      title = t("lifecycle.ev.stock_received", { n });
      add("lifecycle.fact.supplier", event.supplierName);
      add("lifecycle.fact.reference", event.reference);
      if (event.unitCostMinor !== null && event.unitCostMinor !== undefined)
        facts.push(t("lifecycle.fact.costEach", { value: money(event.unitCostMinor) }));
      add("lifecycle.fact.at", event.toLocation);
      break;
    case "stock_adjusted":
      title = t("lifecycle.ev.stock_adjusted", { n: signed(event.quantity ?? 0) });
      add("lifecycle.fact.at", event.toLocation ?? event.fromLocation);
      break;
    case "stock_corrected":
      title = t("lifecycle.ev.stock_corrected", { n: signed(event.quantity ?? 0) });
      add("lifecycle.fact.at", event.toLocation ?? event.fromLocation);
      break;
    case "stock_transferred":
      title = t("lifecycle.ev.stock_transferred", { n });
      if (event.fromLocation || event.toLocation)
        facts.push(
          t("lifecycle.fact.fromTo", {
            from: event.fromLocation ?? "—",
            to: event.toLocation ?? "—",
          }),
        );
      break;
    case "stock_issued":
      title = t("lifecycle.ev.stock_issued", { n });
      add("lifecycle.fact.at", event.fromLocation);
      break;
    case "sold":
      title = t("lifecycle.ev.sold", { n, amount: money(event.amountMinor) });
      if (event.unitPriceMinor !== null && event.unitPriceMinor !== undefined)
        facts.push(t("lifecycle.fact.priceEach", { value: money(event.unitPriceMinor) }));
      add("lifecycle.fact.customer", event.customerName);
      break;
    case "sale_cancelled":
      title = t("lifecycle.ev.sale_cancelled", { n });
      add("lifecycle.fact.reason", event.reason);
      break;
    case "order_shipped":
      title = t("lifecycle.ev.order_shipped", { n });
      add("lifecycle.fact.from", event.fromLocation);
      break;
    case "returned":
      title = t("lifecycle.ev.returned", { n, amount: money(event.amountMinor) });
      facts.push(t(event.restocked ? "lifecycle.fact.restocked" : "lifecycle.fact.notRestocked"));
      if (event.restocked) add("lifecycle.fact.at", event.toLocation);
      add("lifecycle.fact.reason", event.reason);
      break;
    case "added_to_sale": {
      const off =
        event.percentBp !== null && event.percentBp !== undefined
          ? `${Math.round(event.percentBp) / 100}%`
          : money(event.amountMinor);
      title = t("lifecycle.ev.added_to_sale", { name: event.saleName ?? "", off });
      if (event.startsAt || event.endsAt)
        facts.push(
          t("lifecycle.fact.runs", {
            from: event.startsAt ? formatDate(event.startsAt) : "—",
            to: event.endsAt ? formatDate(event.endsAt) : t("lifecycle.noEnd"),
          }),
        );
      break;
    }
    case "published_online":
      title = t("lifecycle.ev.published_online");
      break;
    case "archived":
      title = t("lifecycle.ev.archived");
      add("lifecycle.fact.reason", event.reason);
      break;
    case "variant_archived":
      title = t("lifecycle.ev.variant_archived");
      add("lifecycle.fact.reason", event.reason);
      break;
  }
  add("lifecycle.fact.note", event.note);
  return { title, facts };
}

function dayKey(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

// ─── List ────────────────────────────────────────────────────────────────────────────────────────

interface ListProps {
  client: LifecycleClient | null;
  canRead: boolean;
  onOpen: (productId: string) => void;
  onBack: () => void;
}

export function ProductLifecycleListScreen(props: ListProps) {
  const { t } = useI18n();
  if (!props.canRead || !props.client) {
    return (
      <ReportingUnavailable
        title={t("lifecycle.title")}
        canRead={props.canRead}
        onBack={props.onBack}
      />
    );
  }
  return <ListContent {...props} client={props.client} />;
}

function ListContent({ client, onOpen, onBack }: ListProps & { client: LifecycleClient }) {
  const { t } = useI18n();
  const [search, setSearch] = useState("");
  const [query, setQuery] = useState("");
  const [status, setStatus] = useState<Status>("active");
  const [more, setMore] = useState<{ items: ProductLifecycleListItem[]; cursor: string | null }>({
    items: [],
    cursor: null,
  });
  const [loadingMore, setLoadingMore] = useState(false);

  useEffect(() => {
    const timer = setTimeout(() => setQuery(search.trim()), 300);
    return () => clearTimeout(timer);
  }, [search]);

  const load = useCallback(async (): Promise<ProductLifecycleListResponse> => {
    const page = await client.listProductLifecycle({
      status,
      limit: 50,
      ...(query ? { search: query } : {}),
    });
    setMore({ items: [], cursor: page.pageInfo.hasMore ? page.pageInfo.nextCursor : null });
    return page;
  }, [client, query, status]);
  const { state, reload } = useAsync(load, { live: true });

  const loadMore = async () => {
    if (!more.cursor) return;
    setLoadingMore(true);
    try {
      const page = await client.listProductLifecycle({
        status,
        limit: 50,
        cursor: more.cursor,
        ...(query ? { search: query } : {}),
      });
      setMore((current) => ({
        items: [...current.items, ...page.items],
        cursor: page.pageInfo.hasMore ? page.pageInfo.nextCursor : null,
      }));
    } finally {
      setLoadingMore(false);
    }
  };

  return (
    <ReportPageFrame title={t("lifecycle.title")} onBack={onBack}>
      <Body>{t("lifecycle.intro")}</Body>
      <SearchField
        testID="lifecycle-search"
        value={search}
        onChangeText={setSearch}
        placeholder={t("lifecycle.searchPlaceholder")}
      />
      <FilterChips<Status>
        testIDPrefix="lifecycle-status"
        selected={status}
        onSelect={setStatus}
        options={[
          { value: "active", label: t("lifecycle.status.active") },
          { value: "archived", label: t("lifecycle.status.archived") },
          { value: "all", label: t("lifecycle.status.all") },
        ]}
      />
      <ReportAsyncState
        state={state}
        reload={reload}
        isEmpty={(data) => data.items.length === 0}
        emptyMessage={query ? t("lifecycle.noMatch") : t("lifecycle.empty")}
      >
        {(data) => (
          <View style={{ gap: 8 }}>
            {[...data.items, ...more.items].map((item) => (
              <PressableRow
                key={item.productId}
                testID={`lifecycle-item-${item.productId}`}
                onPress={() => onOpen(item.productId)}
              >
                <ReportRow
                  title={item.name}
                  meta={[
                    item.archived ? t("lifecycle.archived") : null,
                    item.brandName,
                    item.styleCode,
                    item.lastSoldAt
                      ? t("lifecycle.lastSoldOn", { date: formatDate(item.lastSoldAt) })
                      : t("lifecycle.notSoldYet"),
                  ]}
                  value={t("lifecycle.inStockN", { n: item.onHandQuantity })}
                  caption={t("lifecycle.soldN", { n: item.unitsSold })}
                  tone={item.onHandQuantity <= 0 ? "negative" : "neutral"}
                />
              </PressableRow>
            ))}
            {more.cursor ? (
              <PrimaryButton
                label={loadingMore ? t("report.loading") : t("lifecycle.loadMore")}
                disabled={loadingMore}
                onPress={() => void loadMore()}
              />
            ) : null}
          </View>
        )}
      </ReportAsyncState>
    </ReportPageFrame>
  );
}

// ─── Detail ──────────────────────────────────────────────────────────────────────────────────────

interface DetailProps {
  client: LifecycleClient | null;
  canRead: boolean;
  productId: string;
  onBack: () => void;
}

export function ProductLifecycleDetailScreen(props: DetailProps) {
  const { t } = useI18n();
  if (!props.canRead || !props.client) {
    return (
      <ReportingUnavailable
        title={t("lifecycle.title")}
        canRead={props.canRead}
        onBack={props.onBack}
      />
    );
  }
  return <DetailContent {...props} client={props.client} />;
}

function DetailContent({ client, productId, onBack }: DetailProps & { client: LifecycleClient }) {
  const { t } = useI18n();
  const load = useCallback(
    () => client.getProductLifecycle(productId, { limit: 1000 }),
    [client, productId],
  );
  const { state, reload } = useAsync(load, { live: true });
  const title = state.status === "success" ? state.data.product.name : t("lifecycle.title");
  return (
    <ReportPageFrame title={title} onBack={onBack}>
      <ReportAsyncState state={state} reload={reload} isEmpty={() => false} emptyMessage="">
        {(data) => <LifecycleData data={data} />}
      </ReportAsyncState>
    </ReportPageFrame>
  );
}

export function LifecycleData({ data }: { data: ProductLifecycleResponse }) {
  const { t } = useI18n();
  const [group, setGroup] = useState<Group>("all");
  const [variant, setVariant] = useState<string>("all");
  const { product, summary, variants } = data;
  const sales = summary.salesByCurrency[0] ?? null;
  const currency = sales?.currency ?? variants.find((v) => v.currency)?.currency ?? "EGP";
  const money = (minor: number) => formatMoneyMinor(minor, currency);

  const counts = useMemo(() => {
    const result: Record<Group, number> = {
      all: data.events.length,
      sales: 0,
      stock: 0,
      returns: 0,
      catalogue: 0,
    };
    for (const event of data.events) result[GROUP_OF[event.kind]] += 1;
    return result;
  }, [data.events]);

  const days = useMemo(() => {
    const shown = data.events.filter(
      (event) =>
        (group === "all" || GROUP_OF[event.kind] === group) &&
        (variant === "all" || !event.variantId || event.variantId === variant),
    );
    const byDay: { day: string; events: ProductLifecycleEvent[] }[] = [];
    for (const event of shown) {
      const day = dayKey(event.at);
      const last = byDay[byDay.length - 1];
      if (last && last.day === day) last.events.push(event);
      else byDay.push({ day, events: [event] });
    }
    return byDay;
  }, [data.events, group, variant]);

  return (
    <View style={{ gap: 14 }}>
      <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 6 }}>
        <Badge
          tone="neutral"
          label={t("lifecycle.addedOn", { date: formatDate(product.createdAt) })}
        />
        {product.onWebsite ? <Badge tone="online" label={t("lifecycle.onWebsite")} /> : null}
        {product.archived ? (
          <Badge
            tone="warning"
            label={t("lifecycle.archivedOn", {
              date: product.archivedAt ? formatDate(product.archivedAt) : "—",
            })}
          />
        ) : (
          <Badge tone="success" label={t("lifecycle.status.active")} />
        )}
      </View>
      {product.brandName || product.styleCode || product.categoryNames.length ? (
        <Body>
          {[product.brandName, product.styleCode, product.categoryNames.join(", ")]
            .filter(Boolean)
            .join(" · ")}
        </Body>
      ) : null}

      <KpiGrid>
        <KpiTile
          icon="package-variant-closed"
          label={t("lifecycle.stat.inStock")}
          value={String(summary.onHandQuantity)}
          tone={summary.onHandQuantity <= 0 ? "danger" : "brand"}
          detail={t("lifecycle.stat.sizes", { n: variants.filter((v) => !v.archived).length })}
        />
        <KpiTile
          icon="cash-register"
          label={t("lifecycle.stat.sold")}
          value={String(summary.unitsSold)}
          tone="success"
          detail={
            summary.lastSoldAt
              ? t("lifecycle.stat.lastOn", { date: formatDate(summary.lastSoldAt) })
              : t("lifecycle.notSoldYet")
          }
        />
        <KpiTile
          icon="truck-delivery-outline"
          label={t("lifecycle.stat.received")}
          value={String(summary.unitsReceived)}
          detail={
            summary.lastReceivedAt
              ? t("lifecycle.stat.lastOn", { date: formatDate(summary.lastReceivedAt) })
              : t("lifecycle.never")
          }
        />
        <KpiTile
          icon="keyboard-return"
          label={t("lifecycle.stat.returned")}
          value={String(summary.unitsReturned)}
          tone={summary.unitsReturned > 0 ? "warning" : "neutral"}
          detail={
            summary.unitsSold
              ? t("lifecycle.stat.returnRate", {
                  rate: `${Math.round((summary.unitsReturned / summary.unitsSold) * 1000) / 10}%`,
                })
              : "—"
          }
        />
      </KpiGrid>
      {sales ? (
        <ReportRow
          eyebrow={t("lifecycle.stat.sales")}
          title={t("lifecycle.stat.orders", { n: sales.orderCount })}
          meta={[
            summary.firstSoldAt
              ? t("lifecycle.stat.firstLast", {
                  first: formatDate(summary.firstSoldAt),
                  last: summary.lastSoldAt ? formatDate(summary.lastSoldAt) : "—",
                })
              : null,
          ]}
          value={money(sales.netSalesMinor)}
          caption={
            sales.estimatedProfitMinor !== null
              ? t("lifecycle.stat.profit", { amount: money(sales.estimatedProfitMinor) })
              : undefined
          }
          tone="positive"
        />
      ) : null}

      <SectionHeading title={t("lifecycle.sizes")} />
      <Surface style={{ gap: 2 }}>
        {variants.map((v, index) => (
          <View key={v.variantId} style={{ gap: 2 }}>
            {index > 0 ? <Divider /> : null}
            <InfoRow
              label={`${v.label ?? v.sku}${v.archived ? ` · ${t("lifecycle.archived")}` : ""}`}
              value={t("lifecycle.sizeLine", {
                stock: v.onHandQuantity,
                sold: v.unitsSold,
                price:
                  v.priceMinor !== null
                    ? formatMoneyMinor(v.priceMinor, v.currency ?? currency)
                    : "—",
              })}
            />
          </View>
        ))}
      </Surface>

      <SectionHeading title={t("lifecycle.timeline")} />
      <FilterChips<Group>
        testIDPrefix="lifecycle-group"
        selected={group}
        onSelect={setGroup}
        options={(["all", "sales", "stock", "returns", "catalogue"] as const).map((g) => ({
          value: g,
          label: t(`lifecycle.group.${g}` as MessageKey),
          count: counts[g],
        }))}
      />
      {variants.length > 1 ? (
        <FilterChips<string>
          testIDPrefix="lifecycle-size"
          selected={variant}
          onSelect={setVariant}
          options={[
            { value: "all", label: t("lifecycle.allSizes") },
            ...variants.map((v) => ({ value: v.variantId, label: v.label ?? v.sku })),
          ]}
        />
      ) : null}
      {days.length === 0 ? (
        <Body testID="lifecycle-no-events">{t("lifecycle.noEvents")}</Body>
      ) : (
        days.map(({ day, events }) => (
          <View key={day} style={{ gap: 8 }}>
            <Eyebrow>{formatDate(day)}</Eyebrow>
            {events.map((event, index) => (
              <TimelineEvent
                key={`${event.kind}-${event.at}-${index}`}
                event={event}
                currency={currency}
              />
            ))}
          </View>
        ))
      )}
      {data.truncated ? (
        <Body>
          {t("lifecycle.truncated", { shown: data.events.length, total: data.eventCount })}
        </Body>
      ) : null}
    </View>
  );
}

function TimelineEvent({ event, currency }: { event: ProductLifecycleEvent; currency: string }) {
  const { t, isRTL, dir } = useI18n();
  const { styles, toneColors } = useStyles();
  const { title, facts } = describeLifecycleEvent(event, t, currency);
  const tone = toneColors[TONE[GROUP_OF[event.kind]]];
  const who = event.actorName
    ? t("lifecycle.by", { name: event.actorName })
    : event.kind === "sold" && event.channel === "online"
      ? t("lifecycle.byWebsite")
      : null;
  const align = { textAlign: startAlign(isRTL), writingDirection: dir } as const;
  return (
    <View style={[styles.event, { direction: dir }]} testID={`lifecycle-event-${event.kind}`}>
      <View style={[styles.dot, { backgroundColor: tone.bg }]}>
        <AppIcon name={ICON[event.kind]} size={18} color={tone.ink} />
      </View>
      <View style={styles.card}>
        <Text style={[styles.title, align]}>{title}</Text>
        <View style={styles.metaRow}>
          <Text style={styles.meta}>{formatTime(event.at)}</Text>
          {event.variantLabel ? <Badge tone="neutral" label={event.variantLabel} /> : null}
          {event.channel ? <ChannelBadge channel={event.channel} /> : null}
          {event.cancelledLater ? (
            <Badge tone="danger" label={t("lifecycle.cancelledLater")} />
          ) : null}
        </View>
        {who || event.orderNumber ? (
          <Text style={[styles.meta, align]}>
            {[who, event.orderNumber ? t("lifecycle.order", { number: event.orderNumber }) : null]
              .filter(Boolean)
              .join(" · ")}
          </Text>
        ) : null}
        {facts.map((fact) => (
          <Text key={fact} style={[styles.fact, align]}>
            {fact}
          </Text>
        ))}
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    event: { flexDirection: "row", gap: spacing.sm, alignItems: "flex-start" },
    dot: {
      width: 34,
      height: 34,
      borderRadius: 17,
      alignItems: "center",
      justifyContent: "center",
      marginTop: 2,
    },
    card: {
      flex: 1,
      minWidth: 0,
      gap: 4,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceRaised,
    },
    title: { color: colors.ink, ...typography.bodySmall, fontWeight: "700" },
    metaRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 6 },
    meta: { color: colors.inkMuted, ...typography.caption },
    fact: { color: colors.inkSubtle, ...typography.caption },
  });
  const toneColors: Record<Tone, { bg: string; ink: string }> = {
    success: { bg: colors.successSoft, ink: colors.success },
    brand: { bg: colors.brandSoft, ink: colors.brand },
    warning: { bg: colors.warningSoft, ink: colors.warning },
    neutral: { bg: colors.surfaceMuted, ink: colors.inkMuted },
  };
  return { styles, toneColors };
});
