// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { localAuthTest, SecurityLevel } from "../test-support/LocalAuthentication";

const store = vi.hoisted(() => ({ items: new Map<string, string>() }));
const session = vi.hoisted(() => ({ phase: "ready", signOut: vi.fn(async () => undefined) }));

vi.mock("react-native", async (importOriginal) => {
  const actual = await importOriginal<typeof import("react-native")>();
  return {
    ...actual,
    Platform: { ...actual.Platform, OS: "ios" },
    Appearance: {
      getColorScheme: () => "light",
      setColorScheme: () => undefined,
      addChangeListener: () => ({ remove: () => undefined }),
    },
  };
});
vi.mock("expo-secure-store", () => ({
  WHEN_UNLOCKED_THIS_DEVICE_ONLY: 1,
  getItemAsync: async (key: string) => store.items.get(key) ?? null,
  setItemAsync: async (key: string, value: string) => void store.items.set(key, value),
  deleteItemAsync: async (key: string) => void store.items.delete(key),
}));
vi.mock("../session/SessionProvider", () => ({
  useSession: () => ({ state: { phase: session.phase }, signOut: session.signOut }),
}));

import { AppLockProvider, BiometricLockSetting, useAppLock } from "./AppLock";
import { biometricSupport, readSavedSignIn } from "./biometrics";

beforeEach(() => {
  store.items.clear();
  session.phase = "ready";
  Object.assign(localAuthTest, {
    hardware: true,
    enrolled: true,
    level: SecurityLevel.BIOMETRIC_STRONG,
    pass: true,
    prompts: [],
  });
});
afterEach(cleanup);

it("names Face ID on an iPhone with a face enrolled, and passcode-only phones too", async () => {
  expect(await biometricSupport()).toEqual({ available: true, kind: "face" });
  localAuthTest.enrolled = false;
  localAuthTest.level = SecurityLevel.SECRET;
  expect(await biometricSupport()).toEqual({ available: true, kind: "passcode" });
  localAuthTest.level = SecurityLevel.NONE;
  expect((await biometricSupport()).available).toBe(false);
});

it("covers a kept sign-in until Face ID passes", async () => {
  store.items.set("admin-mobile.biometric-lock", "1");
  localAuthTest.pass = false;
  render(
    <AppLockProvider>
      <div data-testid="shop" />
    </AppLockProvider>,
  );
  expect(await screen.findByTestId("app-lock")).toBeTruthy();
  localAuthTest.pass = true;
  await act(async () => fireEvent.click(screen.getByTestId("app-lock-unlock")));
  await waitFor(() => expect(screen.queryByTestId("app-lock")).toBeNull());
  expect(screen.getByTestId("shop")).toBeTruthy();
});

it("never covers the app when the lock is off", async () => {
  render(
    <AppLockProvider>
      <BiometricLockSetting />
    </AppLockProvider>,
  );
  expect(await screen.findByTestId("biometric-lock-toggle")).toBeTruthy();
  expect(screen.queryByTestId("app-lock")).toBeNull();
});

it("offers Face ID after a password sign-in and keeps the details only when accepted", async () => {
  let api: ReturnType<typeof useAppLock> | null = null;
  function Grab() {
    api = useAppLock();
    return null;
  }
  render(
    <AppLockProvider>
      <Grab />
    </AppLockProvider>,
  );
  await waitFor(() => expect(api?.support.available).toBe(true));
  act(() => api!.afterPasswordSignIn({ username: "owner", password: "secret-pass" }));
  await screen.findByText("Turn on");
  await act(async () => fireEvent.click(screen.getByText("Turn on")));
  await waitFor(() => expect(store.items.get("admin-mobile.biometric-lock")).toBe("1"));
  expect(await readSavedSignIn()).toEqual({ username: "owner", password: "secret-pass" });
  expect(store.items.get("admin-mobile.biometric-offered")).toBe("1");
});

it("forgets the kept password when the lock is turned off", async () => {
  store.items.set("admin-mobile.biometric-lock", "1");
  store.items.set("admin-mobile.biometric-sign-in", '{"username":"o","password":"p"}');
  session.phase = "signed-out";
  render(
    <AppLockProvider>
      <BiometricLockSetting />
    </AppLockProvider>,
  );
  const toggle = await screen.findByTestId("biometric-lock-toggle");
  await act(async () => fireEvent.click(toggle));
  await waitFor(() => expect(store.items.has("admin-mobile.biometric-sign-in")).toBe(false));
  expect(store.items.has("admin-mobile.biometric-lock")).toBe(false);
});
