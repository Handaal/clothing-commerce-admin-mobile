import type { CashShift, CashShiftReportResponse } from "@shifted/clothing-commerce-sdk";
import { useCallback, useMemo, useState } from "react";
import { View } from "react-native";

import { useI18n } from "../i18n";
import { formatDateTime } from "../i18n/format-date";
import { formatMoneyMinor } from "../products/display";
import { Body, Divider, InfoRow, Surface } from "../ui/components";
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

// Cash drawer by shift (SDK 0.69): for every till shift started in the period, the cash counted at the
// start and the end, what should have been in the drawer, and the difference, flagged over / short.
// The tills count; the owner reads it here. Tap a shift for the breakdown.

interface Props {
  adapter: ReportingAdapter | null;
  canRead: boolean;
  onBack: () => void;
}

export function CashDrawerReportScreen(props: Props) {
  const { t } = useI18n();
  if (!props.canRead || !props.adapter) {
    return (
      <ReportingUnavailable
        title={t("drawer.title")}
        canRead={props.canRead}
        onBack={props.onBack}
      />
    );
  }
  return <DrawerContent adapter={props.adapter} onBack={props.onBack} />;
}

function DrawerContent({ adapter, onBack }: { adapter: ReportingAdapter; onBack: () => void }) {
  const { t } = useI18n();
  const [range, setRange] = useState<ReportDateRange>({ preset: "7-days" });
  const load = useCallback(() => adapter.getCashShifts({ range }), [adapter, range]);
  const { state, reload } = useAsync(load, { live: true });
  return (
    <ReportPageFrame title={t("drawer.title")} onBack={onBack}>
      <Body>{t("drawer.hint")}</Body>
      <DateRangeControls value={range} onChange={setRange} />
      <Divider />
      <ReportAsyncState
        state={state}
        reload={reload}
        isEmpty={(data) => data.shifts.length === 0}
        emptyMessage={t("drawer.empty")}
      >
        {(data) => <CashDrawerData data={data} />}
      </ReportAsyncState>
    </ReportPageFrame>
  );
}

type Tone = "neutral" | "positive" | "negative" | "muted";

export function CashDrawerData({ data }: { data: CashShiftReportResponse }) {
  const { t } = useI18n();
  const currency = data.shifts[0]?.currency ?? "EGP";
  const shifts = useMemo(
    () => data.shifts.filter((shift) => shift.currency === currency),
    [data, currency],
  );
  const money = (minor: number) => formatMoneyMinor(minor, currency);
  const [open, setOpen] = useState<string | null>(null);
  const totals = useMemo(() => {
    const counted = shifts.filter((shift) => shift.differenceMinor !== null);
    return {
      counted: counted.length,
      mismatched: counted.filter((s) => s.differenceMinor !== 0).length,
      short: counted.reduce((sum, s) => sum + Math.max(0, -(s.differenceMinor ?? 0)), 0),
      over: counted.reduce((sum, s) => sum + Math.max(0, s.differenceMinor ?? 0), 0),
      open: shifts.filter((s) => s.status === "open").length,
      uncounted: shifts.filter((s) => s.status !== "open" && s.differenceMinor === null).length,
    };
  }, [shifts]);

  const status = (shift: CashShift): { text: string; tone: Tone } => {
    if (shift.status === "open")
      return shift.overdue
        ? { text: t("drawer.dayOver"), tone: "negative" }
        : { text: t("drawer.stillOpen"), tone: "muted" };
    const diff = shift.differenceMinor;
    if (diff === null) return { text: t("drawer.notCounted"), tone: "muted" };
    if (diff === 0) return { text: t("drawer.balanced"), tone: "positive" };
    if (diff > 0) return { text: t("drawer.over", { amount: money(diff) }), tone: "negative" };
    return { text: t("drawer.short", { amount: money(-diff) }), tone: "negative" };
  };

  return (
    <View style={{ gap: 12 }}>
      <KpiGrid>
        <KpiTile
          icon="cash-register"
          label={t("drawer.shifts")}
          value={String(shifts.length)}
          detail={t("drawer.openUncounted", { open: totals.open, uncounted: totals.uncounted })}
        />
        <KpiTile
          icon="alert-circle-outline"
          label={t("drawer.mismatched")}
          value={String(totals.mismatched)}
          detail={t("drawer.mismatchedOf", { count: totals.counted })}
        />
        <KpiTile icon="arrow-down" label={t("drawer.totalShort")} value={money(totals.short)} />
        <KpiTile icon="arrow-up" label={t("drawer.totalOver")} value={money(totals.over)} />
      </KpiGrid>
      {shifts.map((shift) => {
        const expanded = open === shift.id;
        const label = status(shift);
        return (
          <PressableScale
            scaleTo={0.985}
            key={shift.id}
            accessibilityRole="button"
            accessibilityState={{ expanded }}
            testID={`drawer-shift-${shift.id}`}
            onPress={() => setOpen(expanded ? null : shift.id)}
          >
            <View style={{ gap: 6 }}>
              <ReportRow
                eyebrow={`${shift.shiftNumber ? `#${shift.shiftNumber} · ` : ""}${shift.registerName} · ${shift.branchName}`}
                title={shift.cashierName ?? shift.openedByName ?? "—"}
                meta={[
                  formatDateTime(shift.openedAt),
                  shift.countedCashMinor === null
                    ? null
                    : `${t("drawer.counted")} ${money(shift.countedCashMinor)}`,
                ]}
                value={label.text}
                caption={`${t("drawer.expected")} ${money(shift.expectedCashMinor)}`}
                tone={label.tone}
              />
              {expanded ? (
                <Surface style={{ gap: 2 }}>
                  <Body>
                    {t("drawer.startedBy", {
                      time: formatDateTime(shift.openedAt),
                      name: shift.openedByName ?? "—",
                    })}
                  </Body>
                  {shift.closedAt ? (
                    <Body>
                      {t("drawer.endedBy", {
                        time: formatDateTime(shift.closedAt),
                        name: shift.closedByName ?? "—",
                      })}
                    </Body>
                  ) : null}
                  <InfoRow label={t("drawer.opening")} value={money(shift.openingCashMinor)} />
                  <InfoRow
                    label={t("drawer.cashSales", { count: shift.cashSaleCount })}
                    value={`+ ${money(shift.cashSalesMinor)}`}
                  />
                  {shift.cashCustomerPaymentsMinor ? (
                    <InfoRow
                      label={t("drawer.cashPayments")}
                      value={`+ ${money(shift.cashCustomerPaymentsMinor)}`}
                    />
                  ) : null}
                  {shift.cashRefundsMinor ? (
                    <InfoRow
                      label={t("drawer.cashRefunds")}
                      value={`− ${money(shift.cashRefundsMinor)}`}
                    />
                  ) : null}
                  {shift.cashInMinor ? (
                    <InfoRow label={t("drawer.cashIn")} value={`+ ${money(shift.cashInMinor)}`} />
                  ) : null}
                  {shift.cashOutMinor ? (
                    <InfoRow label={t("drawer.cashOut")} value={`− ${money(shift.cashOutMinor)}`} />
                  ) : null}
                  <InfoRow label={t("drawer.expected")} value={money(shift.expectedCashMinor)} />
                  <InfoRow
                    label={t("drawer.counted")}
                    value={shift.countedCashMinor === null ? "—" : money(shift.countedCashMinor)}
                  />
                  {shift.closingNote ? (
                    <Body>{t("drawer.note", { note: shift.closingNote })}</Body>
                  ) : null}
                  {shift.movements.map((move) => (
                    <Body key={move.id}>
                      {t(move.kind === "in" ? "drawer.moveIn" : "drawer.moveOut", {
                        amount: money(move.amountMinor),
                        reason: move.reason,
                        time: formatDateTime(move.occurredAt),
                      })}
                    </Body>
                  ))}
                  {shift.summary ? (
                    <>
                      <InfoRow
                        label={t("drawer.allSales", { count: shift.summary.saleCount })}
                        value={money(shift.summary.salesTotalMinor)}
                      />
                      {shift.summary.salesByMethod.map((row) => (
                        <InfoRow
                          key={row.method}
                          label={`· ${["cash", "card", "instapay", "wallet"].includes(row.method) ? t(`insights.method.${row.method}` as never) : row.method}`}
                          value={money(row.amountMinor)}
                        />
                      ))}
                      {shift.summary.refundsTotalMinor ? (
                        <InfoRow
                          label={t("drawer.allReturns", { count: shift.summary.returnCount })}
                          value={`− ${money(shift.summary.refundsTotalMinor)}`}
                        />
                      ) : null}
                      <InfoRow
                        label={t("drawer.netSales")}
                        value={money(shift.summary.netSalesMinor)}
                      />
                      <InfoRow
                        label={t("drawer.itemsSold")}
                        value={String(shift.summary.itemsSold)}
                      />
                      {shift.summary.discountsMinor ? (
                        <InfoRow
                          label={t("drawer.discounts")}
                          value={money(shift.summary.discountsMinor)}
                        />
                      ) : null}
                    </>
                  ) : null}
                </Surface>
              ) : null}
            </View>
          </PressableScale>
        );
      })}
    </View>
  );
}
