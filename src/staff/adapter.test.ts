import type { TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { describe, expect, it, vi } from "vitest";

import {
  MEMBERSHIP_STAFF_A,
  ROLE_MANAGER,
  ROLE_STOCK,
  SCOPE_BRANCH,
  SCOPE_TENANT,
  sdkAssignableStaffRole,
  sdkAssignableStaffRolesResponse,
  sdkAssignableStaffScope,
  sdkAssignableStaffScopesResponse,
  sdkStaffAssignment,
  sdkStaffDetail,
  sdkStaffListResponse,
  sdkStaffSummary,
} from "../test-support/fixtures";
import { resolveStaffAdapter } from "./adapter";

/** Minimal tenant-client stub carrying only the staff methods the adapter uses. */
function clientWith(overrides: Partial<TenantCommerceClient>): TenantCommerceClient {
  return overrides as TenantCommerceClient;
}

/** A non-null adapter (the seam permits null, but the real resolver always returns a concrete adapter). */
function adapterFor(overrides: Partial<TenantCommerceClient>) {
  const adapter = resolveStaffAdapter(clientWith(overrides));
  if (!adapter) throw new Error("expected a concrete staff adapter");
  return adapter;
}

describe("resolveStaffAdapter — SDK 0.11.0 mapping", () => {
  it("is always a concrete adapter now the Staff API exists", () => {
    expect(resolveStaffAdapter(clientWith({}))).not.toBeNull();
  });

  it("maps the list response and passes search/status/role/cursor through as the server query", async () => {
    const listStaff = vi.fn().mockResolvedValue(
      sdkStaffListResponse([sdkStaffSummary({ displayName: null, email: "only@acme.example" })], {
        nextCursor: "c2",
        hasMore: true,
      }),
    );
    const adapter = adapterFor({ listStaff });
    const page = await adapter.listStaff({
      search: "layla",
      status: "active",
      roleId: ROLE_MANAGER,
      cursor: "c1",
    });

    expect(listStaff).toHaveBeenCalledWith({
      search: "layla",
      status: "active",
      roleId: ROLE_MANAGER,
      cursor: "c1",
    });
    expect(page.pageInfo).toEqual({ nextCursor: "c2", hasMore: true });
    const [row] = page.items;
    // Staff never show an email: a missing name falls back to a neutral placeholder, not the email.
    expect(row.displayName).toBe("(no name)");
    expect(row).not.toHaveProperty("primaryEmail");
    expect(row.roleSummaries).toEqual([{ id: ROLE_MANAGER, label: "Branch Manager" }]);
    expect(row.scopeSummaries).toEqual([]);
  });

  it("omits absent query constraints so the SDK maps them straight onto query params", async () => {
    const listStaff = vi.fn().mockResolvedValue(sdkStaffListResponse());
    await adapterFor({ listStaff }).listStaff({});
    expect(listStaff).toHaveBeenCalledWith({});
  });

  it("maps staff detail, coupling each role with its scope and its target kinds", async () => {
    const getStaffMember = vi.fn().mockResolvedValue(
      sdkStaffDetail({
        email: null,
        assignments: [
          sdkStaffAssignment({
            scopeMode: "explicit",
            scopeName: "Downtown Branch",
            targets: [
              { kind: "branch", id: "16161616-1616-4161-8161-161616161616" },
              { kind: "inventory_location", id: "aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa" },
            ],
            isProtectedRole: true,
            roleName: "Owner",
          }),
        ],
      }),
    );
    const detail = await adapterFor({ getStaffMember }).getStaff(MEMBERSHIP_STAFF_A);
    expect(getStaffMember).toHaveBeenCalledWith(MEMBERSHIP_STAFF_A);
    const [assignment] = detail.assignments;
    expect(assignment.role.label).toBe("Owner");
    expect(assignment.scope.label).toBe("Downtown Branch");
    expect(assignment.scope.kind).toBe("branch");
    expect(assignment.scope.targets).toEqual(["Branch", "Inventory location"]);
    expect(assignment.isProtected).toBe(true);
  });

  it("locks only the Owner role: the built-in Manager and Cashier can be removed", async () => {
    const getStaffMember = vi.fn().mockResolvedValue(
      sdkStaffDetail({
        assignments: ["Owner", "Manager", "Cashier"].map((roleName) =>
          sdkStaffAssignment({ roleName, isProtectedRole: true }),
        ),
      }),
    );
    const detail = await adapterFor({ getStaffMember }).getStaff(MEMBERSHIP_STAFF_A);
    expect(detail.assignments.map((a) => a.isProtected === true)).toEqual([true, false, false]);
  });

  it("maps a tenant-mode scope to a tenant-wide scope with no target lines", async () => {
    const getStaffMember = vi.fn().mockResolvedValue(
      sdkStaffDetail({
        assignments: [
          sdkStaffAssignment({ scopeMode: "tenant", scopeName: "Whole business", targets: [] }),
        ],
      }),
    );
    const detail = await adapterFor({ getStaffMember }).getStaff(MEMBERSHIP_STAFF_A);
    expect(detail.assignments[0].scope.kind).toBe("tenant");
    expect(detail.assignments[0].scope.targets).toEqual([]);
  });

  it("maps lifecycle, assign and unassign onto the SDK write inputs (idempotency key carried through)", async () => {
    const updateStaffStatus = vi.fn().mockResolvedValue(sdkStaffDetail({ status: "suspended" }));
    const assignStaffRole = vi.fn().mockResolvedValue(sdkStaffDetail());
    const unassignStaffRole = vi.fn().mockResolvedValue(sdkStaffDetail({ assignments: [] }));
    const adapter = adapterFor({ updateStaffStatus, assignStaffRole, unassignStaffRole });

    await adapter.updateMembershipStatus(MEMBERSHIP_STAFF_A, "suspended", "K2");
    expect(updateStaffStatus).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP_STAFF_A,
      status: "suspended",
      idempotencyKey: "K2",
    });

    await adapter.assignRoleScope(
      MEMBERSHIP_STAFF_A,
      { roleId: ROLE_STOCK, scopeId: SCOPE_TENANT },
      "K3",
    );
    expect(assignStaffRole).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP_STAFF_A,
      roleId: ROLE_STOCK,
      accessScopeId: SCOPE_TENANT,
      idempotencyKey: "K3",
    });

    await adapter.unassignRoleScope(MEMBERSHIP_STAFF_A, "assign-1", "K4");
    expect(unassignStaffRole).toHaveBeenCalledWith({
      membershipId: MEMBERSHIP_STAFF_A,
      assignmentId: "assign-1",
      idempotencyKey: "K4",
    });
  });

  it("maps assignable roles from the CANONICAL catalog, surfacing permission keys as the summary", async () => {
    const listAssignableStaffRoles = vi.fn().mockResolvedValue(
      sdkAssignableStaffRolesResponse([
        sdkAssignableStaffRole(),
        sdkAssignableStaffRole({
          roleId: ROLE_STOCK,
          roleName: "Stock Clerk",
          permissionKeys: [],
        }),
      ]),
    );
    const roles = await adapterFor({ listAssignableStaffRoles }).listAssignableRoles();
    expect(listAssignableStaffRoles).toHaveBeenCalledWith({});
    expect(roles).toEqual([
      {
        id: ROLE_MANAGER,
        label: "Branch Manager",
        permissionKeys: ["catalog.read", "orders.read"],
      },
      // A permissionless role still appears; with no keys it carries no permission summary.
      { id: ROLE_STOCK, label: "Stock Clerk" },
    ]);
  });

  it("maps assignable scopes from the CANONICAL catalog, using canonical target names", async () => {
    const listAssignableStaffScopes = vi.fn().mockResolvedValue(
      sdkAssignableStaffScopesResponse([
        sdkAssignableStaffScope(),
        sdkAssignableStaffScope({
          accessScopeId: SCOPE_TENANT,
          scopeName: "Whole business",
          scopeMode: "tenant",
          targets: [],
        }),
      ]),
    );
    const scopes = await adapterFor({ listAssignableStaffScopes }).listAssignableScopes();
    expect(listAssignableStaffScopes).toHaveBeenCalledWith({});
    const branch = scopes.find((scope) => scope.id === SCOPE_BRANCH);
    expect(branch).toEqual({
      id: SCOPE_BRANCH,
      label: "Downtown Branch",
      kind: "branch",
      targets: ["Branch: Downtown"],
    });
    const tenant = scopes.find((scope) => scope.id === SCOPE_TENANT);
    expect(tenant?.kind).toBe("tenant");
    expect(tenant?.targets).toEqual([]);
  });

  it("follows catalog server pagination to completion (bounded), concatenating pages", async () => {
    const listAssignableStaffRoles = vi
      .fn()
      .mockResolvedValueOnce(
        sdkAssignableStaffRolesResponse([sdkAssignableStaffRole()], {
          nextCursor: "p2",
          hasMore: true,
        }),
      )
      .mockResolvedValueOnce(
        sdkAssignableStaffRolesResponse([
          sdkAssignableStaffRole({
            roleId: ROLE_STOCK,
            roleName: "Stock Clerk",
            permissionKeys: [],
          }),
        ]),
      );
    const roles = await adapterFor({ listAssignableStaffRoles }).listAssignableRoles();
    expect(listAssignableStaffRoles).toHaveBeenNthCalledWith(1, {});
    expect(listAssignableStaffRoles).toHaveBeenNthCalledWith(2, { cursor: "p2" });
    expect(roles.map((role) => role.id)).toEqual([ROLE_MANAGER, ROLE_STOCK]);
  });

  it("REGRESSION: a valid role/scope that is on NO existing staff assignment still appears (fresh tenant)", async () => {
    // The canonical catalog — never derivation from other members — is the source. A brand-new tenant
    // whose staff list is empty (or whose members hold none of these) must still see the catalog options.
    // listStaff / getStaffMember are deliberately NOT provided: if the adapter fell back to deriving from
    // assignments this test would throw (undefined is not a function), pinning the workaround as removed.
    const listAssignableStaffRoles = vi.fn().mockResolvedValue(
      sdkAssignableStaffRolesResponse([
        sdkAssignableStaffRole({
          roleId: ROLE_STOCK,
          roleName: "Unused Role",
          permissionKeys: [],
        }),
      ]),
    );
    const listAssignableStaffScopes = vi.fn().mockResolvedValue(
      sdkAssignableStaffScopesResponse([
        sdkAssignableStaffScope({
          accessScopeId: SCOPE_TENANT,
          scopeName: "Unused Scope",
          scopeMode: "tenant",
          targets: [],
        }),
      ]),
    );
    const adapter = adapterFor({ listAssignableStaffRoles, listAssignableStaffScopes });
    expect((await adapter.listAssignableRoles()).map((role) => role.id)).toContain(ROLE_STOCK);
    expect((await adapter.listAssignableScopes()).map((scope) => scope.id)).toContain(SCOPE_TENANT);
  });
});
