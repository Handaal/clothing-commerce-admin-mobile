import { useCallback } from "react";

import type { StaffSummary, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";

import { useI18n } from "../i18n";
import { Body, SelectField, SkeletonRows } from "../ui/components";
import { useAsync } from "../ui/useAsync";

export type StaffMemberClient = Pick<TenantCommerceClient, "listStaff">;

/** Upper bound of pages read for the picker (100 per page) — a store team never comes close. */
const MAX_PAGES = 10;

async function loadActiveStaff(client: StaffMemberClient): Promise<StaffSummary[]> {
  const all: StaffSummary[] = [];
  let cursor: string | undefined;
  for (let page = 0; page < MAX_PAGES; page += 1) {
    const response = await client.listStaff({
      status: "active",
      limit: 100,
      ...(cursor ? { cursor } : {}),
    });
    all.push(...response.items);
    if (!response.pageInfo.hasMore || !response.pageInfo.nextCursor) break;
    cursor = response.pageInfo.nextCursor;
  }
  return all;
}

/**
 * Pick a team member by name for payroll / attendance forms. Lists every ACTIVE member — staff without a
 * sign-in and POS accounts alike — so the manager never has to type an internal membership id.
 */
export function StaffMemberField({
  client,
  selected,
  onSelect,
  testIDPrefix,
}: {
  client: StaffMemberClient;
  selected: string | null;
  onSelect: (membershipId: string) => void;
  testIDPrefix?: string;
}) {
  const { t } = useI18n();
  const load = useCallback(() => loadActiveStaff(client), [client]);
  const { state } = useAsync<StaffSummary[]>(load);

  if (state.status === "loading") return <SkeletonRows rows={1} />;
  if (state.status === "error") return <Body>{t("staffPicker.loadError")}</Body>;

  return (
    <SelectField
      label={t("staffPicker.label")}
      placeholder={t("staffPicker.placeholder")}
      emptyLabel={t("staffPicker.empty")}
      options={state.data.map((member) => ({
        value: member.membershipId,
        label: member.position
          ? `${member.displayName ?? t("staffPicker.unnamed")} · ${member.position}`
          : (member.displayName ?? t("staffPicker.unnamed")),
      }))}
      selected={selected}
      onSelect={onSelect}
      required
      {...(testIDPrefix ? { testIDPrefix } : {})}
    />
  );
}
