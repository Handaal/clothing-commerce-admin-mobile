import { View } from "react-native";

import { useI18n } from "../i18n";
import { Body, InfoRow } from "../ui/components";
import { describePermissions } from "./permissions";

/**
 * What a role lets someone do, in plain language: one row per business area ("Stock — See stock, Receive
 * deliveries"), or a single "Full access" line for a role that holds everything. Display only — the server
 * decides what is actually allowed.
 */
export function RolePermissions({
  permissionKeys,
  testID,
}: {
  permissionKeys: readonly string[];
  testID?: string;
}) {
  const { t } = useI18n();
  const view = describePermissions(permissionKeys);
  if (view.kind === "full") {
    return (
      <View testID={testID}>
        <Body>{t("perm.full")}</Body>
      </View>
    );
  }
  return (
    <View testID={testID}>
      {view.groups.map((group) => (
        <InfoRow
          key={group.area}
          label={t(group.area)}
          value={group.labels.map((label) => t(label)).join(", ")}
        />
      ))}
      {view.other.length > 0 ? (
        <InfoRow label={t("perm.other")} value={view.other.join(", ")} />
      ) : null}
    </View>
  );
}
