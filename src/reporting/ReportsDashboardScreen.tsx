import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useI18n, type MessageKey } from "../i18n";
import { formatDateTime } from "../i18n/format-date";
import { formatMoneyMinor } from "../products/display";
import { ColumnChart, ShareBars } from "../ui/charts";
import { Body, Eyebrow, SectionHeading, webLift } from "../ui/components";
import { AppIcon, type AppIconName } from "../ui/Icon";
import { ChangeChip, KpiGrid, KpiTile } from "../ui/insight";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useAsync } from "../ui/useAsync";
import { PressableScale } from "../ui/PressableScale";
import type { ReportingAdapter } from "./adapter";
import { DEFAULT_REPORT_RANGE } from "./date-range";
import { InsightsOverview } from "./InsightsOverview";
import { fillDailyTrend } from "./trend-fill";
import type { CurrencySalesGroup, DashboardReport, ReportDateRange } from "./model";
import {
  CurrencySelector,
  DateRangeControls,
  ReportAsyncState,
  ReportMetaBlock,
  ReportPageFrame,
  ReportingUnavailable,
} from "./ReportingCommon";

export interface ReportsDashboardScreenProps {
  adapter: ReportingAdapter | null;
  canRead: boolean;
  onOpen: (
    report:
      | "daily"
      | "drawer"
      | "sales"
      | "products"
      | "profitability"
      | "inventory"
      | "lifecycle"
      | "returns"
      | "promotions"
      | "suppliers"
      | "expenses"
      | "activity",
  ) => void;
  onBack: () => void;
}

export function ReportsDashboardScreen(props: ReportsDashboardScreenProps) {
  const { t } = useI18n();
  if (!props.canRead || !props.adapter) {
    return (
      <ReportingUnavailable
        title={t("reportDash.reportsTitle")}
        canRead={props.canRead}
        onBack={props.onBack}
      />
    );
  }
  return <DashboardContent {...props} adapter={props.adapter} />;
}

function DashboardContent({
  adapter,
  onOpen,
  onBack,
}: ReportsDashboardScreenProps & { adapter: ReportingAdapter }) {
  const { t } = useI18n();
  const [range, setRange] = useState<ReportDateRange>(DEFAULT_REPORT_RANGE);
  const [currency, setCurrency] = useState<string | undefined>();
  const load = useCallback(() => adapter.getDashboard({ range }), [adapter, range]);
  const { state, reload } = useAsync(load, { live: true });
  // The same-length period just before, for the up/down chips. Optional: it never blocks the report.
  const loadPrevious = useCallback(
    () => adapter.getDashboard({ range, previous: true }).catch(() => null),
    [adapter, range],
  );
  const previous = useAsync(loadPrevious, { live: true });

  return (
    <ReportPageFrame title={t("reportDash.title")} onBack={onBack}>
      <DateRangeControls value={range} onChange={setRange} />
      <ReportAsyncState
        state={state}
        reload={reload}
        isEmpty={(data) =>
          data.insights === null &&
          data.currencies.length === 0 &&
          data.topProducts.length === 0 &&
          data.noSalesWithCurrentStock.length === 0
        }
        emptyMessage={t("reportDash.empty")}
      >
        {(data) => (
          <DashboardData
            data={data}
            previous={previous.state.status === "success" ? previous.state.data : null}
            range={range}
            selectedCurrency={currency}
            onCurrencyChange={setCurrency}
            onOpen={onOpen}
          />
        )}
      </ReportAsyncState>
    </ReportPageFrame>
  );
}

type ReportKey = Parameters<ReportsDashboardScreenProps["onOpen"]>[0];

const REPORT_TILES: readonly { key: ReportKey; nameKey: MessageKey; icon: AppIconName }[] = [
  { key: "daily", nameKey: "reportName.daily", icon: "calendar-today" },
  { key: "drawer", nameKey: "reportName.drawer", icon: "cash-register" },
  { key: "sales", nameKey: "reportName.sales", icon: "chart-line" },
  { key: "products", nameKey: "reportName.products", icon: "hanger" },
  { key: "profitability", nameKey: "reportName.profitability", icon: "cash-plus" },
  { key: "inventory", nameKey: "reportName.inventory", icon: "warehouse" },
  { key: "lifecycle", nameKey: "reportName.lifecycle", icon: "timeline-text-outline" },
  { key: "returns", nameKey: "reportName.returns", icon: "keyboard-return" },
  { key: "promotions", nameKey: "reportName.promotions", icon: "ticket-percent-outline" },
  { key: "suppliers", nameKey: "reportName.suppliers", icon: "truck-outline" },
  { key: "expenses", nameKey: "expenses.title", icon: "cash-minus" },
  { key: "activity", nameKey: "activity.title", icon: "history" },
];

function DashboardData({
  data,
  previous,
  range,
  selectedCurrency,
  onCurrencyChange,
  onOpen,
}: {
  data: DashboardReport;
  previous: DashboardReport | null;
  range: ReportDateRange;
  selectedCurrency?: string;
  onCurrencyChange: (currency: string | undefined) => void;
  onOpen: ReportsDashboardScreenProps["onOpen"];
}) {
  const { t } = useI18n();
  const { styles } = useStyles();
  const groups = selectedCurrency
    ? data.currencies.filter((group) => group.currency === selectedCurrency)
    : data.currencies;
  const products = selectedCurrency
    ? data.topProducts.filter((product) => product.currency === selectedCurrency)
    : data.topProducts;
  return (
    <View style={styles.stack}>
      <ReportMetaBlock meta={data.meta} />
      {data.insights ? (
        <InsightsOverview
          data={data.insights}
          payrollNetMinor={data.payrollNetMinor}
          expensesMinor={data.expensesMinor ?? null}
        />
      ) : null}
      <CurrencySelector
        currencies={data.currencies.map((group) => group.currency)}
        selected={selectedCurrency}
        onChange={onCurrencyChange}
      />
      {groups.map((group) => (
        <CurrencyDashboard
          key={group.currency}
          group={group}
          range={range}
          previous={previous?.currencies.find((entry) => entry.currency === group.currency) ?? null}
        />
      ))}

      <SectionHeading title={t("reportDash.topProducts")} />
      {products.length === 0 ? <Body>{t("reportDash.noProductSales")}</Body> : null}
      {products.length > 0 ? (
        <ShareBars
          testID="top-products"
          rows={products.map((product) => ({
            key: `${product.currency}-${product.id}`,
            label: product.productName,
            value: product.netMinor ?? 0,
            detail: t("reportDash.piecesShort", { count: product.unitsSold ?? 0 }),
          }))}
          formatValue={(value) => formatMoneyMinor(value, products[0]?.currency ?? "EGP")}
        />
      ) : null}

      <SectionHeading
        title={t("reportDash.stockSummary")}
        detail={formatDateTime(data.stock.asOf)}
      />
      <KpiGrid>
        <KpiTile
          icon="package-variant-closed"
          label={t("reportDash.onHand")}
          value={String(data.stock.totalOnHand)}
        />
        <KpiTile
          icon="shape-outline"
          label={t("reportDash.variants")}
          value={String(data.stock.variantCount)}
        />
      </KpiGrid>

      <SectionHeading
        title={t("reportDash.noSalesWithStock")}
        detail={
          data.noSalesWithCurrentStock.length > 0
            ? `${data.noSalesWithCurrentStock.length}${data.noSalesHasMore ? "+" : ""}`
            : undefined
        }
      />
      {data.noSalesWithCurrentStock.length === 0 ? (
        <Body>{t("reportDash.noMatchingProducts")}</Body>
      ) : (
        <View style={styles.compactList}>
          {data.noSalesWithCurrentStock.map((item) => (
            <View key={item.id} style={styles.compactRow}>
              <View style={styles.compactCopy}>
                <Text numberOfLines={1} style={styles.compactTitle}>
                  {item.productName}
                </Text>
                {item.sku ? (
                  <Text numberOfLines={1} style={styles.compactDetail}>
                    {item.sku}
                  </Text>
                ) : null}
              </View>
              <Text style={styles.compactValue}>
                {t("reportDash.onHandShort", { count: item.currentOnHand ?? 0 })}
              </Text>
            </View>
          ))}
        </View>
      )}

      <Eyebrow>{t("reportDash.detailedReports")}</Eyebrow>
      <View style={styles.reportGrid}>
        {REPORT_TILES.map((report) => (
          <ReportTile
            key={report.key}
            testID={`open-report-${report.key}`}
            icon={report.icon}
            label={t(report.nameKey)}
            onPress={() => onOpen(report.key)}
          />
        ))}
      </View>
    </View>
  );
}

function ReportTile({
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
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      onPress={onPress}
      {...webLift}
      style={({ pressed }) => [styles.reportTile, pressed && styles.pressed]}
    >
      <View style={styles.reportIcon}>
        <AppIcon name={icon} size={20} color={colors.brand} />
      </View>
      <Text numberOfLines={2} style={styles.reportLabel}>
        {label}
      </Text>
    </PressableScale>
  );
}

function CurrencyDashboard({
  group,
  range,
  previous,
}: {
  group: CurrencySalesGroup;
  range: ReportDateRange;
  previous: CurrencySalesGroup | null;
}) {
  const { t } = useI18n();
  const { styles } = useStyles();
  const money = (value: number) => formatMoneyMinor(value, group.currency);
  const trend = fillDailyTrend(group.trend, range);
  const chip = (current: number, before: number | null | undefined, invert = false) =>
    before === undefined || before === null ? undefined : (
      <ChangeChip current={current} previous={before} invert={invert} />
    );
  return (
    <View testID={`currency-group-${group.currency}`} style={styles.stack}>
      <SectionHeading
        title={group.currency}
        detail={previous ? t("reportDash.vsBefore") : undefined}
      />
      <KpiGrid>
        <KpiTile
          testID={`kpi-net-${group.currency}`}
          icon="cash-register"
          label={t("reportDash.netAfterReturns")}
          value={money(group.sales.afterReturnsMinor ?? group.sales.netMinor)}
          detail={
            group.returns.acceptedReturnedMinor > 0
              ? t("reportDash.returnedShort", {
                  amount: money(group.returns.acceptedReturnedMinor),
                })
              : undefined
          }
          trailing={chip(
            group.sales.afterReturnsMinor ?? group.sales.netMinor,
            previous?.sales.afterReturnsMinor ?? previous?.sales.netMinor,
          )}
        />
        <KpiTile
          icon="receipt-text-outline"
          label={t("reportDash.orders")}
          value={String(group.sales.orders)}
          trailing={chip(group.sales.orders, previous?.sales.orders)}
        />
        <KpiTile
          icon="basket-outline"
          label={t("reportDash.aov")}
          value={
            group.sales.averageOrderValueMinor === null
              ? t("reportDash.notAvailable")
              : money(group.sales.averageOrderValueMinor)
          }
          trailing={
            group.sales.averageOrderValueMinor === null
              ? undefined
              : chip(group.sales.averageOrderValueMinor, previous?.sales.averageOrderValueMinor)
          }
        />
        <KpiTile
          icon="tag-outline"
          label={t("reportDash.gross")}
          value={money(group.sales.grossMinor)}
          detail={t("reportDash.discountsShort", { amount: money(group.sales.discountMinor) })}
        />
      </KpiGrid>

      {trend.length > 1 ? (
        <>
          <SectionHeading title={t("reportDash.salesTrend")} />
          <ColumnChart
            testID={`trend-${group.currency}`}
            points={trend.map((point) => ({
              key: point.fromInclusive,
              label: point.label,
              value: point.netMinor,
            }))}
            formatValue={money}
            summary={trend.map((point) => `${point.label}: ${money(point.netMinor)}`).join(", ")}
          />
        </>
      ) : null}

      <SectionHeading title={t("reportDash.returnsSeparate")} />
      <KpiGrid>
        <KpiTile
          icon="keyboard-return"
          label={t("reportDash.returnCount")}
          value={String(group.returns.returnCount)}
          detail={money(group.returns.acceptedReturnedMinor)}
          trailing={chip(group.returns.returnCount, previous?.returns.returnCount, true)}
        />
        <KpiTile
          icon="cash-refund"
          label={t("reportDash.succeededRefunded")}
          value={money(group.returns.succeededRefundedMinor)}
          tone={group.returns.pendingRefundMinor > 0 ? "warning" : "neutral"}
          detail={
            group.returns.pendingRefundMinor > 0
              ? t("reportDash.pendingShort", { amount: money(group.returns.pendingRefundMinor) })
              : undefined
          }
        />
      </KpiGrid>

      <Breakdown
        title={t("reportDash.posVsOnline")}
        rows={group.channels}
        currency={group.currency}
      />
      <Breakdown
        title={t("reportDash.brandBreakdown")}
        rows={group.brands}
        currency={group.currency}
      />
    </View>
  );
}

function Breakdown({
  title,
  rows,
  currency,
}: {
  title: string;
  rows: CurrencySalesGroup["channels"];
  currency: string;
}) {
  const { t } = useI18n();
  const { styles } = useStyles();
  return (
    <View style={styles.stack}>
      <SectionHeading title={title} />
      <ShareBars
        rows={rows.map((row) => ({
          key: row.id,
          label: row.label,
          value: row.netMinor,
          detail: [
            t("reportDash.ordersShort", { count: row.orders }),
            row.itemsSold !== undefined
              ? t("reportDash.piecesShort", { count: row.itemsSold })
              : null,
          ]
            .filter(Boolean)
            .join(" · "),
        }))}
        formatValue={(value) => formatMoneyMinor(value, currency)}
      />
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    stack: { gap: spacing.md },
    compactList: {
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
      overflow: "hidden",
    },
    compactRow: {
      minHeight: 52,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderBottomWidth: 1,
      borderBottomColor: colors.borderSoft,
    },
    compactCopy: { flex: 1, minWidth: 0, gap: 2 },
    compactTitle: { color: colors.ink, ...typography.bodySmall, fontWeight: "700" },
    compactDetail: { color: colors.inkSubtle, ...typography.caption },
    compactValue: { color: colors.inkMuted, ...typography.caption, fontWeight: "800" },
    reportGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    reportTile: {
      flexGrow: 1,
      flexBasis: "46%",
      maxWidth: "48.5%",
      minWidth: 136,
      minHeight: 64,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
    },
    reportIcon: {
      width: 36,
      height: 36,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    reportLabel: {
      flex: 1,
      minWidth: 0,
      color: colors.ink,
      ...typography.bodySmall,
      fontWeight: "700",
    },
    pressed: { opacity: 0.85 },
  });
  return { colors, styles };
});
