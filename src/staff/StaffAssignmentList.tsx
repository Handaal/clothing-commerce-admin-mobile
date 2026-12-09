import { View } from "react-native";

import { useI18n } from "../i18n";
import { Badge, Body, ConfirmButton, Eyebrow, InfoRow, SurfaceRow, Title } from "../ui/components";
import type { StaffAssignment } from "./model";
import { RolePermissions } from "./RolePermissions";
import { accessScopeKindLabel, accessScopeTargetLines } from "./scopes";

export interface StaffAssignmentListProps {
  assignments: StaffAssignment[];
  /** When true, each assignment except Owner offers a confirmed unassign action. */
  canManage: boolean;
  /** Disable controls while a mutation is in flight. */
  busy?: boolean;
  onUnassign?: (assignmentId: string) => void;
}

/**
 * Renders authorization assignments as Role + AccessScope PAIRS — making clear which role applies at
 * which scope, never as two unrelated lists. Each assignment can be unassigned (confirmed) when the
 * caller may manage staff, EXCEPT the Owner role, which is shown as a distinct non-actionable
 * state (the server is authoritative; the UI never offers a control it knows will be refused). The list
 * itself is read-only for a read-only caller.
 */
export function StaffAssignmentList({
  assignments,
  canManage,
  busy = false,
  onUnassign,
}: StaffAssignmentListProps) {
  const { t } = useI18n();
  if (assignments.length === 0) {
    return <Body testID="staff-assignments-empty">{t("staffAssign.empty")}</Body>;
  }

  return (
    <View style={{ gap: 12 }} testID="staff-assignments">
      {assignments.map((assignment) => (
        <SurfaceRow
          key={assignment.assignmentId}
          testID={`staff-assignment-${assignment.assignmentId}`}
        >
          {/* SurfaceRow lays children out in a row; stack this card's content vertically inside it so
              long role names and permission lists wrap within the card instead of running off it. */}
          <View style={{ flex: 1, minWidth: 0, gap: 8 }}>
            <View
              style={{
                flexDirection: "row",
                flexWrap: "wrap",
                justifyContent: "space-between",
                alignItems: "center",
                gap: 8,
              }}
            >
              <View style={{ flexShrink: 1 }}>
                <Title>{assignment.role.label}</Title>
              </View>
              <Badge
                label={accessScopeKindLabel(assignment.scope.kind)}
                testID={`staff-assignment-kind-${assignment.assignmentId}`}
              />
            </View>
            {assignment.role.permissionKeys?.length ? (
              <RolePermissions
                permissionKeys={assignment.role.permissionKeys}
                testID={`staff-assignment-permissions-${assignment.assignmentId}`}
              />
            ) : null}
            <Eyebrow>{t("staffAssign.atScope")}</Eyebrow>
            <InfoRow label={t("staffAssign.scope")} value={assignment.scope.label} />
            {accessScopeTargetLines(assignment.scope).map((line, index) => (
              <Body key={`${assignment.assignmentId}-target-${index}`}>{line}</Body>
            ))}
            {assignment.isProtected ? (
              <Eyebrow testID={`staff-assignment-protected-${assignment.assignmentId}`}>
                {t("staffAssign.protected")}
              </Eyebrow>
            ) : canManage && onUnassign ? (
              <ConfirmButton
                label={t("staffAssign.remove")}
                confirmLabel={t("staffAssign.confirmRemove")}
                disabled={busy}
                testID={`staff-assignment-unassign-${assignment.assignmentId}`}
                onConfirm={() => onUnassign(assignment.assignmentId)}
              />
            ) : null}
          </View>
        </SurfaceRow>
      ))}
    </View>
  );
}
