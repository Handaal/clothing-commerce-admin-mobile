// @vitest-environment jsdom
import type { CustomerListResponse } from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MEMBERSHIP_A, TENANT_A, meContext, tenant } from "../test-support/fixtures";
import { createMemoryTenantStorage } from "../tenant/storage";
import { CustomersListScreen, type CustomerView } from "./CustomersListScreen";

const mocks = vi.hoisted(() => ({
  getMyTenants: vi.fn(),
  getContext: vi.fn(),
  listCustomers: vi.fn(),
  listCustomerDues: vi.fn(),
}));

vi.mock("../auth/session-store", () => ({
  createDeviceSessionStore: () => ({
    read: async () => "test-token",
    write: async () => {},
    clear: async () => {},
  }),
}));

vi.mock("../commerce/client", () => ({
  createConfiguredCommerceClient: () => ({
    getMyTenants: mocks.getMyTenants,
    withTenant: (tenantId: string) => ({
      tenantId,
      getContext: mocks.getContext,
      listCustomers: mocks.listCustomers,
      listCustomerDues: mocks.listCustomerDues,
    }),
  }),
}));

vi.mock("../tenant/secure-storage", () => ({
  createSecureTenantStorage: () => createMemoryTenantStorage(),
}));

import { SessionProvider, useSession } from "../session/SessionProvider";

const onOpenCustomer = vi.fn();
const onBack = vi.fn();

const CUSTOMER_A = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";

function customerList(overrides = {}): CustomerListResponse {
  return {
    items: [
      {
        id: CUSTOMER_A,
        name: "Mona Adel",
        phone: "+20 10 1234 5678",
        email: "mona@example.com",
        createdAt: "2026-09-01T10:00:00.000Z",
        orderCount: 4,
        totalSpentMinor: 120000,
        lastOrderAt: "2026-09-20T10:00:00.000Z",
        currency: "USD",
        outstandingMinor: 0,
      },
    ],
    pageInfo: { nextCursor: null, hasMore: false },
    ...overrides,
  };
}

function Harness({ initialView }: { initialView?: CustomerView }) {
  const { state } = useSession();
  if (state.phase !== "ready") return <span data-testid="phase">{state.phase}</span>;
  return (
    <CustomersListScreen
      tenantId={state.tenantId}
      onOpenCustomer={onOpenCustomer}
      onBack={onBack}
      initialView={initialView}
    />
  );
}

function renderScreen(initialView?: CustomerView) {
  return render(
    <SessionProvider storage={createMemoryTenantStorage()}>
      <Harness initialView={initialView} />
    </SessionProvider>,
  );
}

function due(overrides: Record<string, unknown>) {
  return {
    customerId: CUSTOMER_A,
    customerName: "Mona Adel",
    phone: "+20 10 1234 5678",
    currency: "EGP",
    purchasedMinor: 100_000,
    paidMinor: 0,
    outstandingMinor: 100_000,
    lastPaymentAt: null,
    nextDueDate: null,
    isOverdue: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  mocks.getMyTenants.mockResolvedValue([tenant(TENANT_A, "Acme", MEMBERSHIP_A)]);
  mocks.getContext.mockResolvedValue(meContext(TENANT_A));
  mocks.listCustomers.mockResolvedValue(customerList());
  mocks.listCustomerDues.mockResolvedValue({ items: [] });
});

afterEach(() => cleanup());

describe("CustomersListScreen", () => {
  it("lists customers with order count and lifetime spend", async () => {
    renderScreen();
    expect(await screen.findByTestId(`customer-row-${CUSTOMER_A}`)).toBeTruthy();
    expect(screen.getByText("Mona Adel")).toBeTruthy();
    // One summary line: phone · lifetime spend · last order.
    expect(screen.getByTestId(`customer-summary-${CUSTOMER_A}`).textContent).toContain(
      "Spent USD 1,200.00",
    );
  });

  it("opens a customer on press", async () => {
    renderScreen();
    fireEvent.click(await screen.findByTestId(`customer-row-${CUSTOMER_A}`));
    expect(onOpenCustomer).toHaveBeenCalledWith(CUSTOMER_A);
  });

  it("runs a server-backed search", async () => {
    renderScreen();
    await screen.findByTestId(`customer-row-${CUSTOMER_A}`);
    fireEvent.change(screen.getByTestId("customer-search-term"), { target: { value: "mona" } });
    fireEvent.click(screen.getByTestId("customer-search-submit"));
    await waitFor(() => expect(mocks.listCustomers).toHaveBeenCalledWith({ search: "mona" }));
  });

  it("shows an empty state when there are no customers", async () => {
    mocks.listCustomers.mockResolvedValue(customerList({ items: [] }));
    renderScreen();
    expect(await screen.findByTestId("customer-empty")).toBeTruthy();
  });

  it("opens on the Home Owed-to-you balances: overdue first, with the same total", async () => {
    mocks.listCustomerDues.mockResolvedValue({
      items: [
        due({ customerId: "c-big", customerName: "Big", outstandingMinor: 50_000 }),
        due({
          customerId: "c-late",
          customerName: "Late",
          outstandingMinor: 10_000,
          isOverdue: true,
          nextDueDate: "2026-11-01",
        }),
        due({ customerId: "c-paid", customerName: "Paid", outstandingMinor: 0 }),
      ],
    });
    renderScreen("owing");
    await screen.findByTestId("customer-due-row-c-late");
    const rows = screen
      .getAllByTestId(/^customer-due-row-/)
      .map((row) => row.getAttribute("data-testid"));
    expect(rows).toEqual(["customer-due-row-c-late", "customer-due-row-c-big"]);
    expect(screen.getByTestId("customer-dues-summary").textContent).toContain("EGP 600.00");
    expect(mocks.listCustomers).not.toHaveBeenCalled();

    fireEvent.click(screen.getByTestId("customers-view-overdue"));
    await waitFor(() => expect(screen.queryByTestId("customer-due-row-c-big")).toBeNull());
    expect(screen.getByTestId("customer-dues-summary").textContent).toContain("EGP 100.00");

    fireEvent.click(screen.getByTestId("customer-due-row-c-late"));
    expect(onOpenCustomer).toHaveBeenCalledWith("c-late");
  });

  it("says so when nobody is overdue", async () => {
    mocks.listCustomerDues.mockResolvedValue({ items: [due({})] });
    renderScreen("overdue");
    expect(await screen.findByTestId("customer-dues-empty")).toBeTruthy();
  });
});
