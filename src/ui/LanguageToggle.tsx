import { StyleSheet, Text, View } from "react-native";

import { LOCALE_LABELS, LOCALES, useI18n } from "../i18n";
import { translate } from "../i18n/translate";
import { FormSection } from "./components";
import { radius, spacing, typography } from "./theme";
import { createThemedStyles } from "./useTheme";
import { useToast } from "./Toast";
import { PressableScale } from "./PressableScale";

/**
 * Device-local language picker (English ⇄ العربية). Switching flips the whole app's writing direction
 * and persists the choice. Rendered on the More screen; it is a presentation preference, not tenant
 * configuration.
 */
export function LanguageToggle() {
  const { styles } = useStyles();
  const { locale, setLocale, t } = useI18n();
  const toast = useToast();

  return (
    <FormSection
      title={t("language.title")}
      description={t("language.description")}
      icon="translate"
    >
      <View style={styles.row} accessibilityRole="radiogroup">
        {LOCALES.map((code) => {
          const active = code === locale;
          return (
            <PressableScale
              key={code}
              testID={`language-${code}`}
              accessibilityRole="radio"
              accessibilityState={{ selected: active }}
              onPress={() => {
                if (code === locale) return;
                setLocale(code);
                // Confirm in the language just chosen, not the one being left.
                toast.success(translate(code, "language.changed"));
              }}
              style={({ pressed }) => [
                styles.segment,
                active && styles.segmentActive,
                pressed && { opacity: 0.85 },
              ]}
            >
              <Text style={[styles.segmentText, active && styles.segmentTextActive]}>
                {LOCALE_LABELS[code]}
              </Text>
            </PressableScale>
          );
        })}
      </View>
    </FormSection>
  );
}

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    row: { flexDirection: "row", gap: spacing.sm },
    segment: {
      flex: 1,
      minHeight: 48,
      alignItems: "center",
      justifyContent: "center",
      borderWidth: 1,
      borderColor: colors.border,
      borderRadius: radius.md,
      backgroundColor: colors.surface,
    },
    segmentActive: { borderColor: colors.brand, backgroundColor: colors.brandSoft },
    segmentText: { color: colors.inkMuted, ...typography.body, fontWeight: "700" },
    segmentTextActive: { color: colors.brand, fontWeight: "800" },
  });
  return { colors, styles };
});
