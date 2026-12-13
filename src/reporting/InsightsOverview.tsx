import type { ReportInsightsResponse } from "@shifted/clothing-commerce-sdk";
import { Text, View } from "react-native";

import { useI18n, type MessageKey } from "../i18n";
import { formatMoneyMinor } from "../products/display";
import { Body, DetailCard, InfoRow, SummaryStrip } from "../ui/components";
import { useTheme } from "../ui/useTheme";
import { GrowBar } from "../ui/animated";

/**
 * The business overview on the Reports home: the owner's everyday questions answered in plain words —
 * money in and profit, how customers paid, when the shop is busy, what sells, who buys, website orders,
 * cancellations, stock health and value, and who owes whom.
 */

const PAYMENT_LABEL: Record<string, MessageKey> = {
  cash: "insights.method.cash",
  card: "insights.method.card",
  instapay: "insights.method.instapay",
  wallet: "insights.method.wallet",
  cash_on_delivery: "insights.method.cod",
  electronic: "insights.method.electronic",
};

function percent(part: number, whole: number, locale: string): string {
  if (!whole) return "—";
  return new Intl.NumberFormat(locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB", {
    style: "percent",
    maximumFractionDigits: 1,
  }).format(part / whole);
}

function Bar({ value, max, testID }: { value: number; max: number; testID?: string }) {
  const { colors } = useTheme();
  const width = max > 0 ? Math.max(2, Math.round((value / max) * 100)) : 0;
  return (
    <View
      testID={testID}
      style={{
        height: 8,
        borderRadius: 999,
        backgroundColor: colors.surfaceMuted,
        overflow: "hidden",
      }}
    >
      <GrowBar
        axis="width"
        size={width}
        style={{ height: "100%", borderRadius: 999, backgroundColor: colors.accent }}
      />
    </View>
  );
}

function BarRow({
  label,
  value,
  amount,
  max,
  note,
}: {
  label: string;
  value: string;
  amount: number;
  max: number;
  note?: string;
}) {
  const { colors } = useTheme();
  const { dir } = useI18n();
  return (
    <View style={{ gap: 4 }}>
      <View
        style={{ flexDirection: "row", justifyContent: "space-between", gap: 12, direction: dir }}
      >
        <Text style={{ color: colors.ink, fontSize: 14, flexShrink: 1 }}>{label}</Text>
        <Text style={{ color: colors.ink, fontSize: 14, fontWeight: "600" }}>{value}</Text>
      </View>
      <Bar value={amount} max={max} />
      {note ? <Text style={{ color: colors.inkMuted, fontSize: 12 }}>{note}</Text> : null}
    </View>
  );
}

export function InsightsOverview({
  data,
  payrollNetMinor,
  expensesMinor = null,
}: {
  data: ReportInsightsResponse;
  payrollNetMinor: number | null;
  expensesMinor?: number | null;
}) {
  const { t, locale } = useI18n();
  const { colors } = useTheme();
  const currency = data.sales[0]?.currency ?? data.balances.currency;
  const money = (minor: number) => formatMoneyMinor(minor, currency);
  const sales = data.sales.find((row) => row.currency === currency);
  const net = sales?.netSalesMinor ?? 0;
  const orders = sales?.orderCount ?? 0;
  const units = sales?.unitsSold ?? 0;
  // Goods that came back are not sales, and their profit is gone with them.
  const returned = sales?.returnedValueMinor ?? 0;
  const profit = (sales?.estimatedGrossProfitMinor ?? 0) - (sales?.returnedProfitMinor ?? 0);
  const costedNet = sales?.netSalesWithCostMinor ?? 0;
  const tag = locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB";

  const payments = data.paymentMethods.filter((row) => row.currency === currency);
  const paymentsTotal = payments.reduce((sum, row) => sum + row.amountMinor, 0);
  const days = Array.from({ length: 7 }, (_, index) => {
    const row = data.byWeekday.find((d) => d.weekday === index + 1 && d.currency === currency);
    return { weekday: index + 1, orders: row?.orderCount ?? 0, net: row?.netSalesMinor ?? 0 };
  });
  const maxDay = Math.max(0, ...days.map((d) => d.net));
  const hours = data.byHour.filter((row) => row.currency === currency);
  const maxHourOrders = Math.max(0, ...hours.map((h) => h.orderCount));
  const busiestHour = hours.find((h) => h.orderCount === maxHourOrders && maxHourOrders > 0);
  const busiestDay = days.find((d) => d.net === maxDay && maxDay > 0);
  const dayName = (weekday: number) =>
    // 2026-01-05 is a Monday, so ISO weekday 1..7 maps onto 5..11 January.
    new Intl.DateTimeFormat(tag, { weekday: "long" }).format(new Date(2026, 0, 4 + weekday));
  const hourName = (hour: number) =>
    new Intl.DateTimeFormat(tag, { hour: "numeric" }).format(new Date(2026, 0, 5, hour));
  const categories = data.categories.filter((row) => row.currency === currency);
  const maxCategory = Math.max(0, ...categories.map((row) => row.netSalesMinor));
  const topCustomers = data.topCustomers.filter((row) => row.currency === currency).slice(0, 5);
  const cancellations = data.cancellations.filter((row) => row.currency === currency);
  const cancelledCount = cancellations.reduce((sum, row) => sum + row.cancelledOrderCount, 0);
  const cancelledValue = cancellations.reduce((sum, row) => sum + row.cancelledValueMinor, 0);
  const cod = data.onlineMoney.find((row) => row.currency === currency);
  const stockValue = data.stockValue.find((row) => row.currency === currency);

  return (
    <View testID="insights-overview" style={{ gap: 14 }}>
      <SummaryStrip
        testID="insights-kpis"
        items={[
          {
            label: t(returned > 0 ? "insights.netAfterReturns" : "insights.netSales"),
            value: money(net - returned),
            icon: "cash",
          },
          { label: t("insights.orders"), value: String(orders), icon: "receipt", tone: "neutral" },
          {
            label: t("insights.itemsSold"),
            value: String(units),
            icon: "tshirt-crew",
            tone: "neutral",
          },
          {
            label: t("insights.grossProfit"),
            value: costedNet > 0 ? money(profit) : "—",
            icon: "trending-up",
            tone: "accent",
          },
        ]}
      />

      <DetailCard title={t("insights.moneyIn")}>
        {returned > 0 ? (
          <>
            <InfoRow label={t("insights.netSales")} value={money(net)} />
            <InfoRow label={t("insights.returned")} value={`− ${money(returned)}`} />
          </>
        ) : null}
        <InfoRow
          label={t("insights.avgOrder")}
          value={orders ? money(Math.round(net / orders)) : "—"}
        />
        <InfoRow
          label={t("insights.itemsPerOrder")}
          value={orders ? (units / orders).toFixed(1) : "—"}
        />
        <InfoRow label={t("insights.deliveryFees")} value={money(sales?.deliveryFeesMinor ?? 0)} />
        <InfoRow label={t("insights.costOfGoods")} value={money(sales?.costOfGoodsMinor ?? 0)} />
        <InfoRow
          label={t("insights.margin")}
          value={costedNet > 0 ? percent(profit, costedNet, locale) : "—"}
        />
        {payrollNetMinor !== null ? (
          <InfoRow label={t("insights.payroll")} value={money(payrollNetMinor)} />
        ) : null}
        {expensesMinor !== null ? (
          <InfoRow label={t("expenses.title")} value={money(expensesMinor)} />
        ) : null}
        {payrollNetMinor !== null && costedNet > 0 ? (
          <InfoRow
            testID="insights-kept"
            label={t(expensesMinor === null ? "insights.afterPayroll" : "insights.kept")}
            value={money(profit - payrollNetMinor - (expensesMinor ?? 0))}
          />
        ) : null}
        {sales && sales.unitsWithoutCost > 0 ? (
          <Body testID="insights-missing-cost">
            {t("insights.missingCost", {
              units: String(sales.unitsWithoutCost),
              amount: money(sales.netSalesWithoutCostMinor),
            })}
          </Body>
        ) : null}
      </DetailCard>

      <DetailCard title={t("insights.howPaid")}>
        {payments.length === 0 ? <Body>{t("insights.noPayments")}</Body> : null}
        <View style={{ gap: 12 }}>
          {payments.map((row) => (
            <BarRow
              key={row.method}
              label={t(PAYMENT_LABEL[row.method] ?? "insights.method.other")}
              value={money(row.amountMinor)}
              amount={row.amountMinor}
              max={paymentsTotal}
              note={t("insights.paymentShare", {
                share: percent(row.amountMinor, paymentsTotal, locale),
                count: String(row.paymentCount),
              })}
            />
          ))}
        </View>
      </DetailCard>

      <DetailCard title={t("insights.whenBusy")}>
        <Body>
          {busiestDay && busiestHour
            ? t("insights.busiestSummary", {
                day: dayName(busiestDay.weekday),
                hour: hourName(busiestHour.hour),
              })
            : t("insights.noBusyData")}
        </Body>
        <View style={{ gap: 12 }}>
          {days.map((d) => (
            <BarRow
              key={d.weekday}
              label={dayName(d.weekday)}
              value={money(d.net)}
              amount={d.net}
              max={maxDay}
              note={t("insights.ordersCount", { count: String(d.orders) })}
            />
          ))}
        </View>
      </DetailCard>

      <DetailCard title={t("insights.categories")}>
        {categories.length === 0 ? <Body>{t("insights.noSales")}</Body> : null}
        <View style={{ gap: 12 }}>
          {categories.map((row) => (
            <BarRow
              key={row.categoryId ?? "none"}
              label={row.categoryName ?? t("insights.noCategory")}
              value={money(row.netSalesMinor)}
              amount={row.netSalesMinor}
              max={maxCategory}
              note={t("insights.categoryNote", {
                units: String(row.unitsSold),
                share: percent(row.netSalesMinor, net, locale),
              })}
            />
          ))}
        </View>
      </DetailCard>

      <DetailCard title={t("insights.customers")}>
        <InfoRow label={t("insights.newCustomers")} value={String(data.customers.newCustomers)} />
        <InfoRow
          label={t("insights.returningCustomers")}
          value={String(data.customers.returningCustomers)}
        />
        <InfoRow label={t("insights.walkIns")} value={String(data.customers.walkInOrders)} />
        {topCustomers.length > 0 ? (
          <Text style={{ color: colors.inkMuted, fontSize: 13, marginTop: 6 }}>
            {t("insights.topCustomers")}
          </Text>
        ) : null}
        {topCustomers.map((row) => (
          <InfoRow
            key={row.customerId}
            label={`${row.customerName ?? t("insights.unnamedCustomer")} · ${t("insights.ordersCount", { count: String(row.orderCount) })}`}
            value={money(row.netSalesMinor)}
          />
        ))}
      </DetailCard>

      <DetailCard title={t("insights.website")}>
        <InfoRow label={t("insights.webPlaced")} value={String(data.online.ordersPlaced)} />
        <InfoRow label={t("insights.webToShip")} value={String(data.online.awaitingShipment)} />
        <InfoRow label={t("insights.webShipped")} value={String(data.online.shipped)} />
        <InfoRow label={t("insights.webCollected")} value={String(data.online.cashCollected)} />
        <InfoRow label={t("insights.webCancelled")} value={String(data.online.cancelled)} />
        <InfoRow
          label={t("insights.cashToCollect")}
          value={money(cod?.codAwaitingCollectionMinor ?? 0)}
        />
      </DetailCard>

      <DetailCard title={t("insights.cancelled")}>
        <InfoRow label={t("insights.cancelledOrders")} value={String(cancelledCount)} />
        <InfoRow label={t("insights.cancelledValue")} value={money(cancelledValue)} />
      </DetailCard>

      <DetailCard title={t("insights.stock")}>
        <InfoRow label={t("insights.itemsInStock")} value={String(data.stock.itemsInStock)} />
        <InfoRow
          label={t("insights.runningLow", { count: String(data.stock.lowStockThreshold) })}
          value={String(data.stock.runningLowItems)}
        />
        <InfoRow label={t("insights.outOfStock")} value={String(data.stock.outOfStockItems)} />
        <InfoRow label={t("insights.piecesOnHand")} value={String(data.stock.unitsOnHand)} />
        <InfoRow
          label={t("insights.stockAtPrice")}
          value={money(stockValue?.retailValueMinor ?? 0)}
        />
        <InfoRow label={t("insights.stockAtCost")} value={money(stockValue?.costValueMinor ?? 0)} />
        {stockValue && stockValue.unitsWithoutCost > 0 ? (
          <Body>
            {t("insights.stockMissingCost", { count: String(stockValue.unitsWithoutCost) })}
          </Body>
        ) : null}
      </DetailCard>

      <DetailCard title={t("insights.owed")}>
        <InfoRow
          label={t("insights.customersOwe")}
          value={money(data.balances.customersOweMinor)}
        />
        <InfoRow
          label={t("insights.youOweSuppliers")}
          value={money(data.balances.suppliersOwedMinor)}
        />
        <InfoRow
          label={t("insights.boughtFromSuppliers")}
          value={money(data.balances.supplierPurchasesMinor)}
        />
        <InfoRow
          label={t("insights.paidSuppliers")}
          value={money(data.balances.supplierPaymentsMinor)}
        />
        <InfoRow
          label={t("insights.customerPaidBack")}
          value={money(data.balances.customerPaymentsMinor)}
        />
        {(data.customerPaymentMethods ?? [])
          .filter((row) => row.currency === data.balances.currency)
          .map((row) => (
            <InfoRow
              key={row.method}
              label={`  · ${row.method === "not_recorded" ? t("custBal.notRecorded") : t(`custBal.method.${row.method}`)}`}
              value={money(row.amountMinor)}
            />
          ))}
        <Body>{t("insights.owedHint")}</Body>
      </DetailCard>
    </View>
  );
}
