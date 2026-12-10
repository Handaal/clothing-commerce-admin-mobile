import { useState } from "react";
import { Modal, Pressable, StyleSheet, Text } from "react-native";

import { directionalIcon, useI18n } from "../i18n";
import { ConfirmDialog } from "./components";
import { haptic } from "./haptics";
import { AppIcon, type AppIconName } from "./Icon";
import { radius, shadows, spacing, typography } from "./theme";
import { createThemedStyles } from "./useTheme";

export interface RowMenuItem {
  /** Stable key within the menu. */
  key: string;
  label: string;
  icon?: AppIconName;
  onPress: () => void;
  /** Shown in the danger colour (delete, remove, deactivate). */
  danger?: boolean;
  disabled?: boolean;
  testID?: string;
  /** Asks first in the themed confirmation dialog; the action runs only on confirm. */
  confirm?: { title: string; message: string; confirmLabel: string };
}

/**
 * An item's actions behind one pencil button: tapping it opens a bottom sheet listing every action,
 * instead of a run of buttons side by side. Hidden actions are left out of `items` by the caller
 * (falsy entries are skipped); with nothing to show, the button is not rendered.
 */
export function RowMenu({
  items,
  title,
  disabled = false,
  testID,
}: {
  items: readonly (RowMenuItem | null | false | undefined)[];
  /** Optional heading in the sheet, e.g. the item's name. */
  title?: string;
  disabled?: boolean;
  testID?: string;
}) {
  const styles = useStyles();
  const { t, dir, isRTL } = useI18n();
  const [open, setOpen] = useState(false);
  const [confirming, setConfirming] = useState<RowMenuItem | null>(null);
  const shown = items.filter((item): item is RowMenuItem => Boolean(item));
  if (shown.length === 0) return null;
  const label = t("common.actions");

  function pick(item: RowMenuItem) {
    setOpen(false);
    if (item.confirm) {
      setConfirming(item);
      return;
    }
    haptic("light");
    item.onPress();
  }

  return (
    <>
      <Pressable
        testID={testID}
        accessibilityRole="button"
        accessibilityLabel={label}
        accessibilityState={{ disabled, expanded: open }}
        disabled={disabled}
        hitSlop={6}
        onPress={() => setOpen(true)}
        style={({ pressed }) => [
          styles.trigger,
          disabled && styles.disabled,
          pressed && styles.pressed,
        ]}
      >
        <AppIcon name="pencil-outline" size={18} color={styles.brand.color} />
      </Pressable>

      <Modal visible={open} transparent animationType="fade" onRequestClose={() => setOpen(false)}>
        <Pressable
          style={styles.overlay}
          accessibilityLabel={t("common.cancel")}
          onPress={() => setOpen(false)}
        >
          {/* Inner press is swallowed so tapping the sheet never dismisses it. */}
          <Pressable
            testID={testID ? `${testID}-sheet` : undefined}
            accessibilityRole="menu"
            style={[styles.sheet, { direction: dir }]}
            onPress={() => {}}
          >
            {title ? (
              <Text
                style={[styles.title, { textAlign: isRTL ? "right" : "left" }]}
                numberOfLines={2}
              >
                {title}
              </Text>
            ) : null}
            {shown.map((item) => {
              const tint = item.danger ? styles.danger.color : styles.ink.color;
              return (
                <Pressable
                  key={item.key}
                  testID={item.testID}
                  accessibilityRole="menuitem"
                  accessibilityState={{ disabled: Boolean(item.disabled) }}
                  disabled={item.disabled}
                  onPress={() => pick(item)}
                  style={({ pressed }) => [
                    styles.item,
                    item.disabled && styles.disabled,
                    pressed && styles.itemPressed,
                  ]}
                >
                  {item.icon ? (
                    <AppIcon name={directionalIcon(item.icon, isRTL)} size={20} color={tint} />
                  ) : null}
                  <Text
                    style={[
                      styles.itemLabel,
                      { color: tint, writingDirection: isRTL ? "rtl" : "ltr" },
                    ]}
                  >
                    {item.label}
                  </Text>
                </Pressable>
              );
            })}
            <Pressable
              testID={testID ? `${testID}-cancel` : undefined}
              accessibilityRole="button"
              onPress={() => setOpen(false)}
              style={({ pressed }) => [styles.cancel, pressed && styles.itemPressed]}
            >
              <Text style={styles.cancelLabel}>{t("common.cancel")}</Text>
            </Pressable>
          </Pressable>
        </Pressable>
      </Modal>

      {confirming?.confirm ? (
        <ConfirmDialog
          visible
          title={confirming.confirm.title}
          message={confirming.confirm.message}
          confirmLabel={confirming.confirm.confirmLabel}
          icon={confirming.icon ?? "alert-outline"}
          testID={confirming.testID ? `${confirming.testID}-dialog` : undefined}
          onCancel={() => setConfirming(null)}
          onConfirm={() => {
            const item = confirming;
            setConfirming(null);
            item.onPress();
          }}
        />
      ) : null}
    </>
  );
}

const useStyles = createThemedStyles((colors) =>
  StyleSheet.create({
    brand: { color: colors.brand },
    ink: { color: colors.ink },
    danger: { color: colors.danger },
    trigger: {
      width: 38,
      height: 38,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.sm,
      borderWidth: 1,
      borderColor: colors.border,
      backgroundColor: colors.surfaceRaised,
    },
    disabled: { opacity: 0.45 },
    pressed: { opacity: 0.7 },
    overlay: {
      flex: 1,
      justifyContent: "flex-end",
      alignItems: "center",
      padding: spacing.md,
      backgroundColor: "rgba(33, 28, 24, 0.45)",
    },
    sheet: {
      width: "100%",
      maxWidth: 480,
      gap: spacing.xs,
      padding: spacing.md,
      borderRadius: radius.xl,
      backgroundColor: colors.surfaceRaised,
      borderWidth: 1,
      borderColor: colors.border,
      ...shadows.raised,
    },
    title: {
      ...typography.sectionTitle,
      color: colors.inkMuted,
      paddingHorizontal: spacing.md,
      paddingTop: spacing.xs,
      paddingBottom: spacing.sm,
    },
    item: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.md,
      minHeight: 50,
      paddingHorizontal: spacing.md,
      borderRadius: radius.md,
    },
    itemPressed: { backgroundColor: colors.surfaceMuted },
    itemLabel: { fontSize: 16, fontWeight: "600" },
    cancel: {
      marginTop: spacing.xs,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.md,
      borderTopWidth: 1,
      borderTopColor: colors.borderSoft,
    },
    cancelLabel: { fontSize: 16, fontWeight: "600", color: colors.inkMuted },
  }),
);
