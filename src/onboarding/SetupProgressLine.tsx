import { type ReactNode } from "react";
import { Platform, Pressable, StyleSheet, Text, View } from "react-native";
import Animated, { FadeInLeft, FadeInRight, ReduceMotion } from "react-native-reanimated";
import type { ShopSetupStepId } from "@shifted/clothing-commerce-sdk";

import { useI18n } from "../i18n";
import { AppIcon } from "../ui/Icon";
import { Body, Eyebrow, Title, webRise } from "../ui/components";
import { PopOnChange } from "../ui/animated";
import { duration, easing } from "../ui/motion";
import { spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { SETUP_STAGES } from "./setup-steps";

/**
 * Five stages across the screen, joined by one line. Every stage takes an equal share of the width, so the
 * whole journey is always visible and nothing scrolls. The row follows the writing direction.
 */
export function SetupProgressLine({
  active,
  done,
  onSelect,
}: {
  active: ShopSetupStepId;
  done: readonly ShopSetupStepId[];
  /** Saved stages, and the first unsaved one, can be opened. Omit while a save is running. */
  onSelect?: (id: ShopSetupStepId) => void;
}) {
  const { t, dir } = useI18n();
  const { styles, colors } = useStyles();
  const next = SETUP_STAGES.find((id) => !done.includes(id));
  return (
    <View
      testID="setup-progress"
      style={[styles.row, { direction: dir }]}
      accessibilityRole="progressbar"
      accessibilityLabel={t("setup.position", {
        step: SETUP_STAGES.indexOf(active) + 1,
        total: SETUP_STAGES.length,
      })}
      accessibilityValue={{ min: 0, max: SETUP_STAGES.length, now: done.length }}
    >
      {SETUP_STAGES.map((id, index) => {
        const complete = done.includes(id);
        const current = id === active;
        const open = Boolean(onSelect) && !current && (complete || id === next);
        const before = index > 0 && done.includes(SETUP_STAGES[index - 1]!);
        return (
          <Pressable
            key={id}
            testID={`setup-stage-${id}`}
            accessibilityRole="button"
            accessibilityLabel={t(`setup.stage.${id}`)}
            accessibilityState={{ selected: current, disabled: !open, checked: complete }}
            disabled={!open}
            onPress={() => onSelect?.(id)}
            style={styles.stage}
          >
            <View style={styles.markRow}>
              <View
                style={[styles.line, index === 0 ? styles.noLine : before && styles.lineDone]}
              />
              <PopOnChange value={complete}>
                <View
                  style={[
                    styles.circle,
                    complete && styles.circleDone,
                    current && !complete && styles.circleCurrent,
                    current && complete && styles.circleCurrentDone,
                  ]}
                >
                  {complete ? (
                    <AppIcon name="check" size={17} color={colors.onBrand} />
                  ) : (
                    <Text style={[styles.number, current && styles.numberCurrent]}>
                      {index + 1}
                    </Text>
                  )}
                </View>
              </PopOnChange>
              <View
                style={[
                  styles.line,
                  index === SETUP_STAGES.length - 1 ? styles.noLine : complete && styles.lineDone,
                ]}
              />
            </View>
            <Text
              numberOfLines={1}
              maxFontSizeMultiplier={1.3}
              style={[styles.label, current && styles.labelCurrent]}
            >
              {t(`setup.stage.${id}`)}
            </Text>
          </Pressable>
        );
      })}
    </View>
  );
}

/**
 * The stage heading under the line. It slides in from the side the owner is heading toward (the
 * reading-direction "ahead" when moving on, "behind" when going back) unless motion is reduced.
 */
export function SetupStage({
  id,
  title,
  description,
  forward = true,
  children,
}: {
  id: ShopSetupStepId;
  title?: string;
  description?: string;
  /** Moving on to a later stage (true) or back to an earlier one (false). */
  forward?: boolean;
  children: ReactNode;
}) {
  const { t, isRTL } = useI18n();
  // Physical side: "ahead" is to the right in English and to the left in Arabic.
  const fromRight = forward !== isRTL;
  // Phones only: on web a Reanimated entrance can leave the node absolutely positioned.
  const entering =
    Platform.OS === "web"
      ? undefined
      : (fromRight ? FadeInRight : FadeInLeft)
          .duration(duration.base)
          .easing(easing.out)
          .reduceMotion(ReduceMotion.System);
  return (
    <Animated.View entering={entering} style={{ gap: spacing.md }} {...webRise()}>
      <View style={{ gap: spacing.xs }}>
        <Eyebrow>
          {t("setup.position", {
            step: SETUP_STAGES.indexOf(id) + 1,
            total: SETUP_STAGES.length,
          })}
        </Eyebrow>
        <Title>{title ?? t(`setup.title.${id}`)}</Title>
        <Body>{description ?? t(`setup.desc.${id}`)}</Body>
      </View>
      {children}
    </Animated.View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  colors,
  styles: StyleSheet.create({
    row: {
      flexDirection: "row",
      width: "100%",
      maxWidth: 640,
      alignSelf: "center",
      paddingHorizontal: spacing.sm,
      paddingTop: spacing.md,
      paddingBottom: spacing.sm,
    },
    stage: { flex: 1, minWidth: 0, minHeight: 56, alignItems: "center", gap: 6 },
    markRow: { width: "100%", flexDirection: "row", alignItems: "center" },
    line: { flex: 1, height: 3, backgroundColor: colors.border },
    lineDone: { backgroundColor: colors.brand },
    noLine: { backgroundColor: "transparent" },
    circle: {
      width: 32,
      height: 32,
      borderRadius: 16,
      borderWidth: 2,
      borderColor: colors.borderStrong,
      backgroundColor: colors.surface,
      alignItems: "center",
      justifyContent: "center",
    },
    circleDone: { backgroundColor: colors.brand, borderColor: colors.brand },
    circleCurrent: { borderColor: colors.brand, borderWidth: 3 },
    circleCurrentDone: { borderColor: colors.accent, borderWidth: 3 },
    number: { ...typography.label, color: colors.inkMuted },
    numberCurrent: { color: colors.brand, fontWeight: "800" },
    label: { ...typography.caption, color: colors.inkMuted, textAlign: "center" },
    labelCurrent: { color: colors.ink, fontWeight: "800" },
  }),
}));
