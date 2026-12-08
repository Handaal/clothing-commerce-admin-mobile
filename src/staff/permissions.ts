import type { MessageKey } from "../i18n/catalog";

/**
 * Plain-language presentation of the API's permission keys (e.g. "inventory.receive" → Stock: "Receive
 * deliveries") for owners who are not technical. Display only — the server stays authoritative for what a
 * role may do. Keys the app doesn't know yet are still shown (verbatim, under "Other") so nothing a role
 * grants is ever hidden.
 */
interface PermissionArea {
  area: MessageKey;
  actions: ReadonlyArray<readonly [permissionKey: string, label: MessageKey]>;
}

export const PERMISSION_AREAS: readonly PermissionArea[] = [
  {
    area: "perm.area.catalog",
    actions: [
      ["catalog.read", "perm.catalog.read"],
      ["catalog.author", "perm.catalog.author"],
      ["catalog.publish", "perm.catalog.publish"],
    ],
  },
  {
    area: "perm.area.inventory",
    actions: [
      ["inventory.read", "perm.inventory.read"],
      ["inventory.receive", "perm.inventory.receive"],
      ["inventory.adjust", "perm.inventory.adjust"],
      ["inventory.transfer", "perm.inventory.transfer"],
      ["inventory.issue", "perm.inventory.issue"],
    ],
  },
  {
    area: "perm.area.orders",
    actions: [
      ["orders.read", "perm.orders.read"],
      ["orders.create", "perm.orders.create"],
      ["orders.fulfill", "perm.orders.fulfill"],
      ["orders.cancel", "perm.orders.cancel"],
    ],
  },
  {
    area: "perm.area.payments",
    actions: [
      ["payments.capture", "perm.payments.capture"],
      ["payments.refund", "perm.payments.refund"],
    ],
  },
  {
    area: "perm.area.returns",
    actions: [
      ["returns.read", "perm.returns.read"],
      ["returns.create", "perm.returns.create"],
    ],
  },
  {
    area: "perm.area.promotions",
    actions: [
      ["promotions.read", "perm.promotions.read"],
      ["promotions.manage", "perm.promotions.manage"],
    ],
  },
  {
    area: "perm.area.staff",
    actions: [
      ["staff.read", "perm.staff.read"],
      ["staff.manage", "perm.staff.manage"],
    ],
  },
  {
    area: "perm.area.attendance",
    actions: [
      ["attendance.read", "perm.attendance.read"],
      ["attendance.manage", "perm.attendance.manage"],
      ["attendance.record", "perm.attendance.record"],
    ],
  },
  {
    area: "perm.area.settings",
    actions: [
      ["settings.read", "perm.settings.read"],
      ["settings.manage", "perm.settings.manage"],
    ],
  },
  {
    area: "perm.area.suppliers",
    actions: [
      ["suppliers.read", "perm.suppliers.read"],
      ["suppliers.manage", "perm.suppliers.manage"],
    ],
  },
  {
    area: "perm.area.reports",
    actions: [["reports.read", "perm.reports.read"]],
  },
];

const KNOWN_KEYS: ReadonlySet<string> = new Set(
  PERMISSION_AREAS.flatMap((group) => group.actions.map(([key]) => key)),
);

export type PermissionView =
  | { kind: "full" }
  | {
      kind: "grouped";
      groups: Array<{ area: MessageKey; labels: MessageKey[] }>;
      /** Permission keys the app has no label for yet, shown verbatim. */
      other: string[];
    };

/**
 * Group a role's permission keys by business area, in a fixed reading order. A role holding every
 * permission the app knows collapses to "full access" (e.g. the Owner role).
 */
export function describePermissions(keys: readonly string[]): PermissionView {
  const held = new Set(keys);
  if ([...KNOWN_KEYS].every((key) => held.has(key))) return { kind: "full" };
  const groups = PERMISSION_AREAS.flatMap((group) => {
    const labels = group.actions.filter(([key]) => held.has(key)).map(([, label]) => label);
    return labels.length > 0 ? [{ area: group.area, labels }] : [];
  });
  const other = keys.filter((key) => !KNOWN_KEYS.has(key));
  return { kind: "grouped", groups, other: [...new Set(other)] };
}
