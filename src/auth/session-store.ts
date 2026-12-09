import * as SecureStore from "expo-secure-store";
import { Platform } from "react-native";

const SESSION_KEY = "admin-mobile.session";

/** Where this device keeps its sign-in. The token is opaque, and the server can cancel it at any time. */
export interface SessionStore {
  read: () => Promise<string | null>;
  write: (token: string) => Promise<void>;
  clear: () => Promise<void>;
}

/**
 * The device keychain/keystore on phones. The web build (development preview only) keeps the sign-in for
 * the browser tab. If storage fails the person simply signs in again next time the app opens.
 */
export function createDeviceSessionStore(): SessionStore {
  const web = Platform.OS === "web";
  const attempt = async <T>(work: () => T | Promise<T>, fallback: T): Promise<T> => {
    try {
      return await work();
    } catch {
      return fallback;
    }
  };
  return {
    read: () =>
      attempt<string | null>(
        () =>
          web
            ? globalThis.sessionStorage.getItem(SESSION_KEY)
            : SecureStore.getItemAsync(SESSION_KEY),
        null,
      ),
    write: (token) =>
      attempt<void>(
        () =>
          web
            ? globalThis.sessionStorage.setItem(SESSION_KEY, token)
            : SecureStore.setItemAsync(SESSION_KEY, token, {
                keychainAccessible: SecureStore.WHEN_UNLOCKED_THIS_DEVICE_ONLY,
              }),
        undefined,
      ),
    clear: () =>
      attempt<void>(
        () =>
          web
            ? globalThis.sessionStorage.removeItem(SESSION_KEY)
            : SecureStore.deleteItemAsync(SESSION_KEY),
        undefined,
      ),
  };
}
