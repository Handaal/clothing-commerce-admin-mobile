// @vitest-environment jsdom
import { ApiHttpError, ApiNetworkError } from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

vi.mock("expo-crypto", () => ({ randomUUID: () => "unused-native-uuid" }));

import { type AddStaffClient, AddStaffFlow, pickRoleFor } from "./AddStaffFlow";

afterEach(() => cleanup());

const ADMIN_ROLE = {
  roleId: "e3e3e3e3-e3e3-4e3e-8e3e-e3e3e3e3e3e3",
  roleName: "Owner",
  description: null,
  isProtected: true,
  permissionKeys: ["staff.manage", "pos.sell"],
};
const CASHIER_ROLE = {
  roleId: "c4c4c4c4-c4c4-4c4c-8c4c-c4c4c4c4c4c4",
  roleName: "Cashier",
  description: null,
  isProtected: false,
  permissionKeys: ["pos.sell"],
};
const SCOPE = {
  accessScopeId: "05050505-0505-4050-8050-050505050505",
  scopeName: "Whole business",
  description: null,
  scopeMode: "tenant" as const,
  targets: [],
};

function client(overrides: Partial<Record<keyof AddStaffClient, unknown>> = {}) {
  return {
    createStaffWithoutLogin: vi.fn().mockResolvedValue({ membershipId: "m-staff" }),
    createPosLogin: vi.fn().mockResolvedValue({ membershipId: "m-pos" }),
    updateStaffProfile: vi.fn().mockResolvedValue({ membershipId: "m-staff" }),
    setCompensation: vi.fn().mockResolvedValue({}),
    listAssignableStaffRoles: vi.fn().mockResolvedValue({ items: [ADMIN_ROLE, CASHIER_ROLE] }),
    listAssignableStaffScopes: vi.fn().mockResolvedValue({ items: [SCOPE] }),
    ...overrides,
  } as unknown as AddStaffClient & Record<keyof AddStaffClient, ReturnType<typeof vi.fn>>;
}

function keys() {
  let i = 0;
  return () => `K${++i}`;
}

function type(testID: string, value: string) {
  fireEvent.change(screen.getByTestId(testID), { target: { value } });
}

describe("AddStaffFlow", () => {
  it("shows the unavailable state without a client", () => {
    render(<AddStaffFlow client={null} onCreated={() => {}} onBack={() => {}} />);
    expect(screen.queryByTestId("add-staff-form")).toBeNull();
  });

  it("never asks for an email", () => {
    render(<AddStaffFlow client={client()} onCreated={() => {}} onBack={() => {}} />);
    expect(screen.queryByText(/email/i)).toBeNull();
    fireEvent.click(screen.getByTestId("add-staff-kind-pos"));
    expect(screen.queryByText(/email/i)).toBeNull();
    expect(screen.getByTestId("add-staff-username")).toBeTruthy();
    expect(screen.getByTestId("add-staff-pin")).toBeTruthy();
  });

  it("creates staff without a sign-in, saves the profile and the monthly salary", async () => {
    const api = client();
    const onCreated = vi.fn();
    render(
      <AddStaffFlow
        client={api}
        onCreated={onCreated}
        onBack={() => {}}
        generateIdempotencyKey={keys()}
      />,
    );
    type("add-staff-name", "Hassan");
    type("add-staff-position", "Tailor");
    type("add-staff-salary", "6000");
    fireEvent.click(screen.getByTestId("add-staff-submit"));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("m-staff"));
    expect(api.createStaffWithoutLogin).toHaveBeenCalledWith({
      idempotencyKey: "K1",
      displayName: "Hassan",
    });
    expect(api.updateStaffProfile).toHaveBeenCalledWith({
      idempotencyKey: "K2",
      membershipId: "m-staff",
      displayName: "Hassan",
      position: "Tailor",
      phone: null,
    });
    expect(api.setCompensation).toHaveBeenCalledWith({
      membershipId: "m-staff",
      baseSalaryMinor: 600000,
      overtimeRateMinor: 0,
      normalHours: 0,
      currency: "EGP",
    });
    expect(api.createPosLogin).not.toHaveBeenCalled();
  });

  it("requires a salary before creating anyone", async () => {
    const api = client();
    render(<AddStaffFlow client={api} onCreated={() => {}} onBack={() => {}} />);
    type("add-staff-name", "Hassan");
    fireEvent.click(screen.getByTestId("add-staff-submit"));
    expect(await screen.findByTestId("add-staff-error")).toBeTruthy();
    expect(api.createStaffWithoutLogin).not.toHaveBeenCalled();
  });

  it("creates a POS sign-in account with username + PIN, auto-mapping a cashier role and tenant scope", async () => {
    const api = client();
    const onCreated = vi.fn();
    render(
      <AddStaffFlow
        client={api}
        onCreated={onCreated}
        onBack={() => {}}
        generateIdempotencyKey={keys()}
      />,
    );
    fireEvent.click(screen.getByTestId("add-staff-kind-pos"));
    type("add-staff-name", "Mariam");
    type("add-staff-username", "Mariam");
    type("add-staff-pin", "123456789");
    type("add-staff-salary", "7500.50");
    type("add-staff-overtime", "40");
    fireEvent.click(screen.getByTestId("add-staff-submit"));

    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("m-pos"));
    expect(api.createPosLogin).toHaveBeenCalledWith(
      expect.objectContaining({
        username: "mariam",
        pin: "123456789",
        displayName: "Mariam",
        roleId: CASHIER_ROLE.roleId,
        accessScopeId: SCOPE.accessScopeId,
        posRole: "cashier",
        posPermissions: [],
      }),
    );
    expect(api.setCompensation).toHaveBeenCalledWith(
      expect.objectContaining({
        membershipId: "m-pos",
        baseSalaryMinor: 750050,
        overtimeRateMinor: 4000,
      }),
    );
    // No optional profile fields → no profile write.
    expect(api.updateStaffProfile).not.toHaveBeenCalled();
    expect(api.createStaffWithoutLogin).not.toHaveBeenCalled();
  });

  it("rejects a non-numeric or short PIN before calling the API", async () => {
    const api = client();
    render(<AddStaffFlow client={api} onCreated={() => {}} onBack={() => {}} />);
    fireEvent.click(screen.getByTestId("add-staff-kind-pos"));
    type("add-staff-name", "Mariam");
    type("add-staff-username", "mariam");
    type("add-staff-pin", "12a");
    type("add-staff-salary", "1000");
    fireEvent.click(screen.getByTestId("add-staff-submit"));
    expect(await screen.findByTestId("add-staff-error")).toBeTruthy();
    expect(api.createPosLogin).not.toHaveBeenCalled();
  });

  it("reports a taken username", async () => {
    const api = client({
      createPosLogin: vi
        .fn()
        .mockRejectedValue(new ApiHttpError("taken", 409, "USERNAME_TAKEN", null)),
    });
    render(<AddStaffFlow client={api} onCreated={() => {}} onBack={() => {}} />);
    fireEvent.click(screen.getByTestId("add-staff-kind-pos"));
    type("add-staff-name", "Mariam");
    type("add-staff-username", "mariam");
    type("add-staff-pin", "1234");
    type("add-staff-salary", "1000");
    fireEvent.click(screen.getByTestId("add-staff-submit"));
    expect((await screen.findByTestId("add-staff-error")).textContent).toMatch(/taken/i);
  });

  it("after a salary failure, a retry finishes setup without creating a second person", async () => {
    const setCompensation = vi
      .fn()
      .mockRejectedValueOnce(new ApiNetworkError("offline"))
      .mockResolvedValueOnce({});
    const api = client({ setCompensation });
    const onCreated = vi.fn();
    render(
      <AddStaffFlow
        client={api}
        onCreated={onCreated}
        onBack={() => {}}
        generateIdempotencyKey={keys()}
      />,
    );
    type("add-staff-name", "Hassan");
    type("add-staff-salary", "5000");
    fireEvent.click(screen.getByTestId("add-staff-submit"));
    expect(await screen.findByTestId("add-staff-error")).toBeTruthy();
    expect(onCreated).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("add-staff-submit"));
    await waitFor(() => expect(onCreated).toHaveBeenCalledWith("m-staff"));
    expect(api.createStaffWithoutLogin).toHaveBeenCalledTimes(1);
    expect(setCompensation).toHaveBeenCalledTimes(2);
  });
});

describe("pickRoleFor", () => {
  it("gives admins the staff-managing role and cashiers the narrower POS role", () => {
    expect(pickRoleFor("admin", [CASHIER_ROLE, ADMIN_ROLE])?.roleId).toBe(ADMIN_ROLE.roleId);
    expect(pickRoleFor("cashier", [ADMIN_ROLE, CASHIER_ROLE])?.roleId).toBe(CASHIER_ROLE.roleId);
    expect(pickRoleFor("cashier", [ADMIN_ROLE])?.roleId).toBe(ADMIN_ROLE.roleId);
    expect(pickRoleFor("cashier", [])).toBeNull();
  });
});
