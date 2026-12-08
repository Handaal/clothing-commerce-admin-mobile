/**
 * Typed Staff search state and its mapping to a future server-side query.
 *
 * The eventual Staff API will own search (by display name) and status filtering server-side.
 * This module keeps a small, typed UI state and a pure translation into a request-shaped
 * {@link StaffListQuery}, so the SDK integration is a narrow "call the endpoint with this query" change.
 * It deliberately does NOT filter a client-side dataset — there is no fake production dataset to filter,
 * and real search must round-trip to the server.
 */

import type { MembershipStatus } from "./model";

/** All / active / suspended / deactivated. Staff are added directly, never invited. */
export type StaffStatusFilter = "all" | Exclude<MembershipStatus, "invited">;

export interface StaffSearchState {
  /** Raw text the user typed (matched by the server by display name). */
  term: string;
  status: StaffStatusFilter;
  /** Optional role filter (an adapter-provided role id, or "any"). */
  roleId: string | "any";
}

export const EMPTY_STAFF_SEARCH: StaffSearchState = { term: "", status: "all", roleId: "any" };

/**
 * A request-shaped query. Optional members are OMITTED when not constraining, so the adapter maps it
 * straight onto whatever query params the SDK exposes without translating empty strings. `cursor` is
 * supplied by the paginator, not the UI.
 */
export interface StaffListQuery {
  search?: string;
  status?: MembershipStatus;
  roleId?: string;
  cursor?: string;
}

export function isEmptyStaffSearch(state: StaffSearchState): boolean {
  return state.term.trim() === "" && state.status === "all" && state.roleId === "any";
}

/** Translate UI search state into a server query. Trims the term and drops non-constraining parts. */
export function buildStaffListQuery(state: StaffSearchState, cursor?: string): StaffListQuery {
  const query: StaffListQuery = {};
  const term = state.term.trim();
  if (term !== "") query.search = term;
  if (state.status !== "all") query.status = state.status;
  if (state.roleId !== "any") query.roleId = state.roleId;
  if (cursor) query.cursor = cursor;
  return query;
}
