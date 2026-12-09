// @vitest-environment jsdom
import type { CustomerDetailResponse, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import { CustomerBalance } from "./CustomerBalance";

vi.mock("expo-crypto", () => ({ randomUUID: () => "mock-uuid" }));

afterEach(cleanup);

const now = "2026-11-28T08:00:00.000Z";
const customerId = "c1c1c1c1-c1c1-4c1c-8c1c-c1c1c1c1c1c1";
const actor = "a1a1a1a1-a1a1-4a1a-8a1a-a1a1a1a1a1a1";

const customer: CustomerDetailResponse = {
  id: customerId,
  name: "Sherif Osama",
  phone: "+201029196012",
  email: null,
  createdAt: now,
  orderCount: 12,
  totalSpentMinor: 400_000,
  lastOrderAt: now,
  currency: "EGP",
  outstandingMinor: 99_900,
};

const reminder = {
  id: "r1r1r1r1-r1r1-4r1r-8r1r-r1r1r1r1r1r1",
  customerId,
  customerName: "Sherif Osama",
  phone: "+201029196012",
  dueDate: "2026-11-25",
  amountMinor: null,
  currency: "EGP",
  note: null,
  leadDays: 0,
  status: "pending" as const,
  isDue: true,
  isOverdue: true,
  outstandingMinor: 99_900,
  lastRemindedAt: null,
  actorMembershipId: actor,
  createdAt: now,
  updatedAt: now,
};

function makeClient() {
  return {
    listCustomerPayments: vi.fn().mockResolvedValue({
      items: [
        {
          id: "p1p1p1p1-p1p1-4p1p-8p1p-p1p1p1p1p1p1",
          customerId,
          currency: "EGP",
          amountMinor: 10_000,
          paidAt: now,
          notes: "first",
          method: null,
          actorMembershipId: actor,
          createdAt: now,
        },
      ],
    }),
    listCustomerReminders: vi.fn().mockResolvedValue({ items: [reminder] }),
    recordCustomerPayment: vi.fn().mockResolvedValue({}),
    createCustomerReminder: vi.fn().mockResolvedValue(reminder),
    updateCustomerReminder: vi.fn().mockResolvedValue(reminder),
    deleteCustomerReminder: vi.fn().mockResolvedValue({ id: reminder.id }),
  };
}

describe("CustomerBalance", () => {
  it("shows the balance, overdue date and payment history", async () => {
    const client = makeClient();
    render(
      <CustomerBalance
        client={client as unknown as TenantCommerceClient}
        customer={customer}
        storeName="Zee"
        onChanged={() => undefined}
      />,
    );
    expect(await screen.findByTestId(`customer-reminder-${reminder.id}`)).toBeTruthy();
    expect(screen.getAllByText("Overdue").length).toBeGreaterThan(0);
    expect(screen.getByText("Method not recorded · first")).toBeTruthy();
  });

  it("records a payment with its method and opens a WhatsApp reminder", async () => {
    const client = makeClient();
    const onChanged = vi.fn();
    const openUrl = vi.fn().mockResolvedValue(undefined);
    let key = 0;
    render(
      <CustomerBalance
        client={client as unknown as TenantCommerceClient}
        customer={customer}
        storeName="Zee"
        onChanged={onChanged}
        openUrl={openUrl}
        generateKey={() => `key-${++key}`}
      />,
    );
    await screen.findByTestId(`customer-reminder-${reminder.id}`);
    fireEvent.click(screen.getByTestId("customer-payment-method-instapay"));
    fireEvent.click(screen.getByTestId("customer-payment-submit"));
    await waitFor(() =>
      expect(client.recordCustomerPayment).toHaveBeenCalledWith(
        expect.objectContaining({ customerId, amountMinor: 99_900, method: "instapay" }),
      ),
    );
    await waitFor(() => expect(onChanged).toHaveBeenCalled());

    fireEvent.click(screen.getByTestId("customer-remind-whatsapp"));
    expect(openUrl.mock.calls[0]?.[0]).toMatch(/^https:\/\/wa\.me\/201029196012\?text=/);
    await waitFor(() =>
      expect(client.updateCustomerReminder).toHaveBeenCalledWith(
        expect.objectContaining({ reminderId: reminder.id, lastRemindedAt: expect.any(String) }),
      ),
    );
  });
});
