import NetInfo, { type NetInfoState } from "@react-native-community/netinfo";
import { useSyncExternalStore } from "react";

/**
 * Whether the phone can reach the internet, shared by the whole app. NetInfo reports Wi-Fi or
 * mobile data and, once it has checked, whether the internet is actually reachable through it.
 * "Unknown yet" counts as online so the app never shows an offline bar on a good connection.
 */
let online = true;
const listeners = new Set<(online: boolean) => void>();
let stopWatching: (() => void) | null = null;

export function isOnlineState(state: Pick<NetInfoState, "isConnected" | "isInternetReachable">) {
  return state.isConnected !== false && state.isInternetReachable !== false;
}

function publish(next: boolean) {
  if (next === online) return;
  online = next;
  for (const listener of [...listeners]) listener(next);
}

function startWatching() {
  if (stopWatching) return;
  stopWatching = NetInfo.addEventListener((state) => publish(isOnlineState(state)));
}

/** Calls `listener` every time the connection drops or comes back. Returns an unsubscribe. */
export function subscribeOnline(listener: (online: boolean) => void): () => void {
  listeners.add(listener);
  startWatching();
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && stopWatching) {
      stopWatching();
      stopWatching = null;
    }
  };
}

export function isOnline(): boolean {
  return online;
}

/** React view of {@link isOnline}; re-renders when the connection changes. */
export function useOnline(): boolean {
  return useSyncExternalStore(subscribeOnline, isOnline, () => true);
}

/** Tests only: put the shared state back to "online". */
export function resetOnlineForTests(): void {
  online = true;
}
