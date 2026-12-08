import { whatsAppLink } from "@shifted/clothing-commerce-sdk";
import { Linking } from "react-native";

import type { SwipeAction } from "./SwipeRow";

type Translate = (key: "contact.call" | "contact.whatsApp") => string;

/** Call / WhatsApp shortcuts for a phone number. Opening another app is never a data change. */
export function contactActions(
  phone: string | null | undefined,
  t: Translate,
  openUrl: (url: string) => Promise<unknown> = (url) => Linking.openURL(url),
): SwipeAction[] {
  if (!phone) return [];
  const actions: SwipeAction[] = [
    {
      key: "call",
      label: t("contact.call"),
      icon: "phone-outline",
      tone: "brand",
      onPress: () => void openUrl(`tel:${phone.replace(/[^\d+]/g, "")}`).catch(() => undefined),
    },
  ];
  const whatsApp = whatsAppLink(phone, "");
  if (whatsApp) {
    actions.push({
      key: "whatsapp",
      label: t("contact.whatsApp"),
      icon: "whatsapp",
      tone: "success",
      onPress: () => void openUrl(whatsApp).catch(() => undefined),
    });
  }
  return actions;
}
