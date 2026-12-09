import { StyleSheet, Text, View } from "react-native";

import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";

/** The one-time recovery code, large and selectable. Always left to right, also in Arabic. */
export function RecoveryCode({ code }: { code: string }) {
  const { styles } = useStyles();
  return (
    <View style={styles.box}>
      <Text selectable testID="recovery-code" style={styles.code}>
        {code}
      </Text>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  styles: StyleSheet.create({
    box: {
      alignItems: "center",
      padding: spacing.lg,
      borderRadius: radius.md,
      borderWidth: 1.5,
      borderStyle: "dashed",
      borderColor: colors.brand,
      backgroundColor: colors.brandSoft,
    },
    code: {
      ...typography.cardTitle,
      color: colors.ink,
      letterSpacing: 1,
      textAlign: "center",
      writingDirection: "ltr",
    },
  }),
}));
