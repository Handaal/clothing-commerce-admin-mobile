// @vitest-environment jsdom
import {
  ApiHttpError,
  ApiNetworkError,
  type ShopSetup,
  type ShopSetupStepId,
  type TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setLocale } from "../i18n";
import { SETUP_STAGES } from "./setup-steps";
import { ShopSetupWizard } from "./ShopSetupWizard";

const mocks = vi.hoisted(() => ({ reload: vi.fn(), replace: vi.fn(), push: vi.fn() }));
vi.mock("expo-router", () => ({ useRouter: () => ({ replace: mocks.replace, push: mocks.push }) }));
vi.mock("../session/SessionProvider", () => ({
  useSession: () => ({ reload: mocks.reload, signOut: vi.fn() }),
}));
vi.mock("../inventory/idempotency", () => ({ secureIdempotencyKey: () => "same-key" }));

const owner: ShopSetup["accounts"][number] = {
  membershipId: "11111111-1111-4111-8111-111111111111",
  displayName: "Owner",
  username: "owner",
  role: "admin",
  isOwner: true,
  canSignInToTill: true,
  registerIds: [],
  issue: null,
};
function fixture(next: ShopSetupStepId, extra: Partial<ShopSetup> = {}): ShopSetup {
  return {
    version: 3,
    business: { displayName: "My shop", defaultCurrency: "EGP", lowStockThreshold: 5 },
    brand: null,
    shop: null,
    shopStock: null,
    warehouse: null,
    tills: [],
    returns: { enabled: true, windowDays: 14, manualRefundsEnabled: false },
    accounts: [owner],
    steps: SETUP_STAGES.map((id, index) => ({ id, done: index < SETUP_STAGES.indexOf(next) })),
    teamReady: true,
    readyToFinish: next === "review",
    completed: false,
    completedAt: null,
    ...extra,
  } as unknown as ShopSetup;
}
function mount(data: ShopSetup) {
  const client = {
    getShopSetup: vi.fn(async () => data),
    saveShopSetupStep: vi.fn<(input: unknown) => Promise<ShopSetup>>().mockResolvedValue(data),
    completeShopSetup: vi.fn<(input: unknown) => Promise<ShopSetup>>().mockResolvedValue(data),
    listAssignableStaffRoles: vi.fn(async () => ({
      items: [
        {
          roleId: "role-cashier",
          roleName: "Cashier",
          permissionKeys: [
            "orders.create",
            "orders.fulfill",
            "orders.read",
            "payments.capture",
            "inventory.issue",
          ],
        },
      ],
    })),
    listAssignableStaffScopes: vi.fn(async () => ({
      items: [{ accessScopeId: "scope-all", scopeName: "All", scopeMode: "tenant" }],
    })),
    createPosLogin: vi.fn(async () => ({ membershipId: "new-member" })),
    setCompensation: vi.fn(async () => ({})),
    setStaffPassword: vi.fn(async () => ({ ok: true })),
  };
  render(<ShopSetupWizard client={client as unknown as TenantCommerceClient} />);
  return client;
}
const type = (id: string, value: string) =>
  fireEvent.change(screen.getByTestId(id), { target: { value } });
const press = (id: string) => fireEvent.click(screen.getByTestId(id));

beforeEach(() => {
  vi.clearAllMocks();
  setLocale("en");
});
afterEach(cleanup);

describe("shop setup", () => {
  it("shows all five stages, resumes at the first unfinished one and saves with the server revision", async () => {
    const client = mount(fixture("shop"));
    await screen.findByTestId("setup-shopName");
    for (const id of SETUP_STAGES) expect(screen.getByTestId(`setup-stage-${id}`)).toBeTruthy();
    // A saved stage opens; one that is still ahead does not.
    expect(screen.getByTestId("setup-stage-business").getAttribute("aria-disabled")).not.toBe(
      "true",
    );
    expect(screen.getByTestId("setup-stage-team").getAttribute("aria-disabled")).toBe("true");
    type("setup-shopName", "Nasr City");
    client.saveShopSetupStep.mockResolvedValue(fixture("tills"));
    press("setup-save");
    await screen.findByTestId("setup-till-1");
    expect(client.saveShopSetupStep).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        step: "shop",
        shopName: "Nasr City",
        brandName: "My shop",
        expectedVersion: 3,
        idempotencyKey: "same-key",
      }),
    );
    expect(client.saveShopSetupStep.mock.calls[0]![0]).not.toHaveProperty("warehouseName");
  });

  it("adds tills, refuses two with the same name, and sends the whole list", async () => {
    const client = mount(fixture("tills"));
    await screen.findByTestId("setup-till-1");
    press("setup-add-till");
    type("setup-till-2", "till 1");
    press("setup-save");
    expect(screen.getByTestId("setup-till-2-error")).toBeTruthy();
    expect(client.saveShopSetupStep).not.toHaveBeenCalled();
    type("setup-till-2", "Upstairs");
    press("setup-save");
    await waitFor(() =>
      expect(client.saveShopSetupStep).toHaveBeenCalledWith(
        expect.objectContaining({ tills: [{ name: "Till 1" }, { name: "Upstairs" }] }),
      ),
    );
  });

  it("adds a cashier with a salary and no app access", async () => {
    const client = mount(fixture("team"));
    fireEvent.click(await screen.findByTestId("setup-add-person"));
    type("setup-person-name", "Mariam");
    type("setup-person-username", "Mariam");
    type("setup-person-pin", "4821");
    type("setup-person-salary", "5000");
    press("setup-person-save");
    await screen.findByText("Mariam was added.");
    expect(client.createPosLogin).toHaveBeenCalledWith(
      expect.objectContaining({
        username: "mariam",
        posRole: "cashier",
        roleId: "role-cashier",
        accessScopeId: "scope-all",
      }),
    );
    expect(client.setCompensation).toHaveBeenCalledWith(
      expect.objectContaining({ membershipId: "new-member", baseSalaryMinor: 500000 }),
    );
    expect(client.setStaffPassword).not.toHaveBeenCalled();
  });

  it("does not continue past an account that can't use a till", async () => {
    const client = mount(
      fixture("team", {
        teamReady: false,
        accounts: [{ ...owner, canSignInToTill: false, issue: "no_usable_till" }],
      }),
    );
    await screen.findByText(/doesn't include a till/);
    press("setup-save");
    expect(client.saveShopSetupStep).not.toHaveBeenCalled();
  });

  it("retries an uncertain save unchanged, and reloads after a change on the other app", async () => {
    const client = mount(fixture("shop"));
    client.saveShopSetupStep
      .mockRejectedValueOnce(new ApiNetworkError("offline"))
      .mockRejectedValueOnce(
        new ApiHttpError("stale", 409, "SHOP_SETUP_INCOMPLETE", null, undefined),
      );
    fireEvent.click(await screen.findByTestId("setup-save"));
    fireEvent.click(await screen.findByTestId("setup-retry"));
    await screen.findByText(/changed on another device/);
    expect(client.saveShopSetupStep.mock.calls[1]).toEqual(client.saveShopSetupStep.mock.calls[0]);
    press("setup-refresh");
    await waitFor(() => expect(client.getShopSetup).toHaveBeenCalledTimes(2));
  });

  it("finishes only after the server confirms, then opens the business", async () => {
    const client = mount(fixture("review"));
    const finished = { ...fixture("review"), completed: true, completedAt: "2026-12-02T00:00:00Z" };
    client.completeShopSetup.mockResolvedValue(finished);
    fireEvent.click(await screen.findByTestId("setup-finish"));
    await screen.findByTestId("setup-done");
    press("setup-open");
    expect(mocks.reload).toHaveBeenCalledOnce();
    expect(mocks.replace).toHaveBeenCalledWith("/");
  });
});
