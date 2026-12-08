import { describe, expect, it } from "vitest";

import { ar, en } from "../i18n/catalog";
import { PERMISSION_AREAS, describePermissions } from "./permissions";

const ALL_KEYS = PERMISSION_AREAS.flatMap((group) => group.actions.map(([key]) => key));

describe("describePermissions", () => {
  it("collapses a role holding every permission into full access (e.g. Owner)", () => {
    expect(describePermissions(ALL_KEYS)).toEqual({ kind: "full" });
  });

  it("groups permissions by business area in reading order, not API order", () => {
    const view = describePermissions(["reports.read", "inventory.receive", "catalog.read"]);
    expect(view).toEqual({
      kind: "grouped",
      groups: [
        { area: "perm.area.catalog", labels: ["perm.catalog.read"] },
        { area: "perm.area.inventory", labels: ["perm.inventory.receive"] },
        { area: "perm.area.reports", labels: ["perm.reports.read"] },
      ],
      other: [],
    });
  });

  it("never hides a permission the app has no label for", () => {
    const view = describePermissions(["catalog.read", "pos.sell"]);
    expect(view.kind).toBe("grouped");
    if (view.kind === "grouped") expect(view.other).toEqual(["pos.sell"]);
  });

  it("covers the 28 permissions the API defines today", () => {
    expect(new Set(ALL_KEYS).size).toBe(28);
  });

  it("has plain-language English and Arabic for every area and action", () => {
    for (const group of PERMISSION_AREAS) {
      for (const key of [group.area, ...group.actions.map(([, label]) => label)]) {
        expect(en[key]).toBeTruthy();
        expect(ar[key]).toBeTruthy();
        expect(en[key]).not.toMatch(/\w\.\w/);
      }
    }
  });
});
