import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import Constants, { ExecutionEnvironment } from "expo-constants";
import { Platform } from "react-native";

/**
 * New-order phone alerts (SDK 0.76).
 *
 * After sign-in, a phone whose member can read orders asks for notification permission once,
 * gets its Expo push token and registers it with the API; sign out removes it. The API then alerts
 * the phone whenever a website order is placed, even when the app is closed.
 *
 * Requirements (checked here, so the app simply skips alerts when one is missing):
 * - A phone (not the web build).
 * - An Expo project id (EAS): `extra.eas.projectId` in app.json, or EXPO_PUBLIC_EAS_PROJECT_ID.
 *   Expo issues push tokens per project, so alerts stay off until the app has one.
 * - Not Expo Go on Android: Google removed remote notifications from Expo Go (SDK 53). Expo Go on
 *   an iPhone works; Android needs the installable build.
 *
 * expo-notifications is loaded only when alerts can work, so Expo Go never logs its warnings.
 */

export type PushUnavailableReason = "web" | "no-project" | "expo-go-android";

export function pushProjectId(): string | null {
  const extra = Constants.expoConfig?.extra as { eas?: { projectId?: string } } | undefined;
  const fromConfig = extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  const fromEnv = process.env.EXPO_PUBLIC_EAS_PROJECT_ID?.trim();
  return fromConfig || fromEnv || null;
}

export function pushUnavailableReason(): PushUnavailableReason | null {
  if (Platform.OS !== "ios" && Platform.OS !== "android") return "web";
  if (
    Platform.OS === "android" &&
    Constants.executionEnvironment === ExecutionEnvironment.StoreClient
  ) {
    return "expo-go-android";
  }
  if (!pushProjectId()) return "no-project";
  return null;
}

type NotificationsModule = typeof import("expo-notifications");
let loaded: Promise<NotificationsModule> | null = null;
function notifications(): Promise<NotificationsModule> {
  loaded ??= import("expo-notifications").then((module) => {
    // While the app is open, still show the banner and play the sound.
    module.setNotificationHandler({
      handleNotification: async () => ({
        shouldShowBanner: true,
        shouldShowList: true,
        shouldPlaySound: true,
        shouldSetBadge: false,
      }),
    });
    return module;
  });
  return loaded;
}

export const ORDERS_CHANNEL = "new-orders";

/**
 * Asks for permission (once; the phone remembers the answer) and returns this phone's Expo push
 * token, or null when alerts cannot work or the person said no.
 */
export async function obtainPushToken(): Promise<string | null> {
  if (pushUnavailableReason()) return null;
  const Notifications = await notifications();
  if (Platform.OS === "android") {
    await Notifications.setNotificationChannelAsync(ORDERS_CHANNEL, {
      name: "New orders",
      importance: Notifications.AndroidImportance.HIGH,
      sound: "default",
    });
  }
  let permission = await Notifications.getPermissionsAsync();
  if (!permission.granted && permission.canAskAgain) {
    permission = await Notifications.requestPermissionsAsync();
  }
  if (!permission.granted) return null;
  const { data } = await Notifications.getExpoPushTokenAsync({ projectId: pushProjectId()! });
  return data;
}

/** Where a tapped alert should take the person (only app routes the API is known to send). */
export function alertDestination(data: unknown): string | null {
  const href = (data as { href?: unknown } | null)?.href;
  return typeof href === "string" && /^\/(orders(\?view=[a-z-]+)?|reports(\/activity)?)$/.test(href)
    ? href
    : null;
}

/** Calls `open` with the destination of every tapped alert, including the one that opened the app. */
export async function onAlertTapped(open: (href: string) => void): Promise<() => void> {
  if (pushUnavailableReason()) return () => undefined;
  const Notifications = await notifications();
  const handle = (response: { notification: { request: { content: { data?: unknown } } } }) => {
    const href = alertDestination(response.notification.request.content.data);
    if (href) open(href);
  };
  // Each tap is used once: the phone remembers the last one, and signing in again must not reopen it.
  const last = Notifications.getLastNotificationResponse();
  if (last) {
    Notifications.clearLastNotificationResponse();
    handle(last);
  }
  const subscription = Notifications.addNotificationResponseReceivedListener((response) => {
    Notifications.clearLastNotificationResponse();
    handle(response);
  });
  return () => subscription.remove();
}

export async function registerThisPhone(
  client: TenantCommerceClient,
  token: string,
  locale: "en" | "ar",
): Promise<void> {
  await client.registerPushDevice({
    token,
    platform: Platform.OS === "ios" ? "ios" : "android",
    locale,
  });
}
