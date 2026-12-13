import {
  orderConfirmationMessage,
  orderDeliveredMessage,
  orderShippedMessage,
  smsLink,
  whatsAppLink,
  type MeContextResponse,
  type MessageLanguage,
  type OrderDetailResponse,
} from "@shifted/clothing-commerce-sdk";

import { formatMoneyMinor } from "../products/display";

export interface ConfirmationLinks {
  /** The message as it will appear (for preview). */
  text: string;
  whatsApp: string | null;
  sms: string | null;
  phone: string;
}

/** The shop's own name, as its receipts and website show it; the brand only when the shop has none. */
export function storeNameFor(context: MeContextResponse | null, brandId: string): string {
  const brand = context?.access.catalog.brands.find((candidate) => candidate.id === brandId);
  return context?.tenant.name || brand?.name || "";
}

/**
 * Click-to-chat message for an online order (SDK wording, EN/AR): the confirmation while it is being
 * prepared, "on its way" once fully shipped (SDK 0.51), nothing once cancelled. Free: WhatsApp or the
 * Messages app opens on this device with the text filled in; staff press send. Null when the order has
 * no usable customer phone.
 */
export function confirmationLinks(
  detail: OrderDetailResponse,
  options: { storeName: string; language: MessageLanguage; storefrontUrl?: string | undefined },
): ConfirmationLinks | null {
  const customer = detail.commerce?.customer;
  const phone = customer?.phone ?? detail.commerce?.delivery?.phone;
  if (!phone) return null;
  // Nothing to confirm on a cancelled order; once it has shipped, "reply Confirm so we can start
  // preparing it" would be wrong, so the customer gets the "on its way" message instead.
  if (detail.header.status === "cancelled") return null;
  const shipped = detail.fulfillmentProgress.status === "fulfilled";

  // Delivered and paid: a thank-you, never another "have the money ready".
  const delivered = shipped && detail.commerce?.payment?.status === "captured";
  const compose = delivered
    ? orderDeliveredMessage
    : shipped
      ? orderShippedMessage
      : orderConfirmationMessage;
  const text = compose({
    storeName: options.storeName || "our store",
    orderReference: detail.header.orderNumber,
    customerName: customer?.name ?? detail.commerce?.delivery?.recipientName ?? null,
    totalLabel: formatMoneyMinor(detail.header.totalMinor, detail.header.currency),
    deliveryCity: detail.commerce?.delivery?.city ?? null,
    courierName: detail.commerce?.shipment?.courierName ?? null,
    trackingNumber: detail.commerce?.shipment?.trackingNumber ?? null,
    trackingUrl: options.storefrontUrl
      ? `${options.storefrontUrl}/track?order=${encodeURIComponent(detail.header.orderNumber)}`
      : null,
    language: options.language,
  });
  const whatsApp = whatsAppLink(phone, text);
  const sms = smsLink(phone, text);
  if (!whatsApp && !sms) return null;
  return { text, whatsApp, sms, phone };
}
