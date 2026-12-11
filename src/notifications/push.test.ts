// @vitest-environment jsdom
import { describe, expect, it, vi } from "vitest";

vi.mock("expo-constants", () => ({
  default: { expoConfig: { extra: {} }, easConfig: null, executionEnvironment: "storeClient" },
  ExecutionEnvironment: { StoreClient: "storeClient" },
}));

import { addSignOutTask, runSignOutTasks } from "../session/sign-out-tasks";
import { alertDestination, pushProjectId, pushUnavailableReason } from "./push";

describe("new-order alerts on the phone", () => {
  it("opens only the orders list from a tapped alert", () => {
    expect(alertDestination({ href: "/orders?view=to-ship" })).toBe("/orders?view=to-ship");
    expect(alertDestination({ href: "/orders" })).toBe("/orders");
    expect(alertDestination({ href: "https://example.com" })).toBeNull();
    expect(alertDestination({ href: "/settings/business" })).toBeNull();
    expect(alertDestination(null)).toBeNull();
  });

  it("stays off on the web build and without an Expo project id", () => {
    expect(pushUnavailableReason()).toBe("web");
    expect(pushProjectId()).toBeNull();
  });
});

describe("sign-out tasks", () => {
  it("runs each task once before sign out, ignoring failures", async () => {
    const done = vi.fn(async () => undefined);
    addSignOutTask(done);
    addSignOutTask(async () => {
      throw new Error("offline");
    });
    await runSignOutTasks();
    await runSignOutTasks();
    expect(done).toHaveBeenCalledTimes(1);
  });

  it("drops a task that was removed", async () => {
    const task = vi.fn(async () => undefined);
    const remove = addSignOutTask(task);
    remove();
    await runSignOutTasks();
    expect(task).not.toHaveBeenCalled();
  });
});
