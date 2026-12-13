import Constants, { ExecutionEnvironment } from "expo-constants";
import * as LocalAuthentication from "expo-local-authentication";
import * as SecureStore from "expo-secure-store";
import { AppState, Platform } from "react-native";

/**
 * Face ID / fingerprint for Admin Mobile.
 *
 * - **App lock**: when on, the app asks for Face ID (or the phone's passcode) when it opens and when
 *   it comes back after a minute in the background.
 * - **Face ID sign-in**: after a normal sign-in the owner can choose to keep their username and
 *   password in this phone's keychain (this device only, never synced), so a later sign-in needs
 *   only Face ID. Turning the lock off forgets them.
 *
 * In Expo Go on an iPhone the system shows the passcode instead of Face ID: Apple only allows Face ID
 * in an app that carries its own Face ID permission text, which the installable build does
 * (`app.json` → expo-local-authentication plugin). There the app says "passcode", not "Face ID".
 */

export type BiometricKind = "face" | "fingerprint" | "iris" | "passcode";

export interface BiometricSupport {
  /** The phone has Face ID / a fingerprint enrolled, or at least a passcode to fall back on. */
  available: boolean;
  kind: BiometricKind;
}

export interface SavedSignIn {
  username: string;
  password: string;
}

const LOCK_KEY = "admin-mobile.biometric-lock";
const SIGN_IN_KEY = "admin-mobile.biometric-sign-in";
const OFFERED_KEY = "admin-mobile.biometric-offered";
const DEVICE_ONLY = { keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY };

/** Expo Go has no Face ID permission text, so iOS will only ever ask for the passcode there. */
const faceIdBlocked = () =>
  Platform.OS === "ios" && Constants.executionEnvironment === ExecutionEnvironment.StoreClient;

const onPhone = () => Platform.OS === "ios" || Platform.OS === "android";

async function quietly<T>(work: () => Promise<T>, fallback: T): Promise<T> {
  try {
    return await work();
  } catch {
    return fallback;
  }
}

export async function biometricSupport(): Promise<BiometricSupport> {
  if (!onPhone()) return { available: false, kind: "passcode" };
  return quietly(
    async () => {
      const [hardware, enrolled, types, level] = await Promise.all([
        LocalAuthentication.hasHardwareAsync(),
        LocalAuthentication.isEnrolledAsync(),
        LocalAuthentication.supportedAuthenticationTypesAsync(),
        LocalAuthentication.getEnrolledLevelAsync(),
      ]);
      const kind: BiometricKind =
        hardware && enrolled
          ? types.includes(LocalAuthentication.AuthenticationType.FACIAL_RECOGNITION)
            ? faceIdBlocked()
              ? "passcode"
              : "face"
            : types.includes(LocalAuthentication.AuthenticationType.FINGERPRINT)
              ? "fingerprint"
              : types.includes(LocalAuthentication.AuthenticationType.IRIS)
                ? "iris"
                : "passcode"
          : "passcode";
      return { available: level !== LocalAuthentication.SecurityLevel.NONE, kind };
    },
    { available: false, kind: "passcode" as const },
  );
}

/** iOS cancels a Face ID prompt shown while the app is still opening, so wait until it is in front. */
function appInFront(): Promise<void> {
  if (AppState.currentState === "active") return Promise.resolve();
  return new Promise((resolve) => {
    const subscription = AppState.addEventListener("change", (next) => {
      if (next !== "active") return;
      subscription.remove();
      resolve();
    });
  });
}

let asking: Promise<boolean> | null = null;

/**
 * Asks for Face ID (falling back to the phone's passcode). True only when the person passed.
 * Only one prompt is ever open: asking again while it is up waits for that same answer, because a
 * second system prompt cancels the first.
 */
export function confirmWithBiometrics(prompt: string, cancelLabel: string): Promise<boolean> {
  if (!onPhone()) return Promise.resolve(false);
  asking ??= askOnce(prompt, cancelLabel).finally(() => {
    asking = null;
  });
  return asking;
}

function askOnce(prompt: string, cancelLabel: string): Promise<boolean> {
  return quietly(async () => {
    await appInFront();
    const result = await LocalAuthentication.authenticateAsync({
      promptMessage: prompt,
      cancelLabel,
      disableDeviceFallback: false,
    });
    return result.success;
  }, false);
}

export async function readBiometricLock(): Promise<boolean> {
  if (!onPhone()) return false;
  return quietly(async () => (await SecureStore.getItemAsync(LOCK_KEY)) === "1", false);
}

export async function writeBiometricLock(on: boolean): Promise<void> {
  if (!onPhone()) return;
  await quietly(async () => {
    if (on) {
      await SecureStore.setItemAsync(LOCK_KEY, "1", DEVICE_ONLY);
    } else {
      await SecureStore.deleteItemAsync(LOCK_KEY);
      await SecureStore.deleteItemAsync(SIGN_IN_KEY);
    }
  }, undefined);
}

export async function saveBiometricSignIn(saved: SavedSignIn): Promise<void> {
  if (!onPhone()) return;
  await quietly(
    () => SecureStore.setItemAsync(SIGN_IN_KEY, JSON.stringify(saved), DEVICE_ONLY),
    undefined,
  );
}

/** The username kept for Face ID sign-in (no prompt), or null when none is kept. */
export async function savedSignInUsername(): Promise<string | null> {
  const saved = await readSavedSignIn();
  return saved?.username ?? null;
}

/** Reads the kept sign-in. Callers must have passed {@link confirmWithBiometrics} first. */
export async function readSavedSignIn(): Promise<SavedSignIn | null> {
  if (!onPhone()) return null;
  return quietly(async () => {
    const raw = await SecureStore.getItemAsync(SIGN_IN_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedSignIn>;
    return typeof parsed.username === "string" && typeof parsed.password === "string"
      ? { username: parsed.username, password: parsed.password }
      : null;
  }, null);
}

export async function forgetBiometricSignIn(): Promise<void> {
  if (!onPhone()) return;
  await quietly(() => SecureStore.deleteItemAsync(SIGN_IN_KEY), undefined);
}

/** Whether the "Use Face ID next time?" question was already asked on this phone. */
export async function biometricOfferShown(): Promise<boolean> {
  if (!onPhone()) return true;
  return quietly(async () => (await SecureStore.getItemAsync(OFFERED_KEY)) === "1", true);
}

export async function markBiometricOfferShown(): Promise<void> {
  if (!onPhone()) return;
  await quietly(() => SecureStore.setItemAsync(OFFERED_KEY, "1", DEVICE_ONLY), undefined);
}
