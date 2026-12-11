import { useEffect, useState } from "react";
import { StyleSheet, Text, View } from "react-native";
import Animated from "react-native-reanimated";
import { useSafeAreaInsets } from "react-native-safe-area-context";

import { useI18n } from "../i18n";
import { AppIcon } from "../ui/Icon";
import { exit, fadeIn } from "../ui/motion";
import { radius, spacing } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { subscribeOnline, useOnline } from "./online";

const BACK_ONLINE_MS = 2500;

/**
 * A small pill at the top of every screen while the phone has no internet ("You're offline"), and
 * a short "Back online" when it returns. It floats over the content and never takes taps.
 */
export function OfflineBanner() {
  const online = useOnline();
  const [backOnline, setBackOnline] = useState(false);
  const { t } = useI18n();
  const { styles, colors } = useStyles();
  const insets = useSafeAreaInsets();

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const stop = subscribeOnline((next) => {
      clearTimeout(timer);
      setBackOnline(next);
      if (next) timer = setTimeout(() => setBackOnline(false), BACK_ONLINE_MS);
    });
    return () => {
      clearTimeout(timer);
      stop();
    };
  }, []);

  const showing = !online || backOnline;
  if (!showing) return null;
  return (
    <View
      pointerEvents="none"
      style={[styles.layer, { top: insets.top + spacing.xs }]}
      accessibilityLiveRegion="polite"
    >
      <Animated.View
        key={online ? "online" : "offline"}
        entering={fadeIn()}
        exiting={exit()}
        testID={online ? "back-online-banner" : "offline-banner"}
        accessibilityRole="alert"
        style={[styles.pill, online ? styles.pillOnline : styles.pillOffline]}
      >
        <AppIcon
          name={online ? "wifi-check" : "wifi-off"}
          size={16}
          color={online ? colors.success : colors.warning}
        />
        <Text style={[styles.text, { color: online ? colors.success : colors.warning }]}>
          {online ? t("network.backOnline") : t("network.offline")}
        </Text>
      </Animated.View>
    </View>
  );
}

const useStyles = createThemedStyles((colors) => ({
  styles: StyleSheet.create({
    layer: {
      position: "absolute",
      left: 0,
      right: 0,
      alignItems: "center",
      zIndex: 50,
      elevation: 50,
    },
    pill: {
      flexDirection: "row",
      alignItems: "center",
      gap: spacing.sm,
      maxWidth: "92%",
      paddingHorizontal: spacing.lg,
      paddingVertical: spacing.sm,
      borderRadius: radius.pill,
      borderWidth: 1,
      shadowColor: "#000",
      shadowOpacity: 0.12,
      shadowRadius: 8,
      shadowOffset: { width: 0, height: 2 },
    },
    pillOffline: { backgroundColor: colors.warningSoft, borderColor: colors.warning },
    pillOnline: { backgroundColor: colors.successSoft, borderColor: colors.success },
    text: { fontSize: 13, fontWeight: "700", flexShrink: 1 },
  }),
  colors,
}));
