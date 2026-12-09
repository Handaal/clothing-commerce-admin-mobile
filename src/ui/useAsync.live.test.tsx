// @vitest-environment jsdom
import { act, cleanup, renderHook, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";

import { notifyCommerceChanged, ORDERS_CHANGED } from "../commerce/changes";
import { useAsync } from "./useAsync";

afterEach(cleanup);

it("rereads a live list after a write without blanking it, and keeps it when the reread fails", async () => {
  const load = vi
    .fn<() => Promise<string>>()
    .mockResolvedValueOnce("first")
    .mockResolvedValueOnce("second")
    .mockRejectedValueOnce(new Error("offline"));
  const seen: string[] = [];
  const { result } = renderHook(() => {
    const value = useAsync(load, { live: true });
    seen.push(value.state.status);
    return value;
  });
  await waitFor(() => expect(result.current.state).toEqual({ status: "success", data: "first" }));
  seen.length = 0;
  await act(async () => notifyCommerceChanged({}, ORDERS_CHANGED));
  expect(result.current.state).toEqual({ status: "success", data: "second" });
  await act(async () => notifyCommerceChanged({}, ORDERS_CHANGED));
  expect(result.current.state).toEqual({ status: "success", data: "second" });
  expect(load).toHaveBeenCalledTimes(3);
  expect(new Set(seen)).toEqual(new Set(["success"]));
});

it("leaves a form's data alone", async () => {
  const load = vi.fn(async () => "draft");
  const { result } = renderHook(() => useAsync(load));
  await waitFor(() => expect(result.current.state.status).toBe("success"));
  await act(async () => notifyCommerceChanged({}, ORDERS_CHANGED));
  expect(load).toHaveBeenCalledTimes(1);
});
