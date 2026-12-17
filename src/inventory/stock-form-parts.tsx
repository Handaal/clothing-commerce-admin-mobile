import { useState } from "react";
import { StyleSheet, Text, TextInput, View } from "react-native";

import { useI18n } from "../i18n";
import { AppIcon } from "../ui/Icon";
import { PressableScale } from "../ui/PressableScale";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { addName, cellKey, parseQuantity } from "./colour-size-grid";

// Pieces of the stock forms shared by Receive new stock and a product's "Add colours & sizes".

/**
 * Colours as chips, then a quantity for every colour × size (owner request 2026-12-17: a jacket in three
 * colours is ONE product, one website card). One block per colour; with no colours, one block.
 * Items the product already has show "Added" instead of a quantity.
 */
export function ColourSizeGrid({
  colours,
  onColoursChange,
  lockedColours = [],
  sizes,
  quantities,
  onQuantityChange,
  existingCells,
  disabled = false,
  testID = "grid",
}: {
  colours: readonly string[];
  onColoursChange: (next: string[]) => void;
  lockedColours?: readonly string[];
  sizes: readonly string[];
  quantities: Readonly<Record<string, string>>;
  onQuantityChange: (key: string, value: string) => void;
  existingCells?: ReadonlySet<string>;
  disabled?: boolean;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const { t } = useI18n();
  const [typed, setTyped] = useState("");
  const add = () => {
    if (disabled) return;
    onColoursChange(addName(colours, typed));
    setTyped("");
  };
  const rows: (string | null)[] = colours.length > 0 ? [...colours] : [null];
  const columns: (string | null)[] = sizes.length > 0 ? [...sizes] : [null];
  const total = rows.reduce(
    (sum, colour) =>
      sum +
      columns.reduce((inner, size) => {
        const key = cellKey(colour, size);
        return existingCells?.has(key) ? inner : inner + parseQuantity(quantities[key]);
      }, 0),
    0,
  );
  return (
    <View style={styles.grid} testID={testID}>
      <Text style={styles.sizeGroupTitle}>{t("grid.colours")}</Text>
      <View style={styles.sizeGrid}>
        {colours.map((colour) => {
          const locked = lockedColours.some((c) => c.toLowerCase() === colour.toLowerCase());
          return (
            <View key={colour} style={styles.colourChip}>
              <Text style={styles.colourChipText}>{colour}</Text>
              {locked || disabled ? null : (
                <PressableScale
                  accessibilityRole="button"
                  accessibilityLabel={t("grid.removeColour", { colour })}
                  testID={`${testID}-remove-${colour}`}
                  onPress={() => onColoursChange(colours.filter((c) => c !== colour))}
                  style={({ pressed }) => [styles.colourRemove, pressed && styles.pressed]}
                >
                  <AppIcon name="close" size={14} color={colors.inkMuted} />
                </PressableScale>
              )}
            </View>
          );
        })}
      </View>
      {disabled ? null : (
        <InlineAdd
          value={typed}
          onChange={setTyped}
          onAdd={add}
          placeholder={t("grid.colourPlaceholder")}
          label={t("grid.addColour")}
          testID={`${testID}-colour`}
        />
      )}
      <Text style={styles.hint}>
        {colours.length > 0 ? t("grid.hint") : t("grid.noColoursHint")}
      </Text>
      {rows.map((colour) => (
        <View key={colour ?? "-"} style={styles.block}>
          {colour ? <Text style={styles.blockTitle}>{colour}</Text> : null}
          {columns.map((size) => {
            const key = cellKey(colour, size);
            const label = [colour, size].filter(Boolean).join(" / ") || t("grid.quantity");
            return (
              <View key={key} style={styles.qtyRow}>
                <Text style={styles.qtySize}>{size ?? t("grid.quantity")}</Text>
                {existingCells?.has(key) ? (
                  <Text style={styles.exists}>{t("grid.exists")}</Text>
                ) : (
                  <Stepper
                    value={quantities[key] ?? "0"}
                    onChange={(value) => !disabled && onQuantityChange(key, value)}
                    testID={`${testID}-qty-${colour ?? ""}-${size ?? ""}`}
                    label={t("grid.qtyFor", { item: label })}
                  />
                )}
              </View>
            );
          })}
        </View>
      ))}
      <Text testID={`${testID}-total`} style={styles.total}>
        {t("receive.totalUnits", { count: total })}
      </Text>
    </View>
  );
}

export function SizeGroup({
  title,
  sizes,
  selected,
  onToggle,
}: {
  title: string;
  sizes: string[];
  selected: string[];
  onToggle: (size: string) => void;
}) {
  const { styles } = useStyles();
  return (
    <View style={styles.sizeGroup}>
      <Text style={styles.sizeGroupTitle}>{title}</Text>
      <View style={styles.sizeGrid}>
        {sizes.map((size) => {
          const active = selected.includes(size);
          return (
            <PressableScale
              key={size}
              testID={`receive-size-${size}`}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: active }}
              onPress={() => onToggle(size)}
              style={({ pressed }) => [
                styles.sizeChip,
                active && styles.sizeChipActive,
                pressed && styles.pressed,
              ]}
            >
              <Text style={[styles.sizeChipText, active && styles.sizeChipTextActive]}>{size}</Text>
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

export function Stepper({
  value,
  onChange,
  testID,
  label,
}: {
  value: string;
  onChange: (value: string) => void;
  testID: string;
  label: string;
}) {
  const { styles, colors } = useStyles();
  const n = Number.parseInt(value, 10) || 0;
  return (
    <View style={styles.stepper}>
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="−"
        testID={`${testID}-minus`}
        onPress={() => onChange(String(Math.max(0, n - 1)))}
        style={({ pressed }) => [styles.stepperButton, pressed && styles.pressed]}
      >
        <AppIcon name="minus" size={18} color={colors.brand} />
      </PressableScale>
      <TextInput
        testID={testID}
        accessibilityLabel={label}
        value={value}
        onChangeText={(text) => onChange(text.replace(/[^0-9]/g, ""))}
        keyboardType="number-pad"
        inputMode="numeric"
        style={styles.stepperInput}
      />
      <PressableScale
        accessibilityRole="button"
        accessibilityLabel="+"
        testID={`${testID}-plus`}
        onPress={() => onChange(String(n + 1))}
        style={({ pressed }) => [styles.stepperButton, pressed && styles.pressed]}
      >
        <AppIcon name="plus" size={18} color={colors.brand} />
      </PressableScale>
    </View>
  );
}

export function InlineAdd({
  value,
  onChange,
  onAdd,
  busy,
  placeholder,
  label,
  testID,
}: {
  value: string;
  onChange: (value: string) => void;
  onAdd: () => void;
  busy?: boolean;
  placeholder: string;
  label: string;
  testID: string;
}) {
  const { styles, colors } = useStyles();
  return (
    <View style={styles.inlineAdd}>
      <TextInput
        testID={testID}
        value={value}
        onChangeText={onChange}
        onSubmitEditing={onAdd}
        placeholder={placeholder}
        placeholderTextColor={colors.inkSubtle}
        style={styles.inlineInput}
      />
      <PressableScale
        testID={`${testID}-add`}
        accessibilityRole="button"
        disabled={busy || value.trim() === ""}
        onPress={onAdd}
        style={({ pressed }) => [
          styles.inlineButton,
          (busy || value.trim() === "") && styles.inlineButtonDisabled,
          pressed && styles.pressed,
        ]}
      >
        <AppIcon name="plus" size={16} color={colors.brand} />
        <Text style={styles.inlineButtonText}>{label}</Text>
      </PressableScale>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    grid: { gap: spacing.sm },
    sizeGroup: { gap: spacing.sm },
    sizeGroupTitle: { color: colors.inkMuted, ...typography.label },
    sizeGrid: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    sizeChip: {
      minWidth: 48,
      minHeight: 40,
      alignItems: "center",
      justifyContent: "center",
      paddingHorizontal: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceRaised,
    },
    sizeChipActive: { backgroundColor: colors.brand, borderColor: colors.brand },
    sizeChipText: { color: colors.ink, ...typography.label },
    sizeChipTextActive: { color: colors.onBrand },
    colourChip: {
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      minHeight: 36,
      paddingHorizontal: spacing.md,
      borderRadius: 999,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.brandSoft,
    },
    colourChipText: { color: colors.ink, ...typography.label },
    colourRemove: { padding: 4 },
    hint: { color: colors.inkMuted, fontSize: 13 },
    block: {
      gap: 2,
      padding: spacing.sm,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surfaceRaised,
    },
    blockTitle: { color: colors.ink, ...typography.cardTitle },
    qtyRow: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
      paddingVertical: spacing.xs,
    },
    qtySize: { color: colors.ink, ...typography.cardTitle },
    exists: { color: colors.inkSubtle, ...typography.label },
    stepper: { flexDirection: "row", alignItems: "center", gap: spacing.xs },
    stepperButton: {
      width: 40,
      height: 40,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    stepperInput: {
      width: 56,
      height: 40,
      textAlign: "center",
      borderWidth: 1,
      borderColor: colors.borderStrong,
      borderRadius: radius.md,
      color: colors.ink,
      backgroundColor: colors.surfaceRaised,
      fontSize: 16,
      fontWeight: "700",
    },
    total: { color: colors.inkMuted, ...typography.label },
    inlineAdd: { flexDirection: "row", alignItems: "center", gap: spacing.sm },
    inlineInput: {
      flex: 1,
      minWidth: 0,
      minHeight: 44,
      paddingHorizontal: spacing.md,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      color: colors.ink,
      backgroundColor: colors.surfaceRaised,
      fontSize: 16,
    },
    inlineButton: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: 4,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
      backgroundColor: colors.brandSoft,
    },
    inlineButtonDisabled: { opacity: 0.5 },
    inlineButtonText: { color: colors.brand, ...typography.label },
    pressed: { opacity: 0.8 },
  });
  return { colors, styles };
});
