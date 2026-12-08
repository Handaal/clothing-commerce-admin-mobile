// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MEMBERSHIP_A, TENANT_A, meContext, tenant } from "../test-support/fixtures";
import { createMemoryTenantStorage } from "../tenant/storage";

const mocks = vi.hoisted(() => ({
  getMyTenants: vi.fn(),
  getContext: vi.fn(),
  push: vi.fn(),
}));
vi.mock("../auth/session-store", () => ({
  createDeviceSessionStore: () => ({
    read: async () => "token",
    write: async () => {},
    clear: async () => {},
  }),
}));
vi.mock("expo-router", () => ({
  useRouter: () => ({ push: mocks.push }),
  Redirect: () => null,
}));
vi.mock("../commerce/client", () => ({
  createConfiguredCommerceClient: () => ({
    getMyTenants: mocks.getMyTenants,
    withTenant: () => ({ getContext: mocks.getContext }),
  }),
}));
vi.mock("../tenant/secure-storage", () => ({
  createSecureTenantStorage: () => createMemoryTenantStorage(),
}));

import MoreRoute from "../../app/more";
import { SessionProvider } from "../session/SessionProvider";

function renderMore() {
  return render(
    <SessionProvider storage={createMemoryTenantStorage()}>
      <MoreRoute />
    </SessionProvider>,
  );
}
beforeEach(() => {
  vi.clearAllMocks();
  mocks.getMyTenants.mockResolvedValue([tenant(TENANT_A, "Acme", MEMBERSHIP_A)]);
});
afterEach(() => cleanup());

describe("Settings navigation", () => {
  // Settings is a non-primary section, so on the dashboard it surfaces as an `open-settings`
  // module card (gated on settingsCapabilities(context).canRead). We anchor the "rendered" wait on
  // `open-more`, which the dashboard always shows — `open-products` is a PRIMARY tab (bottom nav),
  // not a More row, so it is deliberately absent from the module grid.
  it("is hidden when Settings read guidance is missing", async () => {
    mocks.getContext.mockResolvedValue(meContext(TENANT_A));
    renderMore();
    await screen.findByTestId("more-account");
    expect(screen.queryByTestId("section-settings")).toBeNull();
  });
  it("is shown for explicit read guidance and opens /settings", async () => {
    const context = meContext(TENANT_A);
    mocks.getContext.mockResolvedValue({
      ...context,
      access: { ...context.access, settings: { canRead: true, canManage: false } },
    });
    renderMore();
    fireEvent.click(await screen.findByTestId("section-settings"));
    expect(mocks.push).toHaveBeenCalledWith("/settings");
  });
});
