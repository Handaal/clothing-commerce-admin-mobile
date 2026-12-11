// @vitest-environment jsdom
import { ApiNetworkError } from "@shifted/clothing-commerce-sdk";
import { act, cleanup, render, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { setTestConnection } from "../test-support/NetInfo";
import { useAsync } from "../ui/useAsync";
import { OfflineBanner } from "./OfflineBanner";
import { isOnlineState, resetOnlineForTests } from "./online";

afterEach(() => {
  cleanup();
  setTestConnection({ isConnected: true, isInternetReachable: true });
  resetOnlineForTests();
  vi.useRealTimers();
});

it("treats an unchecked connection as online", () => {
  expect(isOnlineState({ isConnected: true, isInternetReachable: null })).toBe(true);
  expect(isOnlineState({ isConnected: true, isInternetReachable: false })).toBe(false);
  expect(isOnlineState({ isConnected: false, isInternetReachable: null })).toBe(false);
});

it("shows the offline pill, then a short back-online note", async () => {
  render(<OfflineBanner />);
  expect(screen.queryByTestId("offline-banner")).toBeNull();
  act(() => setTestConnection({ isConnected: false, isInternetReachable: false }));
  expect(screen.getByTestId("offline-banner")).toBeTruthy();
  vi.useFakeTimers();
  act(() => setTestConnection({ isConnected: true, isInternetReachable: true }));
  expect(screen.getByTestId("back-online-banner")).toBeTruthy();
  act(() => vi.advanceTimersByTime(3000));
  expect(screen.queryByTestId("back-online-banner")).toBeNull();
});

it("retries a failed load by itself when the connection comes back", async () => {
  act(() => setTestConnection({ isConnected: false, isInternetReachable: false }));
  const load = vi
    .fn<() => Promise<string>>()
    .mockRejectedValueOnce(new ApiNetworkError("offline"))
    .mockResolvedValueOnce("orders");
  const { result } = renderHook(() => useAsync(load));
  await waitFor(() => expect(result.current.state.status).toBe("error"));
  act(() => setTestConnection({ isConnected: true, isInternetReachable: true }));
  await waitFor(() => expect(result.current.state).toEqual({ status: "success", data: "orders" }));
});

it("keeps the list on screen when a pull-to-refresh fails offline", async () => {
  const load = vi
    .fn<() => Promise<string>>()
    .mockResolvedValueOnce("orders")
    .mockRejectedValueOnce(new ApiNetworkError("offline"));
  const { result } = renderHook(() => useAsync(load));
  await waitFor(() => expect(result.current.state.status).toBe("success"));
  act(() => result.current.refresh());
  await waitFor(() => expect(result.current.refreshing).toBe(false));
  expect(result.current.state).toEqual({ status: "success", data: "orders" });
});
