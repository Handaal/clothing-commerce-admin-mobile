import { useState, type ReactNode } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";

import type { CommerceErrorKind } from "../commerce/errors";
import { t, useI18n, type MessageKey } from "../i18n";
import { errorHeading, isRetryable } from "../products/display";
import {
  Body,
  Divider,
  FieldLabel,
  FilterChips,
  LoadingBlock,
  PageHeader,
  PrimaryButton,
  ScrollScreen,
  Title,
} from "../ui/components";
import { DateRangeField } from "../ui/DatePicker";
import { todayIsoDay } from "../ui/date-picker-model";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import type { AsyncState } from "../ui/useAsync";
import { useRowMotion } from "../ui/animated";
import { customDateRange, validateCustomDateRange } from "./date-range";
import type { DatePreset, ReportDateRange, ReportMeta } from "./model";

const DATE_PRESET_KEYS: { value: DatePreset; labelKey: MessageKey }[] = [
  { value: "today", labelKey: "report.datePreset.today" },
  { value: "7-days", labelKey: "report.datePreset.7days" },
  { value: "30-days", labelKey: "report.datePreset.30days" },
  { value: "custom", labelKey: "report.datePreset.custom" },
];

export function ReportingUnavailable({
  title,
  canRead,
  onBack,
}: {
  title: string;
  canRead: boolean;
  onBack: () => void;
}) {
  const { t } = useI18n();
  return (
    <ScrollScreen>
      <PageHeader eyebrow={t("report.eyebrow")} title={title} onBack={onBack} />
      <Title>{canRead ? t("report.unavailableTitle") : t("report.accessDeniedTitle")}</Title>
      <Body testID={canRead ? "reporting-transport-pending" : "reporting-access-denied"}>
        {canRead ? t("report.unavailableBody") : t("report.accessDeniedBody")}
      </Body>
    </ScrollScreen>
  );
}

export function DateRangeControls({
  value,
  onChange,
}: {
  value: ReportDateRange;
  onChange: (value: ReportDateRange) => void;
}) {
  const { t } = useI18n();
  const [selected, setSelected] = useState<DatePreset>(value.preset);
  const [error, setError] = useState<string | null>(null);
  const [custom, setCustom] = useState({ from: value.from ?? "", to: value.to ?? "" });

  function choose(next: string) {
    const preset = next as DatePreset;
    setSelected(preset);
    setError(null);
    if (preset !== "custom") onChange({ preset });
  }

  function applyCustom(range: { from: string; to: string }) {
    setCustom(range);
    const validation = validateCustomDateRange(range.from, range.to);
    setError(validation);
    const next = customDateRange(range.from, range.to);
    if (next) onChange(next);
  }

  return (
    <View style={{ gap: 10 }}>
      {/* A date range is a filter: one tap on a chip, not a radio list or a picker sheet. */}
      <View style={{ gap: 6 }}>
        <FieldLabel label={t("report.dateRange")} />
        <FilterChips<string>
          options={DATE_PRESET_KEYS.map((p) => ({ value: p.value, label: t(p.labelKey) }))}
          selected={selected}
          onSelect={choose}
          testIDPrefix="report-date-preset"
        />
      </View>
      {selected === "custom" ? (
        <DateRangeField
          label={t("report.customPeriod")}
          from={custom.from}
          to={custom.to}
          onChange={applyCustom}
          // Reports cover what already happened, so the calendar stops at today.
          max={todayIsoDay()}
          // Choosing "Custom" goes straight to the calendar the first time.
          initiallyOpen={!custom.from}
          error={error}
          testID="report-date-range"
        />
      ) : null}
    </View>
  );
}

export function CurrencySelector({
  currencies,
  selected,
  onChange,
}: {
  currencies: string[];
  selected?: string;
  onChange: (currency: string | undefined) => void;
}) {
  const { t } = useI18n();
  const unique = [...new Set(currencies)];
  if (unique.length <= 1) return null;
  // One row of chips instead of a stack of radio rows: the choice stays visible but takes one line.
  return (
    <FilterChips
      options={[
        { value: "__all", label: t("report.allCurrencies") },
        ...unique.map((currency) => ({ value: currency, label: currency })),
      ]}
      selected={selected ?? "__all"}
      onSelect={(value) => onChange(value === "__all" ? undefined : value)}
      testIDPrefix="report-currency"
    />
  );
}

/** The period the figures cover, as plain dates in the business's own timezone ("1 Nov – 30 Nov 2026"). */
export function ReportMetaBlock({ meta }: { meta: ReportMeta }) {
  const { t, locale } = useI18n();
  return (
    <View testID="report-meta">
      <Body testID="report-period">
        {t("report.showing", { period: formatReportPeriod(meta, locale) })}
      </Body>
    </View>
  );
}

export function formatReportPeriod(meta: ReportMeta, locale: string): string {
  const from = new Date(meta.fromInclusive);
  // The end is exclusive (midnight after the last day), so step back a moment to name the last day.
  const to = new Date(new Date(meta.toExclusive).getTime() - 1);
  if (Number.isNaN(from.getTime()) || Number.isNaN(to.getTime())) return "";
  const tag = locale === "ar" ? "ar-EG-u-nu-latn" : "en-GB";
  const format = (date: Date) => {
    try {
      return new Intl.DateTimeFormat(tag, { dateStyle: "medium", timeZone: meta.timezone }).format(
        date,
      );
    } catch {
      return new Intl.DateTimeFormat(tag, { dateStyle: "medium" }).format(date);
    }
  };
  const first = format(from);
  const last = format(to);
  return first === last ? first : `${first} – ${last}`;
}

export function ReportAsyncState<T>({
  state,
  reload,
  isEmpty,
  emptyMessage,
  children,
}: {
  state: AsyncState<T>;
  reload: () => void;
  isEmpty: (data: T) => boolean;
  emptyMessage: string;
  children: (data: T) => ReactNode;
}) {
  const { t } = useI18n();
  if (state.status === "loading")
    return <LoadingBlock variant="metrics" label={t("report.loading")} />;
  if (state.status === "error") {
    return (
      <View testID="report-error" style={{ gap: 10 }}>
        <Title>{errorHeading(state.error.kind)}</Title>
        <Body>{reportErrorMessage(state.error.kind)}</Body>
        {isRetryable(state.error.kind) ? (
          <PrimaryButton label={t("common.tryAgain")} onPress={reload} />
        ) : null}
      </View>
    );
  }
  if (isEmpty(state.data)) {
    return (
      <View style={{ gap: 10 }}>
        <Body testID="report-empty">{emptyMessage}</Body>
        <PrimaryButton label={t("report.refresh")} onPress={reload} />
      </View>
    );
  }
  return (
    <View style={{ gap: 14 }}>
      {children(state.data)}
      <Divider />
      <PrimaryButton label={t("report.refresh")} onPress={reload} />
    </View>
  );
}

function reportErrorMessage(kind: CommerceErrorKind): string {
  switch (kind) {
    case "auth":
      return t("report.errAuth");
    case "forbidden":
      return t("report.errForbidden");
    case "network":
      return t("report.errNetwork");
    case "validation":
      return t("report.errValidation");
    case "contract":
    case "server":
    case "unknown":
    case "not-found":
    default:
      return t("report.errDefault");
  }
}

export function ReportPageFrame({
  title,
  children,
  onBack,
}: {
  title: string;
  children: ReactNode;
  onBack: () => void;
}) {
  const { t } = useI18n();
  return (
    <ScrollScreen>
      <PageHeader eyebrow={t("report.eyebrow")} title={title} onBack={onBack} />
      {children}
    </ScrollScreen>
  );
}

export function PaginationControls({
  canPrevious,
  canNext,
  onPrevious,
  onNext,
}: {
  canPrevious: boolean;
  canNext: boolean;
  onPrevious: () => void;
  onNext: () => void;
}) {
  const { t } = useI18n();
  return (
    <View testID="report-pagination" style={{ gap: 8 }}>
      <PrimaryButton
        label={t("report.previousPage")}
        disabled={!canPrevious}
        onPress={onPrevious}
      />
      <PrimaryButton label={t("report.nextPage")} disabled={!canNext} onPress={onNext} />
    </View>
  );
}

/**
 * One compact report line: the name, a single line of supporting facts, and the number that matters
 * on the right (with a small caption under it). Replaces stacks of label/value rows so a long report
 * scans like a list, not a document.
 */
export function ReportRow({
  title,
  meta,
  value,
  caption,
  eyebrow,
  tone = "neutral",
  testID,
}: {
  title: string;
  meta?: readonly (string | null | undefined | false)[];
  value?: string;
  caption?: string;
  eyebrow?: string;
  tone?: "neutral" | "positive" | "negative" | "muted";
  testID?: string;
}) {
  const { styles, colors } = useReportRowStyles();
  const motion = useRowMotion();
  const facts = (meta ?? []).filter(Boolean).join(" · ");
  const valueColor =
    tone === "positive"
      ? colors.success
      : tone === "negative"
        ? colors.danger
        : tone === "muted"
          ? colors.inkSubtle
          : colors.ink;
  return (
    <Animated.View testID={testID} {...motion} style={styles.row}>
      <View style={styles.copy}>
        {eyebrow ? (
          <Text numberOfLines={1} style={styles.eyebrow}>
            {eyebrow}
          </Text>
        ) : null}
        <Text numberOfLines={2} style={styles.title}>
          {title}
        </Text>
        {facts ? (
          <Text numberOfLines={2} style={styles.meta}>
            {facts}
          </Text>
        ) : null}
      </View>
      {value || caption ? (
        <View style={styles.trailing}>
          {value ? (
            <Text numberOfLines={1} style={[styles.value, { color: valueColor }]}>
              {value}
            </Text>
          ) : null}
          {caption ? (
            <Text numberOfLines={1} style={styles.caption}>
              {caption}
            </Text>
          ) : null}
        </View>
      ) : null}
    </Animated.View>
  );
}

const useReportRowStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    row: {
      minHeight: 56,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceRaised,
    },
    copy: { flex: 1, minWidth: 0, gap: 2 },
    eyebrow: { color: colors.accent, ...typography.micro, fontWeight: "800" },
    title: { color: colors.ink, ...typography.bodySmall, fontWeight: "700" },
    meta: { color: colors.inkSubtle, ...typography.caption },
    trailing: { flexShrink: 0, maxWidth: "45%", alignItems: "flex-end", gap: 2 },
    value: { ...typography.bodySmall, fontWeight: "800" },
    caption: { color: colors.inkSubtle, ...typography.micro, fontWeight: "600" },
  });
  return { colors, styles };
});
