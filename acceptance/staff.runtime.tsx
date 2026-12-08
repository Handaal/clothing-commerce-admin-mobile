import { createCommerceClient, type TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import {
  cleanup,
  configure,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { useState } from "react";
import { afterEach, beforeAll, expect, it, vi } from "vitest";

import { classifyCommerceError } from "../src/commerce/errors";
import { SessionProvider, useSession } from "../src/session/SessionProvider";
import { resolveStaffAdapter } from "../src/staff/adapter";
import { describeStaffWriteError } from "../src/staff/write-errors";
import { staffCapabilities } from "../src/staff/capabilities";
import { AddStaffFlow } from "../src/staff/AddStaffFlow";
import { StaffDetailScreen } from "../src/staff/StaffDetailScreen";
import { StaffListScreen } from "../src/staff/StaffListScreen";
import { createMemoryTenantStorage } from "../src/tenant/storage";

// Phase 2O staff runtime acceptance. This suite drives the REAL application UI against the REAL merged
// Staff API (SDK 0.11.0, incl. the canonical assignment catalogs). Only the device auth/storage adapters
// are substituted; bootstrap, `/me/context`, the SDK, HTTP transport and server-side authorization are
// all real. The `scripts/test-staff.mjs` orchestration wrapper (API repo) provisions a disposable
// loopback API, a session token, and the staff fixtures the scenarios need — exactly as
// the Phase 2L/2M/2N runtime suites are run. It NEVER targets production. Without that provisioning
// `beforeAll` throws and the suite does not run.
//
// Scenario → required fixture (set the matching env var to enable a fixture-gated scenario):
//   A/F/I/L  — STAFF_TEST_TOKEN is a tenant-wide `staff.manage` admin with at least one existing staff
//              member (so list/detail render).
//   D        — adds a staff member WITHOUT a sign-in through the real Add-Staff form (name + salary, no
//              email — staff never have emails). The old exact-email "link an existing account" scenarios
//              (B/C/E/M/N+G) were retired with that flow.
//   K        — STAFF_TEST_READONLY_TOKEN is a `staff.read`-only membership token (optional).
//   H        — foreign-scope isolation, proven ADMIN-SIDE: the foreign-tenant scope (seeded on tenant
//              …-002) is absent from the canonical scope selector, and a direct assignment of its id via
//              the real adapter seam is refused by the real API with NO mutation. The Admin UI itself
//              never offers the foreign scope, so no production feature is added to force the request.
//   J        — last-admin lockout, proven ADMIN-SIDE: with exactly one tenant-wide staff.manage admin
//              (the base actor) the real UI's removal of its qualifying assignment is refused
//              (LAST_STAFF_ADMIN → the dedicated "Last administrator" error, no mutation); once a SECOND
//              tenant-wide admin is provisioned (STAFF_TEST_SECOND_ADMIN_TOKEN), the same removal succeeds
//              and is proven authoritatively via the second admin's own session.
// `expo-crypto` is a device CSPRNG primitive that needs the native Expo runtime global; under jsdom it
// cannot load. Substitute it with the platform Web Crypto (a device-adapter substitution, exactly like
// the auth/storage mocks below) so idempotency keys are still real, unique v4 UUIDs.
vi.mock("expo-crypto", () => ({ randomUUID: () => globalThis.crypto.randomUUID() }));
vi.mock("../src/auth/session-store", () => ({
  createDeviceSessionStore: () => ({
    read: async () => activeToken,
    write: async () => {},
    clear: async () => {},
  }),
}));
vi.mock("../src/tenant/secure-storage", () => ({
  createSecureTenantStorage: () => createMemoryTenantStorage(),
}));

const tenantId = process.env.STAFF_TEST_TENANT_ID ?? "2a000001-0000-4000-8000-000000000001";
let baseUrl: string;
let managerToken: string;
// The token the mocked session store hands the SDK. Swapped to the read-only token for scenario K.
let activeToken: string;

/** A tenant-scoped SDK client for a specific session token (never the application under test). */
function clientForToken(token: string): TenantCommerceClient {
  return createCommerceClient({
    baseUrl,
    client: { type: "admin-mobile", version: "0.1.0" },
    getToken: () => token,
  }).withTenant(tenantId);
}

/** A tenant-scoped SDK client for out-of-suite fixture verification (never the application under test). */
function fixtureClient(): TenantCommerceClient {
  return clientForToken(managerToken);
}

beforeAll(() => {
  const url = process.env.STAFF_TEST_URL;
  if (!url || !process.env.STAFF_TEST_TOKEN || !/^http:\/\/(127\.0\.0\.1|localhost):/.test(url)) {
    throw new Error(
      "Supply the Phase 2O disposable loopback API (STAFF_TEST_URL), a tenant-wide staff.manage " +
        "session (STAFF_TEST_TOKEN); never target production.",
    );
  }
  baseUrl = url;
  managerToken = process.env.STAFF_TEST_TOKEN;
  activeToken = managerToken;
  process.env.EXPO_PUBLIC_COMMERCE_API_URL = baseUrl;
  configure({ asyncUtilTimeout: 15000 });
});

afterEach(cleanup);

// A minimal in-memory router so the router-agnostic screens are driven exactly as production wires them
// (list → detail, list → new), without pulling in expo-router.
type View = { name: "list" } | { name: "detail"; membershipId: string } | { name: "new" };

// Dedicated non-member identities seeded by phase_2o_staff.setup.sql so the assignment (F) and lifecycle
// (I+L) scenarios each operate on their OWN member — never the last admin, and independent of ordering.
const IDENTITY_ASSIGN = "2a000030-0000-4000-8000-000000000006"; // Frankie Fixture — scenario F
const IDENTITY_LIFECYCLE = "2a000030-0000-4000-8000-000000000007"; // Ingrid Fixture — scenario I+L
const IDENTITY_FOREIGN = "2a000030-0000-4000-8000-000000000008"; // Harold Foreign — scenario H

// Fixed fixture ids for the foreign-scope isolation (H) and last-admin (J) proofs. These are deterministic
// rows seeded by phase_2h_pos_sale.setup.sql / phase_2o_staff.setup.sql, referenced by id only.
const ADMIN_MEMBERSHIP = "2a000012-0000-4000-8000-000000000001"; // base actor, sole tenant-wide admin
const ADMIN_ROLE = "2a000013-0000-4000-8000-000000000001"; // "POS Full" — carries staff.read+staff.manage
const TENANT_SCOPE = "2a000014-0000-4000-8000-000000000001"; // "POS Tenant" — tenant-wide access scope
const TENANT_SCOPE_NAME = "POS Tenant"; // a current-tenant scope that MUST appear in the catalog
const FOREIGN_SCOPE = "2a000014-0000-4000-8000-0000000000f1"; // scope owned by the FOREIGN tenant (…-002)
const FOREIGN_SCOPE_NAME = "Foreign Scope"; // must NEVER appear in this tenant's catalog
const IDENTITY_SECOND_ADMIN = "2a000010-0000-4000-8000-000000000005"; // Blair Backup — scenario J (admin B)

/** Provision a bare membership (no assignment) for an identity via the API, returning its id. */
async function provisionMember(identityId: string): Promise<string> {
  const detail = await fixtureClient().createStaff({
    identityId,
    idempotencyKey: `rt-provision-${identityId}`,
  });
  return detail.membershipId;
}

function StaffApp({ initialView = { name: "list" } as View }: { initialView?: View }) {
  const session = useSession();
  const [view, setView] = useState<View>(initialView);
  if (session.state.phase !== "ready") return <span>{session.state.phase}</span>;
  const { context, tenantId: id } = session.state;
  const adapter = resolveStaffAdapter(session.getTenantClient(id));
  const { canManage } = staffCapabilities(context);

  if (view.name === "new") {
    return (
      <AddStaffFlow
        client={session.getTenantClient(id)}
        onCreated={(membershipId) => setView({ name: "detail", membershipId })}
        onBack={() => setView({ name: "list" })}
      />
    );
  }
  if (view.name === "detail") {
    return (
      <StaffDetailScreen
        adapter={adapter}
        membershipId={view.membershipId}
        canManage={canManage}
        onBack={() => setView({ name: "list" })}
      />
    );
  }
  return (
    <StaffListScreen
      adapter={adapter}
      canManage={canManage}
      onOpenStaff={(membershipId) => setView({ name: "detail", membershipId })}
      onAddStaff={() => setView({ name: "new" })}
      onBack={() => {}}
    />
  );
}

function mount(initialView?: View) {
  render(
    <SessionProvider storage={createMemoryTenantStorage(tenantId)}>
      <StaffApp initialView={initialView} />
    </SessionProvider>,
  );
}

/** The first staff row on the list (there are several real members; open one deterministically). */
async function openFirstStaffRow() {
  const rows = await screen.findAllByTestId(/^staff-row-/);
  fireEvent.click(rows[0]);
}

/** Click the first real option inside a `${prefix}-selector` container (options are `${prefix}-<uuid>`). */
async function clickFirstOption(prefix: string) {
  const container = await screen.findByTestId(`${prefix}-selector`);
  const option = container.querySelector(
    `[data-testid^="${prefix}-"]:not([data-testid$="-selector"]):not([data-testid$="-summary"])`,
  ) as HTMLElement;
  fireEvent.click(option);
}

// SCENARIO A — LIST / DETAIL: an authorized manager sees the list load and can open a member and read
// their roles/scopes/status.
it("A: lists staff and opens a member showing status and role+scope assignments", async () => {
  mount();
  await openFirstStaffRow();
  await screen.findByTestId("staff-detail-status");
  expect(screen.getByTestId("staff-detail-status").textContent).toBeTruthy();
  // Assignments render (either coupled role+scope rows, or the explicit "no assignments" state).
  expect(
    screen.queryByTestId("staff-assignments") ?? screen.queryByTestId("staff-assignments-empty"),
  ).toBeTruthy();
});

// SCENARIO D — ADD STAFF WITHOUT A SIGN-IN. No email anywhere: the manager types a name and a monthly
// salary, the real API creates the member (createStaffWithoutLogin) and stores the salary
// (setCompensation), and the UI lands on the new member's record.
it("D: adds a staff member without a sign-in (no email) with a monthly salary", async () => {
  const name = `Runtime Staff ${Date.now()}`;
  mount();
  fireEvent.click(await screen.findByTestId("add-staff"));
  fireEvent.change(await screen.findByTestId("add-staff-name"), { target: { value: name } });
  fireEvent.change(screen.getByTestId("add-staff-salary"), { target: { value: "5000" } });
  fireEvent.click(screen.getByTestId("add-staff-submit"));
  expect(await screen.findByText(name)).toBeTruthy();

  const found = await fixtureClient().listStaff({ search: name });
  expect(found.items).toHaveLength(1);
  expect(found.items[0].roles).toHaveLength(0);
  const compensation = await fixtureClient().getCompensation(found.items[0].membershipId);
  expect(compensation?.baseSalaryMinor).toBe(500000);
});

// SCENARIO F — ROLE / SCOPE: assign a role+scope (from the canonical catalogs) to a member, see it on
// the detail, then unassign it and see it removed. Operates on its OWN dedicated member so it is never
// the last admin and is independent of other scenarios' ordering.
it("F: assigns a catalog role+scope to a member and then unassigns it, re-reading the server each time", async () => {
  const membershipId = await provisionMember(IDENTITY_ASSIGN);
  mount({ name: "detail", membershipId });
  await screen.findByTestId("staff-add-assignment");
  await clickFirstOption("staff-add-role");
  await clickFirstOption("staff-add-scope");
  fireEvent.click(screen.getByTestId("staff-add-assignment-submit"));
  // The detail re-reads; at least one assignment row is present afterwards.
  await waitFor(() => expect(screen.getByTestId("staff-assignments")).toBeTruthy());
  const [unassign] = await screen.findAllByTestId(/^staff-assignment-unassign-/);
  fireEvent.click(unassign);
  fireEvent.click(unassign); // confirm
  // After unassigning the only assignment, the detail re-reads to the empty-assignments state.
  await waitFor(() => expect(screen.getByTestId("staff-assignments-empty")).toBeTruthy());
});

// SCENARIO I — SUSPEND / REACTIVATE, and L — DEACTIVATED HISTORY. Driven against its OWN dedicated
// member so the seeded admin is never suspended (last-admin protection would refuse that anyway) and it
// does not depend on any other scenario's ordering.
it("I+L: suspends and restores a member, then deactivates it while keeping the record readable", async () => {
  const membershipId = await provisionMember(IDENTITY_LIFECYCLE);
  mount({ name: "detail", membershipId });
  await screen.findByTestId("staff-detail-status");
  // Suspend (reversible) → restore.
  fireEvent.click(await screen.findByTestId("staff-lifecycle-suspended"));
  await waitFor(() =>
    expect(screen.getByTestId("staff-detail-status").textContent).toBe("Suspended"),
  );
  fireEvent.click(await screen.findByTestId("staff-lifecycle-active"));
  await waitFor(() => expect(screen.getByTestId("staff-detail-status").textContent).toBe("Active"));
  // Deactivate (confirm twice) → terminal but still fully readable, no delete.
  fireEvent.click(await screen.findByTestId("staff-lifecycle-deactivated"));
  fireEvent.click(screen.getByTestId("staff-lifecycle-deactivated"));
  await waitFor(() =>
    expect(screen.getByTestId("staff-detail-status").textContent).toBe("Deactivated"),
  );
  expect(screen.getByTestId("staff-lifecycle-terminal")).toBeTruthy();
});

// SCENARIO K — READ-ONLY MANAGER: with a `staff.read`-only session, list + detail are available but no
// Add-Staff / mutation controls are offered. Only runs when a read-only token is provisioned.
it("K: a read-only session sees list + detail but no add/mutation controls", async () => {
  const readonlyToken = process.env.STAFF_TEST_READONLY_TOKEN;
  if (!readonlyToken) return; // read-only membership fixture not provisioned.
  activeToken = readonlyToken;
  try {
    mount();
    expect(await screen.findByTestId("staff-read-only-note")).toBeTruthy();
    expect(screen.queryByTestId("add-staff")).toBeNull();
    fireEvent.click(await screen.findByTestId(/^staff-row-/));
    await screen.findByTestId("staff-detail-status");
    expect(screen.queryByTestId("staff-lifecycle-actions")).toBeNull();
    expect(screen.queryByTestId("staff-add-assignment")).toBeNull();
  } finally {
    activeToken = managerToken;
  }
});

// SCENARIO H — FOREIGN-SCOPE ISOLATION (Admin-side). A scope owned by a DIFFERENT tenant (…-002) must be
// invisible to this tenant's manager: (A) a current-tenant scope appears in the canonical selector; (B) the
// foreign scope does NOT; (C) because it is never offered, the normal UI cannot assign it. We then use the
// real adapter seam (NOT a mock, NOT added production UI) to attempt a direct foreign-scope assignment and
// prove the REAL API refuses it, the Admin maps that refusal to a distinct non-silent error, and NO
// assignment is created.
it("H: the foreign-tenant scope is isolated — absent from the selector, and a direct assign is refused with no mutation", async () => {
  const membershipId = await provisionMember(IDENTITY_FOREIGN);

  // A + B — drive the REAL detail add-assignment picker (fed by the canonical scope catalog).
  mount({ name: "detail", membershipId });
  const scopeSelector = await screen.findByTestId("staff-add-scope-selector");
  // A: a legitimate current-tenant scope is offered.
  expect(within(scopeSelector).getByText(new RegExp(TENANT_SCOPE_NAME))).toBeTruthy();
  // B: the foreign-tenant scope is NOT offered anywhere in the selector.
  expect(within(scopeSelector).queryByText(new RegExp(FOREIGN_SCOPE_NAME))).toBeNull();
  cleanup();

  // C — the foreign scope cannot be selected through the UI (it is not present). Prove the SERVER-side
  // isolation directly via the real adapter, pairing the foreign scope with a KNOWN-delegable role so the
  // only reason for refusal is the foreign scope itself.
  const client = fixtureClient();
  const adapter = resolveStaffAdapter(client);
  if (!adapter) throw new Error("adapter unexpectedly unavailable");
  const roles = await adapter.listAssignableRoles();
  expect(roles.length).toBeGreaterThan(0);
  const delegableRole = roles[0].id;

  let raised = false;
  let described: ReturnType<typeof describeStaffWriteError> | null = null;
  let classifiedStatus: number | undefined;
  try {
    await adapter.assignRoleScope(
      membershipId,
      { roleId: delegableRole, scopeId: FOREIGN_SCOPE },
      `rt-foreign-scope-${membershipId}`,
    );
  } catch (error) {
    raised = true;
    const classified = classifyCommerceError(error);
    classifiedStatus = classified.status;
    described = describeStaffWriteError(classified);
  }
  // The real API rejected it (a definitive server refusal, never a network ambiguity or silent success).
  expect(raised).toBe(true);
  expect(classifiedStatus === 404 || classifiedStatus === 403).toBe(true);
  expect(described).not.toBeNull();
  // The Admin maps it to a distinct, non-retriable, non-silent error — never a fake success.
  expect(["not-found", "cannot-delegate", "denied"]).toContain(described!.category);
  expect(described!.recovery).toBe("none");

  // No mutation occurred: the member still has ZERO assignments.
  const after = await client.getStaffMember(membershipId);
  expect(after.assignments).toHaveLength(0);
});

// SCENARIO J (single admin) — LAST-ADMIN LOCKOUT (Admin-side). The base actor is the tenant's ONLY
// tenant-wide staff.manage administrator. Removing its qualifying Role+Scope assignment through the REAL
// UI must be refused with the dedicated last-admin error, and must NOT mutate the authoritative record.
it("J (single admin): removing the last tenant-wide admin's qualifying assignment is refused, unchanged", async () => {
  mount({ name: "detail", membershipId: ADMIN_MEMBERSHIP });
  await screen.findByTestId("staff-detail-status");
  // The base actor has exactly one (non-protected) assignment: POS Full @ POS Tenant (tenant-wide).
  const before = await fixtureClient().getStaffMember(ADMIN_MEMBERSHIP);
  expect(before.assignments.length).toBeGreaterThanOrEqual(1);

  const [unassign] = await screen.findAllByTestId(/^staff-assignment-unassign-/);
  fireEvent.click(unassign);
  fireEvent.click(unassign); // confirm

  // The dedicated last-admin error is surfaced (distinct heading + message, recovery "none").
  const error = await screen.findByTestId("staff-unassign-error");
  expect(within(error).getByText("Last administrator")).toBeTruthy();
  expect(
    within(error).getByText(
      /final staff administrator and cannot be removed or deactivated\. Assign another administrator first\./,
    ),
  ).toBeTruthy();

  // No mutation: the authoritative record still carries the qualifying assignment(s).
  const after = await fixtureClient().getStaffMember(ADMIN_MEMBERSHIP);
  expect(after.assignments.length).toBe(before.assignments.length);
});

// SCENARIO J (two admins) — the counterpart to the single-admin lockout. Once a SECOND tenant-wide
// staff.manage admin exists, the SAME removal that was refused above must SUCCEED, while the tenant still
// retains a qualifying admin. This MUST be the final scenario in the file: it permanently removes the base
// actor's own tenant-wide authority (the session that drives every other scenario), so its authoritative
// verification is done through the SECOND admin's independent session, not the now-powerless base session.
it("J (two admins): with a second tenant-wide admin, the previously-blocked removal now succeeds and one admin remains", async () => {
  const secondAdminToken = process.env.STAFF_TEST_SECOND_ADMIN_TOKEN;
  if (!secondAdminToken) return; // second-admin session fixture not provisioned.

  // Provision admin B: link the second admin identity and grant it the SAME tenant-wide staff.manage
  // role+scope the base actor holds (an equal permission set is a subset, so the actor may delegate it).
  const created = await fixtureClient().createStaff({
    identityId: IDENTITY_SECOND_ADMIN,
    idempotencyKey: `rt-admin-b-${IDENTITY_SECOND_ADMIN}`,
  });
  const adminB = created.membershipId;
  await fixtureClient().assignStaffRole({
    membershipId: adminB,
    roleId: ADMIN_ROLE,
    accessScopeId: TENANT_SCOPE,
    idempotencyKey: `rt-admin-b-assign-${adminB}`,
  });
  // Admin B is authoritatively a tenant-wide admin now (its own session can read staff).
  const asB = clientForToken(secondAdminToken);
  const bBefore = await asB.getStaffMember(adminB);
  expect(bBefore.assignments.length).toBeGreaterThanOrEqual(1);

  // Repeat the previously-blocked operation against admin A (the base actor) through the REAL UI.
  mount({ name: "detail", membershipId: ADMIN_MEMBERSHIP });
  await screen.findByTestId("staff-detail-status");
  const [unassign] = await screen.findAllByTestId(/^staff-assignment-unassign-/);
  fireEvent.click(unassign);
  fireEvent.click(unassign); // confirm

  // It SUCCEEDS now. Prove it AUTHORITATIVELY via admin B's session (the base actor just removed its own
  // staff.read, so it can no longer read): admin A ends with zero active assignments.
  await waitFor(
    async () => {
      const aAfter = await asB.getStaffMember(ADMIN_MEMBERSHIP);
      expect(aAfter.assignments).toHaveLength(0);
    },
    { timeout: 15000 },
  );
  // Admin B remains effective, and the tenant still has a qualifying tenant-wide staff.manage admin.
  const bAfter = await asB.getStaffMember(adminB);
  expect(bAfter.assignments.length).toBeGreaterThanOrEqual(1);
  const stillListed = await asB.listStaff({ roleId: ADMIN_ROLE });
  expect(stillListed.items.some((row) => row.membershipId === adminB)).toBe(true);
});
