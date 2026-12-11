// Test stand-in for @react-native-community/netinfo. Tests drive the connection with
// `setTestConnection`, which notifies every listener the app registered.
type State = { isConnected: boolean | null; isInternetReachable: boolean | null };
type Listener = (state: State) => void;

const listeners = new Set<Listener>();
let current: State = { isConnected: true, isInternetReachable: true };

export function setTestConnection(next: State): void {
  current = next;
  for (const listener of [...listeners]) listener(current);
}

export type NetInfoState = State;

const NetInfo = {
  addEventListener(listener: Listener) {
    listeners.add(listener);
    listener(current);
    return () => listeners.delete(listener);
  },
  fetch: async () => current,
};

export default NetInfo;
