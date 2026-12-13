import type { DailySalesDay, DailySalesReportResponse } from "@shifted/clothing-commerce-sdk";
import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";

import { useI18n } from "../i18n";
import { formatDate } from "../i18n/format-date";
import { formatMoneyMinor } from "../products/display";
import { Body, Divider, Eyebrow, InfoRow, Surface } from "../ui/components";
import { ColumnChart } from "../ui/charts";
import { KpiGrid, KpiTile } from "../ui/insight";
import { useAsync } from "../ui/useAsync";
import type { ReportingAdapter } from "./adapter";
import type { ReportDateRange } from "./model";
import {
  DateRangeControls,
  ReportAsyncState,
  ReportPageFrame,
  ReportingUnavailable,
  ReportRow,
} from "./ReportingCommon";
import { PressableScale } from "../ui/PressableScale";

// Sales per day (SDK 0.59): every day of the period, how many pieces were sold, what came in, and the
// context behind each day. Tap a day for its best sellers, payment mix, hours and returns.

interface Props {
  adapter: ReportingAdapter | null;
  canRead: boolean;
  onBack: () => void;
}

export function DailySalesReportScreen(props: Props) {
  const { t } = useI18n();
  if (!props.canRead || !props.adapter) {
    return (
      <ReportingUnavailable
        title={t("daily.title")}
        canRead={props.canRead}
        onBack={props.onBack}
      />
    );
  }
  return <DailyContent adapter={props.adapter} onBack={props.onBack} />;
}

function DailyContent({ adapter, onBack }: { adapter: ReportingAdapter; onBack: () => void }) {
  const { t } = useI18n();
  // A week by default: one day alone is not much of a "per day" view.
  const [range, setRange] = useState<ReportDateRange>({ preset: "7-days" });
  const load = useCallback(() => adapter.getDailySales({ range }), [adapter, range]);
  const { state, reload } = useAsync(load, { live: true });
  return (
    <ReportPageFrame title={t("daily.title")} onBack={onBack}>
      <Body>{t("daily.hint")}</Body>
      <DateRangeControls value={range} onChange={setRange} />
      <Divider />
      <ReportAsyncState
        state={state}
        reload={reload}
        isEmpty={(data) => data.days.length === 0}
        emptyMessage={t("daily.empty")}
      >
        {(data) => <DailyData data={data} />}
      </ReportAsyncState>
    </ReportPageFrame>
  );
}

function hourRange(hour: number | null): string {
  if (hour === null) return "—";
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(hour)}:00–${pad((hour + 1) % 24)}:00`;
}

export function DailyData({ data }: { data: DailySalesReportResponse }) {
  const { t } = useI18n();
  const currency =
    data.days.find((day) => day.orderCount > 0)?.currency ?? data.days[0]?.currency ?? "EGP";
  const days = useMemo(
    () =>
      data.days
        .filter((day) => day.currency === currency)
        .slice()
        .reverse(),
    [data, currency],
  );
  const money = (minor: number) => formatMoneyMinor(minor, currency);
  const [open, setOpen] = useState<string | null>(null);
  const totals = useMemo(() => {
    const selling = days.filter((day) => day.orderCount > 0);
    const sum = (pick: (day: DailySalesDay) => number) => days.reduce((s, d) => s + pick(d), 0);
    const best = selling.reduce<DailySalesDay | null>(
      (top, day) => (!top || day.netSalesMinor > top.netSalesMinor ? day : top),
      null,
    );
    return {
      net: sum((d) => d.netSalesMinor - d.refundsMinor),
      units: sum((d) => d.unitsSold),
      orders: sum((d) => d.orderCount),
      sellingDays: selling.length,
      best,
    };
  }, [days]);

  return (
    <View style={{ gap: 12 }}>
      <Eyebrow>{t("daily.periodTotals")}</Eyebrow>
      <KpiGrid>
        <KpiTile
          icon="cash-register"
          label={t("daily.netSales")}
          value={money(totals.net)}
          detail={t("daily.ordersPieces", { orders: totals.orders, pieces: totals.units })}
        />
        <KpiTile
          icon="calendar-check-outline"
          label={t("daily.sellingDays")}
          value={`${totals.sellingDays} / ${days.length}`}
          detail={t("daily.avgShort", {
            amount: money(totals.sellingDays ? Math.round(totals.net / totals.sellingDays) : 0),
          })}
        />
      </KpiGrid>
      {totals.best ? (
        <ReportRow
          eyebrow={t("daily.bestDay")}
          title={formatDate(totals.best.date)}
          value={money(totals.best.netSalesMinor)}
          tone="positive"
        />
      ) : null}
      {days.length > 1 ? (
        <ColumnChart
          points={[...days].reverse().map((day) => ({
            key: day.date,
            label: formatDate(day.date),
            value: day.netSalesMinor,
          }))}
          formatValue={money}
          summary={days
            .map((day) => `${formatDate(day.date)}: ${money(day.netSalesMinor)}`)
            .join(", ")}
        />
      ) : null}
      {days.map((day) => {
        const expanded = open === day.date;
        return (
          <PressableScale
            scaleTo={0.985}
            key={day.date}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            testID={`daily-day-${day.date}`}
            onPress={() => setOpen(expanded ? null : day.date)}
          >
            <View style={{ gap: 6 }}>
              <ReportRow
                title={formatDate(day.date)}
                meta={
                  day.orderCount === 0
                    ? [t("daily.noSales")]
                    : [
                        t("daily.ordersSplit", {
                          orders: day.orderCount,
                          pos: day.posOrderCount,
                          online: day.onlineOrderCount,
                        }),
                        day.topItems[0]
                          ? `${day.topItems[0].productName} × ${day.topItems[0].unitsSold}`
                          : null,
                      ]
                }
                value={
                  day.orderCount === 0 ? undefined : money(day.netSalesMinor - day.refundsMinor)
                }
                caption={
                  day.orderCount === 0 ? undefined : t("daily.piecesN", { count: day.unitsSold })
                }
                tone={day.orderCount === 0 ? "muted" : "neutral"}
              />
              {expanded && day.orderCount > 0 ? (
                <Surface style={{ gap: 2 }}>
                  <InfoRow label={t("daily.gross")} value={money(day.grossSalesMinor)} />
                  <InfoRow label={t("daily.discounts")} value={money(day.discountsMinor)} />
                  <InfoRow label={t("daily.averageOrder")} value={money(day.averageOrderMinor)} />
                  <InfoRow
                    label={t("daily.estimatedProfit")}
                    value={money(day.estimatedGrossProfitMinor)}
                  />
                  <InfoRow
                    label={t("daily.hours")}
                    value={`${day.firstSaleAt ?? "—"} – ${day.lastSaleAt ?? "—"}`}
                  />
                  <InfoRow label={t("daily.busiest")} value={hourRange(day.peakHour)} />
                  <InfoRow label={t("daily.customers")} value={String(day.customerCount)} />
                  {day.returnCount > 0 ? (
                    <InfoRow
                      label={t("daily.returns")}
                      value={t("daily.returnsValue", {
                        units: day.returnedUnits,
                        amount: money(day.refundsMinor),
                      })}
                    />
                  ) : null}
                  {day.paymentMethods.map((method) => (
                    <InfoRow
                      key={method.method}
                      label={t("daily.paidBy", { method: method.method.replace(/_/g, " ") })}
                      value={money(method.amountMinor)}
                    />
                  ))}
                  {day.topItems.length > 0 ? <Eyebrow>{t("daily.topItems")}</Eyebrow> : null}
                  {day.topItems.map((item) => (
                    <InfoRow
                      key={item.productId}
                      label={item.productName}
                      value={`${item.unitsSold} · ${money(item.netSalesMinor)}`}
                    />
                  ))}
                </Surface>
              ) : null}
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}
