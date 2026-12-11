import { Stack } from "expo-router";
import { useEffect, useState } from "react";
import { StyleSheet, View } from "react-native";
import { SafeAreaProvider } from "react-native-safe-area-context";

import { AppLockProvider } from "../src/auth/AppLock";
import { restorePersistedLocale, useI18n } from "../src/i18n";
import { ManagementShell } from "../src/navigation/ManagementShell";
import { OfflineBanner } from "../src/network/OfflineBanner";
import { PushAlerts } from "../src/notifications/PushAlerts";
import { SessionProvider } from "../src/session/SessionProvider";
import { ThemedStatusBar } from "../src/ui/ThemedStatusBar";
import { useReducedMotion } from "../src/ui/useReducedMotion";
import { useTheme } from "../src/ui/useTheme";
import { restorePersistedTheme } from "../src/ui/theme-store";
import { ToastProvider } from "../src/ui/Toast";
import { installOverflowGuard } from "../src/ui/overflow-guard";

// Dev-only (web): flags any text that runs past the screen edge or out of its card.
installOverflowGuard();

const PRIMARY_ROUTES = new Set([
  "index",
  "orders/index",
  "inventory/index",
  "products/index",
  "more",
]);

export default function RootLayout() {
  const { colors } = useTheme();
  const reduceMotion = useReducedMotion();
  const [preferencesReady, setPreferencesReady] = useState(false);
  const { dir } = useI18n();

  // Restore preferences before mounting authenticated screens, avoiding a flash of the default theme.
  useEffect(() => {
    let active = true;
    void Promise.all([restorePersistedLocale(), restorePersistedTheme()]).then(() => {
      if (active) setPreferencesReady(true);
    });
    return () => {
      active = false;
    };
  }, []);

  if (!preferencesReady) {
    return (
      <View style={[styles.root, { backgroundColor: colors.canvas }]}>
        <ThemedStatusBar />
      </View>
    );
  }

  return (
    <SafeAreaProvider>
      <View style={[styles.root, { direction: dir, backgroundColor: colors.canvas }]}>
        <ToastProvider>
          <SessionProvider>
            <AppLockProvider>
              <ThemedStatusBar />
              <ManagementShell>
                <Stack
                  screenOptions={({ route }) => ({
                    headerShown: false,
                    // Primary destinations cross-fade. Details rise into place with a soft fade.
                    animation: reduceMotion
                      ? "none"
                      : PRIMARY_ROUTES.has(route.name)
                        ? "fade"
                        : "fade_from_bottom",
                    animationDuration: PRIMARY_ROUTES.has(route.name) ? 180 : 280,
                    animationTypeForReplace: "push",
                    gestureEnabled: true,
                    // Status bar style is owned by <ThemedStatusBar /> (expo-status-bar). Do not set
                    // `statusBarStyle` here: react-native-screens' per-screen status bar needs
                    // UIViewControllerBasedStatusBarAppearance=YES, which Expo Go doesn't set, so iOS
                    // shows a red error screen.
                    contentStyle: { backgroundColor: colors.canvas },
                  })}
                />
              </ManagementShell>
              <OfflineBanner />
              <PushAlerts />
            </AppLockProvider>
          </SessionProvider>
        </ToastProvider>
      </View>
    </SafeAreaProvider>
  );
}

const styles = StyleSheet.create({ root: { flex: 1 } });
