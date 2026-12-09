import { useCallback, useEffect, useReducer, useRef, useState } from "react";
import { AppState } from "react-native";

import { subscribeAnyCommerceChange } from "../commerce/changes";
import { classifyCommerceError, type ClassifiedCommerceError } from "../commerce/errors";

export type AsyncState<T> =
  | { status: "loading" }
  | { status: "success"; data: T }
  | { status: "error"; error: ClassifiedCommerceError };

type AsyncAction<T> =
  | { type: "reset" }
  | { type: "success"; data: T }
  | { type: "error"; error: ClassifiedCommerceError };

const LIVE_REFRESH_MS = 120_000;

/**
 * Runs an async producer and exposes loading / success / classified-error, plus a stable `reload`
 * for retry. Failures are surfaced through the shared Commerce classifier — they are NEVER turned
 * into an empty or fake-success state, and there is no mock-data fallback.
 *
 * State transitions go through a reducer (never a bare setState in the effect), mirroring the
 * SessionProvider's lifecycle model. The caller MUST pass a referentially stable `producer` (e.g. a
 * `useCallback` keyed on the tenant-scoped client and any path params) so the fetch runs once per
 * real input change and on explicit retry — never on every render.
 *
 * `live` is for read-only lists and figures (never forms): sales at a till, website orders and edits on
 * another phone appear without a manual refresh. It rereads quietly when the app comes back to the
 * front, after any write made in this app, and every two minutes; a failed quiet read keeps the content.
 */
export function useAsync<T>(
  producer: () => Promise<T>,
  { live = false }: { live?: boolean } = {},
): {
  state: AsyncState<T>;
  reload: () => void;
  /** User-initiated refresh (keeps current content visible, spins the pull-to-refresh control). */
  refresh: () => void;
  /** True only while a `refresh()` is in flight — never during the initial load. */
  refreshing: boolean;
} {
  const [attempt, setAttempt] = useState(0);
  const [refreshing, setRefreshing] = useState(false);
  const [state, dispatch] = useReducer(
    (_state: AsyncState<T>, action: AsyncAction<T>): AsyncState<T> => {
      switch (action.type) {
        case "reset":
          return { status: "loading" };
        case "success":
          return { status: "success", data: action.data };
        case "error":
          return { status: "error", error: action.error };
      }
    },
    { status: "loading" },
  );

  const refreshingRef = useRef(false);
  const loadedRef = useRef(false);
  const runRef = useRef(0);
  useEffect(() => {
    let active = true;
    runRef.current++;
    loadedRef.current = false;
    // A user-initiated refresh keeps the current content on screen; only a cold load resets to the
    // skeleton/spinner state.
    if (!refreshingRef.current) dispatch({ type: "reset" });
    const settle = () => {
      if (!active) return;
      refreshingRef.current = false;
      setRefreshing(false);
    };
    producer().then(
      (data) => {
        if (active) {
          loadedRef.current = true;
          dispatch({ type: "success", data });
        }
        settle();
      },
      (error) => {
        if (active) dispatch({ type: "error", error: classifyCommerceError(error) });
        settle();
      },
    );
    return () => {
      active = false;
    };
  }, [producer, attempt]);

  useEffect(() => {
    if (!live) return;
    let active = true;
    const reread = () => {
      if (!loadedRef.current) return;
      const run = ++runRef.current;
      producer().then(
        (data) => {
          if (active && run === runRef.current) dispatch({ type: "success", data });
        },
        () => undefined,
      );
    };
    const timer = setInterval(() => {
      if (AppState.currentState === "active") reread();
    }, LIVE_REFRESH_MS);
    const subscription = AppState.addEventListener("change", (next) => {
      if (next === "active") reread();
    });
    const unsubscribe = subscribeAnyCommerceChange(reread);
    return () => {
      active = false;
      clearInterval(timer);
      subscription.remove();
      unsubscribe();
    };
  }, [live, producer]);

  const reload = useCallback(() => setAttempt((n) => n + 1), []);
  const refresh = useCallback(() => {
    refreshingRef.current = true;
    setRefreshing(true);
    setAttempt((n) => n + 1);
  }, []);

  return { state, reload, refresh, refreshing };
}
