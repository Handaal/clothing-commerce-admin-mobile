import { StyleSheet, Text, View } from "react-native";

import { GrowBar } from "./animated";
import { radius, spacing, typography } from "./theme";
import { createThemedStyles } from "./useTheme";

/**
 * Dependency-free charts built from plain views, so they render identically on phones and the web
 * build, mirror correctly in Arabic, and never need a canvas. Numbers stay readable as text too
 * (each chart carries an accessibility summary), so a chart is never the only place a value lives.
 */

export interface ColumnPoint {
  key: string;
  label: string;
  value: number;
}

/** Vertical columns for a time series. The best column is highlighted; first/last labels anchor it. */
export function ColumnChart({
  points,
  height = 120,
  formatValue,
  summary,
  testID,
}: {
  points: readonly ColumnPoint[];
  height?: number;
  formatValue: (value: number) => string;
  /** Read by screen readers in place of the bars. */
  summary: string;
  testID?: string;
}) {
  const { styles } = useStyles();
  if (points.length === 0) return null;
  const peak = Math.max(1, ...points.map((point) => Math.max(0, point.value)));
  const best = points.reduce((top, point) => (point.value > top.value ? point : top), points[0]!);
  const first = points[0]!;
  const last = points[points.length - 1]!;
  return (
    <View testID={testID} accessible accessibilityLabel={summary} style={styles.columnCard}>
      <View style={styles.columnHeader}>
        <Text numberOfLines={1} style={styles.peakLabel}>
          {formatValue(best.value)}
        </Text>
        <Text numberOfLines={1} style={styles.peakCaption}>
          {best.label}
        </Text>
      </View>
      <View style={[styles.columns, { height }]}>
        {points.map((point, index) => (
          <View key={point.key} style={styles.columnSlot}>
            <GrowBar
              axis="height"
              index={index}
              size={Math.max(3, (Math.max(0, point.value) / peak) * height)}
              style={[styles.column, point === best && styles.columnBest]}
            />
          </View>
        ))}
      </View>
      <View style={styles.axis}>
        <Text numberOfLines={1} style={styles.axisLabel}>
          {first.label}
        </Text>
        {points.length > 1 ? (
          <Text numberOfLines={1} style={styles.axisLabel}>
            {last.label}
          </Text>
        ) : null}
      </View>
    </View>
  );
}

export interface ShareRow {
  key: string;
  label: string;
  value: number;
  /** Shown after the value, e.g. "12 orders". */
  detail?: string;
}

/** Ranked horizontal bars: who/what contributed how much. One compact line per row. */
export function ShareBars({
  rows,
  formatValue,
  testID,
  limit,
}: {
  rows: readonly ShareRow[];
  formatValue: (value: number) => string;
  testID?: string;
  limit?: number;
}) {
  const { styles } = useStyles();
  const sorted = [...rows].sort((left, right) => right.value - left.value);
  const visible = limit ? sorted.slice(0, limit) : sorted;
  const peak = Math.max(1, ...visible.map((row) => Math.max(0, row.value)));
  const total = sorted.reduce((sum, row) => sum + Math.max(0, row.value), 0);
  return (
    <View testID={testID} style={styles.shareList}>
      {visible.map((row, index) => {
        const share = total > 0 ? Math.round((Math.max(0, row.value) / total) * 100) : 0;
        return (
          <View
            key={row.key}
            style={styles.shareRow}
            accessible
            accessibilityLabel={`${row.label}: ${formatValue(row.value)}${row.detail ? `, ${row.detail}` : ""}`}
          >
            <View style={styles.shareTop}>
              <Text numberOfLines={1} style={styles.shareLabel}>
                {row.label}
              </Text>
              <Text numberOfLines={1} style={styles.shareValue}>
                {formatValue(row.value)}
              </Text>
            </View>
            <View style={styles.shareTrack}>
              <GrowBar
                axis="width"
                index={index}
                size={(Math.max(0, row.value) / peak) * 100}
                style={styles.shareFill}
              />
            </View>
            <Text numberOfLines={1} style={styles.shareDetail}>
              {[`${share}%`, row.detail].filter(Boolean).join(" · ")}
            </Text>
          </View>
        );
      })}
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    columnCard: {
      gap: spacing.sm,
      padding: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surfaceRaised,
    },
    columnHeader: { flexDirection: "row", alignItems: "baseline", gap: spacing.sm },
    peakLabel: { flexShrink: 1, color: colors.ink, ...typography.cardTitle, fontWeight: "800" },
    peakCaption: { flexShrink: 1, color: colors.accent, ...typography.caption, fontWeight: "700" },
    columns: { flexDirection: "row", alignItems: "flex-end", gap: 3 },
    columnSlot: { flex: 1, minWidth: 0, alignItems: "stretch", justifyContent: "flex-end" },
    column: { borderRadius: 3, backgroundColor: colors.brandSoftStrong },
    columnBest: { backgroundColor: colors.accent },
    axis: { flexDirection: "row", justifyContent: "space-between", gap: spacing.sm },
    axisLabel: { flexShrink: 1, color: colors.inkSubtle, ...typography.micro, fontWeight: "700" },
    shareList: { gap: spacing.md },
    shareRow: { gap: 4 },
    shareTop: {
      flexDirection: "row",
      alignItems: "baseline",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    shareLabel: {
      flex: 1,
      minWidth: 0,
      color: colors.ink,
      ...typography.bodySmall,
      fontWeight: "700",
    },
    shareValue: { color: colors.ink, ...typography.bodySmall, fontWeight: "800" },
    shareTrack: {
      height: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceMuted,
      overflow: "hidden",
    },
    shareFill: { height: 6, borderRadius: radius.pill, backgroundColor: colors.brand },
    shareDetail: { color: colors.inkSubtle, ...typography.micro, fontWeight: "600" },
  });
  return { colors, styles };
});
