import { StyleSheet, Text, View } from "react-native";

import { directionalIcon, useI18n } from "../i18n";
import { GrowBar, PopOnChange } from "./animated";
import { AppIcon } from "./Icon";
import { radius, spacing, typography } from "./theme";
import { createThemedStyles } from "./useTheme";
import { PressableScale } from "./PressableScale";

export interface Step {
  key: string;
  label: string;
  done: boolean;
  onPress?: () => void;
}

/**
 * A guided checklist: a progress bar, then each step with a tick when done. The first unfinished step
 * is the "next" one and gets the emphasis, so a multi-part job (setting up a product) reads as an
 * ordered path rather than a pile of sections.
 */
export function StepProgress({
  title,
  steps,
  nextLabel,
  testID,
}: {
  title: string;
  steps: readonly Step[];
  /** Label for the call to action on the next unfinished step, e.g. "Next: add sizes". */
  nextLabel?: (step: Step) => string;
  testID?: string;
}) {
  const { styles, colors } = useStyles();
  const { t, isRTL } = useI18n();
  const done = steps.filter((step) => step.done).length;
  const next = steps.find((step) => !step.done);
  const percent = steps.length === 0 ? 0 : Math.round((done / steps.length) * 100);

  return (
    <View testID={testID} style={styles.card}>
      <View style={styles.header}>
        <Text style={styles.title}>{title}</Text>
        <Text testID={testID ? `${testID}-count` : undefined} style={styles.count}>
          {t("steps.progress", { done, total: steps.length })}
        </Text>
      </View>
      <View
        style={styles.track}
        accessibilityRole="progressbar"
        accessibilityValue={{ now: percent, min: 0, max: 100 }}
      >
        <GrowBar axis="width" size={percent} style={styles.fill} />
      </View>
      <View style={styles.list}>
        {steps.map((step, index) => {
          const isNext = step === next;
          return (
            <PressableScale
              scaleTo={0.985}
              key={step.key}
              testID={testID ? `${testID}-${step.key}` : undefined}
              accessibilityRole="button"
              accessibilityState={{ checked: step.done }}
              disabled={!step.onPress}
              onPress={step.onPress}
              style={({ pressed }) => [
                styles.step,
                isNext && styles.stepNext,
                pressed && styles.pressed,
              ]}
            >
              <PopOnChange value={step.done}>
                <View style={[styles.dot, step.done && styles.dotDone, isNext && styles.dotNext]}>
                  {step.done ? (
                    <AppIcon name="check-bold" size={13} color={colors.onBrand} />
                  ) : (
                    <Text style={[styles.dotText, isNext && styles.dotTextNext]}>{index + 1}</Text>
                  )}
                </View>
              </PopOnChange>
              <Text
                numberOfLines={1}
                style={[
                  styles.stepLabel,
                  step.done && styles.stepLabelDone,
                  isNext && styles.stepLabelNext,
                ]}
              >
                {isNext && nextLabel ? nextLabel(step) : step.label}
              </Text>
              {step.onPress ? (
                <AppIcon
                  name={directionalIcon("chevron-right", isRTL)}
                  size={18}
                  color={isNext ? colors.brand : colors.inkSubtle}
                />
              ) : null}
            </PressableScale>
          );
        })}
      </View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    card: {
      gap: spacing.sm,
      padding: spacing.lg,
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.lg,
      backgroundColor: colors.surface,
    },
    header: {
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "space-between",
      gap: spacing.md,
    },
    title: { flexShrink: 1, color: colors.ink, ...typography.cardTitle, fontWeight: "800" },
    count: { color: colors.inkMuted, ...typography.caption, fontWeight: "700" },
    track: {
      height: 6,
      borderRadius: radius.pill,
      backgroundColor: colors.surfaceMuted,
      overflow: "hidden",
    },
    fill: { height: 6, borderRadius: radius.pill, backgroundColor: colors.success },
    list: { gap: 2, marginTop: spacing.xs },
    step: {
      minHeight: 44,
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.md,
    },
    stepNext: { backgroundColor: colors.brandSoft },
    dot: {
      width: 24,
      height: 24,
      alignItems: "center",
      justifyContent: "center",
      borderRadius: radius.pill,
      borderWidth: 1.5,
      borderColor: colors.borderStrong,
    },
    dotDone: { backgroundColor: colors.success, borderColor: colors.success },
    dotNext: { borderColor: colors.brand, backgroundColor: colors.surfaceRaised },
    dotText: { color: colors.inkSubtle, ...typography.micro, fontWeight: "800" },
    dotTextNext: { color: colors.brand },
    stepLabel: {
      flex: 1,
      minWidth: 0,
      color: colors.inkMuted,
      ...typography.bodySmall,
      fontWeight: "600",
    },
    stepLabelDone: { color: colors.inkSubtle, textDecorationLine: "line-through" },
    stepLabelNext: { color: colors.brand, fontWeight: "800" },
    pressed: { opacity: 0.85 },
  });
  return { colors, styles };
});
