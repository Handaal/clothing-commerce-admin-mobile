import type { MeContextResponse } from "@shifted/clothing-commerce-sdk";

import type { MessageKey } from "../i18n";
import { LOCALES } from "../i18n/locales";
import { translate } from "../i18n/translate";
import { visibleManagementSections } from "../navigation/sections";
import { promotionCapabilities } from "../promotions/capabilities";
import { reportingCapabilities } from "../reporting/capabilities";
import { settingsCapabilities } from "../settings/capabilities";
import type { AppIconName } from "../ui/Icon";

/** A screen or action the search box can jump to ("Go to"). */
export interface SearchDestination {
  id: string;
  labelKey: MessageKey;
  descriptionKey?: MessageKey;
  icon: AppIconName;
  href: string;
}

const REPORTS: readonly { key: string; nameKey: MessageKey; icon: AppIconName }[] = [
  { key: "daily", nameKey: "reportName.daily", icon: "calendar-today" },
  { key: "drawer", nameKey: "reportName.drawer", icon: "cash-register" },
  { key: "sales", nameKey: "reportName.sales", icon: "chart-line" },
  { key: "products", nameKey: "reportName.products", icon: "hanger" },
  { key: "profitability", nameKey: "reportName.profitability", icon: "cash-plus" },
  { key: "inventory", nameKey: "reportName.inventory", icon: "warehouse" },
  { key: "lifecycle", nameKey: "reportName.lifecycle", icon: "timeline-text-outline" },
  { key: "returns", nameKey: "reportName.returns", icon: "keyboard-return" },
  { key: "promotions", nameKey: "reportName.promotions", icon: "ticket-percent-outline" },
  { key: "suppliers", nameKey: "reportName.suppliers", icon: "truck-outline" },
  { key: "expenses", nameKey: "expenses.title", icon: "cash-minus" },
  { key: "activity", nameKey: "activity.title", icon: "history" },
];

/**
 * Every place the account can open: the More-screen sections, each report, the online-store pages and
 * the everyday actions. Visibility follows the same capability guidance as the screens themselves (the
 * service still checks every request).
 */
export function searchDestinations(context: MeContextResponse): SearchDestination[] {
  const list: SearchDestination[] = [];

  for (const section of visibleManagementSections(context)) {
    if (section.id === "dashboard" || !section.route) continue;
    list.push({
      id: `section-${section.id}`,
      labelKey: section.labelKey,
      descriptionKey: section.descriptionKey,
      icon: section.icon,
      href: section.route,
    });
  }

  if (context.access.inventory.write.canReceive && context.access.catalog.canRead) {
    list.push({
      id: "action-receive",
      labelKey: "home.qaReceive",
      descriptionKey: "home.qaReceiveDetail",
      icon: "package-variant-plus",
      href: "/inventory/receive",
    });
  }
  if (promotionCapabilities(context).canManage) {
    list.push({
      id: "action-promotion",
      labelKey: "home.qaPromotion",
      descriptionKey: "home.qaPromotionDetail",
      icon: "ticket-percent-outline",
      href: "/promotions/new",
    });
  }

  if (reportingCapabilities(context).canRead) {
    for (const report of REPORTS) {
      list.push({
        id: `report-${report.key}`,
        labelKey: report.nameKey,
        icon: report.icon,
        href: `/reports/${report.key}`,
      });
    }
  }

  const canCatalog = context.access.catalog.canRead;
  const canOrders = context.access.orders.canRead;
  const store: (SearchDestination & { show: boolean })[] = [
    {
      id: "store-content",
      labelKey: "storefront.contentTitle",
      descriptionKey: "storefront.contentBody",
      icon: "image-outline",
      href: "/storefront-content",
      show: canCatalog,
    },
    {
      id: "store-site-text",
      labelKey: "storefront.siteTextTitle",
      descriptionKey: "storefront.siteTextBody",
      icon: "text-box-outline",
      href: "/storefront-site-text",
      show: canCatalog,
    },
    {
      id: "store-sales",
      labelKey: "storefront.salesTitle",
      descriptionKey: "storefront.salesBody",
      icon: "sale",
      href: "/sales",
      show: promotionCapabilities(context).canRead,
    },
    {
      id: "store-returns",
      labelKey: "storefront.returnRequestsTitle",
      descriptionKey: "storefront.returnRequestsBody",
      icon: "keyboard-return",
      href: "/storefront-returns",
      show: canOrders,
    },
    {
      id: "store-subscribers",
      labelKey: "storefront.subscribersTitle",
      descriptionKey: "storefront.subscribersBody",
      icon: "email-outline",
      href: "/storefront-subscribers",
      show: canOrders,
    },
    {
      id: "store-delivery",
      labelKey: "storefront.deliveryTitle",
      descriptionKey: "storefront.deliveryBody",
      icon: "truck-delivery-outline",
      href: "/storefront-delivery",
      show: settingsCapabilities(context).canRead,
    },
  ];
  for (const { show, ...destination } of store) if (show) list.push(destination);

  list.push({
    id: "account",
    labelKey: "account.title",
    icon: "account-key-outline",
    href: "/account",
  });

  return list;
}

/**
 * Destinations whose name (in English or Arabic, whatever the app language) or description contains
 * the query. Name matches come first, and a name that starts with the query comes before the rest.
 */
export function matchDestinations(
  destinations: readonly SearchDestination[],
  query: string,
  limit = 6,
): SearchDestination[] {
  const text = query.trim().toLowerCase();
  if (!text) return [];
  const scored: { destination: SearchDestination; score: number }[] = [];
  for (const destination of destinations) {
    const labels = LOCALES.map((locale) => translate(locale, destination.labelKey).toLowerCase());
    const descriptions = destination.descriptionKey
      ? LOCALES.map((locale) => translate(locale, destination.descriptionKey!).toLowerCase())
      : [];
    let score = 0;
    if (labels.some((label) => label.startsWith(text))) score = 3;
    else if (labels.some((label) => label.includes(text))) score = 2;
    else if (text.length >= 3 && descriptions.some((d) => d.includes(text))) score = 1;
    if (score > 0) scored.push({ destination, score });
  }
  return scored
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((entry) => entry.destination);
}
