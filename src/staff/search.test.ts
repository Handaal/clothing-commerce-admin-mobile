import { describe, expect, it } from "vitest";

import { buildStaffListQuery, EMPTY_STAFF_SEARCH, isEmptyStaffSearch } from "./search";

describe("buildStaffListQuery", () => {
  it("omits every non-constraining part for the empty search", () => {
    expect(buildStaffListQuery(EMPTY_STAFF_SEARCH)).toEqual({});
  });

  it("trims the term and maps status + role into a server query", () => {
    expect(
      buildStaffListQuery({ term: "  layla ", status: "suspended", roleId: "role-1" }),
    ).toEqual({ search: "layla", status: "suspended", roleId: "role-1" });
  });

  it("carries the paginator cursor when supplied", () => {
    expect(buildStaffListQuery(EMPTY_STAFF_SEARCH, "cur-2")).toEqual({ cursor: "cur-2" });
  });

  it("does not emit status/role for the 'all'/'any' selections", () => {
    expect(buildStaffListQuery({ term: "", status: "all", roleId: "any" })).toEqual({});
  });
});

describe("isEmptyStaffSearch", () => {
  it("treats whitespace, all-status and any-role as empty", () => {
    expect(isEmptyStaffSearch({ term: "   ", status: "all", roleId: "any" })).toBe(true);
  });

  it("is non-empty once any facet constrains", () => {
    expect(isEmptyStaffSearch({ term: "x", status: "all", roleId: "any" })).toBe(false);
    expect(isEmptyStaffSearch({ term: "", status: "active", roleId: "any" })).toBe(false);
    expect(isEmptyStaffSearch({ term: "", status: "all", roleId: "r1" })).toBe(false);
  });
});
