import type { AssignableStaffRole, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";

/** Same rule as the API and the POS: ASCII digits only, at least 4, NO maximum, never filtered or truncated. */
export const POS_PIN_MIN_LENGTH = 4;
export function isPosPinFormat(value: string): boolean {
  return value.length >= POS_PIN_MIN_LENGTH && /^[0-9]+$/.test(value);
}

export type PosRole = "admin" | "cashier";

/** UI choice from the server catalog. The API independently re-authorizes every assignment. */
export function pickGuidedSetupRole(posRole: PosRole, roles: readonly AssignableStaffRole[]) {
  const selling = [
    "orders.create",
    "orders.fulfill",
    "orders.read",
    "payments.capture",
    "inventory.issue",
  ];
  return (
    [...roles]
      .filter(
        (role) =>
          selling.every((key) => role.permissionKeys.includes(key)) &&
          role.permissionKeys.includes("staff.manage") === (posRole === "admin"),
      )
      .sort(
        (a, b) =>
          a.permissionKeys.length - b.permissionKeys.length || a.roleName.localeCompare(b.roleName),
      )[0] ?? null
  );
}

export interface TeamAccountInput {
  displayName: string;
  username: string;
  pin: string;
  /** Null leaves the person without Admin Mobile access. */
  password: string | null;
  posRole: PosRole;
  roleId: string;
  accessScopeId: string;
  baseSalaryMinor: number;
  currency: string;
}

/**
 * One person = a till sign-in, a salary and, when asked for, an Admin Mobile password. These are separate API
 * writes, so `createdId` (returned through `onCreated`) lets a retry finish the rest without creating twice.
 */
export async function createTeamAccount(
  client: Pick<TenantCommerceClient, "createPosLogin" | "setCompensation" | "setStaffPassword">,
  input: TeamAccountInput,
  options: {
    idempotencyKey: string;
    createdId: string | null;
    onCreated: (membershipId: string) => void;
  },
): Promise<void> {
  let membershipId = options.createdId;
  if (membershipId === null) {
    const created = await client.createPosLogin({
      idempotencyKey: options.idempotencyKey,
      username: input.username,
      pin: input.pin,
      displayName: input.displayName,
      roleId: input.roleId,
      accessScopeId: input.accessScopeId,
      posRole: input.posRole,
      posPermissions: [],
    });
    membershipId = created.membershipId;
    options.onCreated(membershipId);
  }
  await client.setCompensation({
    membershipId,
    baseSalaryMinor: input.baseSalaryMinor,
    overtimeRateMinor: 0,
    normalHours: 0,
    currency: input.currency,
  });
  if (input.password !== null)
    await client.setStaffPassword({ membershipId, password: input.password });
}
