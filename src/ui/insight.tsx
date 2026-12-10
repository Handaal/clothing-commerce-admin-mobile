import { StyleSheet, Text, View } from "react-native";

import { directionalIcon, useI18n } from "../i18n";
import { GrowBar, useCountUp } from "./animated";
import { FitText } from "./FitText";
import { AppIcon, type AppIconName } from "./Icon";
import { radius, spacing, typography } from "./theme";
import { createThemedStyles } from "./useTheme";
import { webLift } from "./components";
import { PressableScale } from "./PressableScale";

/**
 * Insight primitives: numbers first, words second. A change chip says "better or worse than before"
 * at a glance, a sparkline shows the shape of a period, and a KPI tile pairs one big number with a
 * short label and (optionally) both — so a screen reads like a dashboard instead of a paragraph.
 */

/** Percentage change from `previous` to `current`, or null when there is no meaningful base. */
export function percentChange(current: number, previous: number): number | null {
  if (!Number.isFinite(current) || !Number.isFinite(previous) || previous <= 0) return null;
  return Math.round(((current - previous) / previous) * 100);
}

export function ChangeChip({
  current,
  previous,
  testID,
  invert = false,
}: {
  current: number;
  previous: number;
  testID?: string;
  /** For costs/returns: a rise is bad news, so colours flip. */
  invert?: boolean;
}) {
  const { styles, colors } = useStyles();
  const change = percentChange(current, previous);
  if (change === null) return null;
  const up = change > 0;
  const flat = change === 0;
  const good = flat ? null : up !== invert;
  const color = good === null ? colors.inkMuted : good ? colors.success : colors.danger;
  const background =
    good === null ? colors.surfaceMuted : good ? colors.successSoft : colors.dangerSoft;
  return (
    <View testID={testID} style={[styles.chip, { backgroundColor: background }]}>
      <AppIcon
        name={flat ? "minus" : up ? "arrow-top-right" : "arrow-bottom-right"}
        size={12}
        color={color}
      />
      <Text style={[styles.chipText, { color }]}>{`${Math.abs(change)}%`}</Text>
    </View>
  );
}

/** A tiny bar sparkline. Values below zero render as empty bars. The last bar is highlighted. */
export function Sparkline({
  values,
  height = 28,
  testID,
}: {
  values: readonly number[];
  height?: number;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const peak = Math.max(1, ...values.map((value) => Math.max(0, value)));
  if (values.length === 0) return null;
  return (
    <View
      testID={testID}
      accessible={false}
      importantForAccessibility="no-hide-descendants"
      style={[styles.spark, { height }]}
    >
      {values.map((value, index) => (
        <GrowBar
          key={index}
          axis="height"
          index={index}
          size={Math.max(2, (Math.max(0, value) / peak) * height)}
          style={[
            styles.sparkBar,
            {
              backgroundColor: index === values.length - 1 ? colors.accent : colors.brandSoftStrong,
            },
          ]}
        />
      ))}
    </View>
  );
}

export function KpiTile({
  label,
  value,
  icon,
  tone = "neutral",
  detail,
  trailing,
  onPress,
  testID,
}: {
  label: string;
  value: string;
  icon: AppIconName;
  tone?: "neutral" | "brand" | "warning" | "danger" | "success";
  /** One short line under the label (e.g. "vs yesterday"). */
  detail?: string;
  /** Usually a ChangeChip or Sparkline. */
  trailing?: React.ReactNode;
  onPress?: () => void;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const { isRTL } = useI18n();
  const shownValue = useCountUp(value);
  const ink =
    tone === "warning"
      ? colors.warning
      : tone === "danger"
        ? colors.danger
        : tone === "success"
          ? colors.success
          : colors.brand;
  const tint =
    tone === "warning"
      ? colors.warningSoft
      : tone === "danger"
        ? colors.dangerSoft
        : tone === "success"
          ? colors.successSoft
          : colors.brandSoft;
  const body = (
    <>
      <View style={styles.tileTop}>
        <View style={[styles.tileIcon, { backgroundColor: tint }]}>
          <AppIcon name={icon} size={17} color={ink} />
        </View>
        {trailing ? <View style={styles.tileTrailing}>{trailing}</View> : null}
      </View>
      <FitText
        testID={testID ? `${testID}-value` : undefined}
        accessibilityLabel={value}
        style={styles.tileValue}
      >
        {shownValue}
      </FitText>
      <View style={styles.tileLabelRow}>
        <Text numberOfLines={1} style={styles.tileLabel}>
          {label}
        </Text>
        {onPress ? (
          <AppIcon
            name={directionalIcon("chevron-right", isRTL)}
            size={14}
            color={colors.inkSubtle}
          />
        ) : null}
      </View>
      {detail ? (
        <Text numberOfLines={1} style={styles.tileDetail}>
          {detail}
        </Text>
      ) : null}
    </>
  );
  if (!onPress) {
    return (
      <View testID={testID} style={styles.tile}>
        {body}
      </View>
    );
  }
  return (
    <PressableScale
      testID={testID}
      accessibilityRole="button"
      accessibilityLabel={`${label}: ${value}`}
      onPress={onPress}
      {...webLift}
      style={({ pressed }) => [styles.tile, pressed && styles.pressed]}
    >
      {body}
    </PressableScale>
  );
}

/** Two-column grid of KPI tiles that stays two columns on a 320 px phone. */
export function KpiGrid({ children, testID }: { children: React.ReactNode; testID?: string }) {
  const { styles } = useStyles();
  return (
    <View testID={testID} style={styles.grid}>
      {children}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    chip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 2,
      paddingHorizontal: 6,
      paddingVertical: 2,
      borderRadius: radius.pill,
    },
    chipText: { ...typography.micro, fontWeight: "800" },
    spark: { flexDirection: "row", alignItems: "flex-end", gap: 2 },
    sparkBar: { width: 5, borderRadius: 2 },
    grid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    tile: {
      flexGrow: 1,
      flexBasis: "46%",
      maxWidth: "48.5%",
      minWidth: 136,
      gap: 4,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
    },
    tileTop: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.xs,
      marginBottom: 2,
    },
    tileIcon: {
      width: 32,
      height: 32,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
    },
    tileTrailing: { flexShrink: 1, alignItems: "flex-end" },
    tileValue: { color: colors.ink, ...typography.title, fontWeight: "800" },
    tileLabelRow: { flexDirection: "row", alignItems: "center", gap: 2 },
    tileLabel: {
      flexShrink: 1,
      color: colors.inkMuted,
      ...typography.caption,
      fontWeight: "700",
    },
    tileDetail: { color: colors.inkSubtle, ...typography.micro, fontWeight: "600" },
    pressed: { opacity: 0.85, transform: [{ scale: 0.985 }] },
  });
  return { colors, styles };
});
