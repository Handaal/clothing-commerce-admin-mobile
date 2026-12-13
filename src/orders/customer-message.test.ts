import type { OrderDetailResponse } from "@shifted/clothing-commerce-sdk";
import { describe, expect, it } from "vitest";

import { meContext, TENANT_A } from "../test-support/fixtures";
import { confirmationLinks, storeNameFor } from "./customer-message";

function detail(phone: string | null): OrderDetailResponse {
  return {
    header: {
      id: "d1000000-0000-4000-8000-000000000001",
      orderNumber: "1042",
      channel: "online",
      status: "placed",
      brandId: "e1000000-0000-4000-8000-000000000001",
      branchId: null,
      currency: "EGP",
      totalMinor: 125000,
      placedAt: "2026-11-19T10:00:00.000Z",
    },
    lines: [],
    cancellation: null,
    fulfillmentProgress: { status: "unfulfilled", lines: [] },
    commerce: {
      customerId: "f1000000-0000-4000-8000-000000000001",
      customer: phone ? { name: "Omar Hassan", email: null, phone } : null,
      delivery: null,
      payment: null,
      reservations: [],
    },
  };
}

describe("order confirmation links", () => {
  it("builds WhatsApp and SMS links with the order details and tracking page", () => {
    const links = confirmationLinks(detail("+20 100 123 4567"), {
      storeName: "Zee Store",
      language: "en",
      storefrontUrl: "https://zee.example",
    })!;
    expect(links.text).toContain("Hi Omar,");
    expect(links.text).toContain("#1042");
    expect(links.text).toContain("https://zee.example/track?order=1042");
    expect(links.whatsApp).toMatch(/^https:\/\/wa\.me\/201001234567\?text=/u);
    expect(links.sms).toMatch(/^sms:\+201001234567\?body=/u);
  });

  it("writes Arabic when the app is in Arabic", () => {
    const links = confirmationLinks(detail("+201001234567"), { storeName: "Zee", language: "ar" })!;
    expect(links.text.startsWith("أهلاً Omar،")).toBe(true);
    expect(links.text).not.toContain("/track");
  });

  it("switches to the on-its-way message once shipped, and offers nothing once cancelled", () => {
    const shipped = {
      ...detail("+201001234567"),
      fulfillmentProgress: { status: "fulfilled", lines: [] },
    } as OrderDetailResponse;
    const text = confirmationLinks(shipped, { storeName: "Zee Store", language: "en" })!.text;
    expect(text).toContain("is on its way");
    expect(text).not.toContain("Confirm");
    const base = detail("+201001234567");
    const cancelled = {
      ...base,
      header: { ...base.header, status: "cancelled" },
    } as OrderDetailResponse;
    expect(confirmationLinks(cancelled, { storeName: "Zee", language: "en" })).toBeNull();
  });

  it("thanks a customer whose parcel is delivered and paid, and names the courier before that", () => {
    const shipped = (status: string) =>
      ({
        ...detail("+201001234567"),
        fulfillmentProgress: { status: "fulfilled", lines: [] },
        commerce: {
          ...detail("+201001234567").commerce,
          payment: { status },
          shipment: { courierName: "Bosta", trackingNumber: "BX-77" },
        },
      }) as unknown as OrderDetailResponse;
    const onItsWay = confirmationLinks(shipped("pending"), { storeName: "Zee", language: "en" })!;
    expect(onItsWay.text).toContain("Bosta");
    expect(onItsWay.text).toContain("BX-77");
    const done = confirmationLinks(shipped("captured"), { storeName: "Zee", language: "en" })!;
    expect(done.text).not.toContain("on its way");
    expect(done.text).not.toContain("ready");
  });

  it("offers nothing without a usable phone", () => {
    expect(confirmationLinks(detail(null), { storeName: "Zee", language: "en" })).toBeNull();
  });

  it("names the shop, not one of its brands", () => {
    const context = meContext(TENANT_A);
    expect(storeNameFor(context, "unknown-brand")).toBe(context.tenant.name);
    expect(storeNameFor(null, "x")).toBe("");
  });
});
