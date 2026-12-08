import { useRef, useState } from "react";
import { View } from "react-native";

import type {
  AssignableStaffRole,
  AssignableStaffScope,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { ApiHttpError } from "@shifted/clothing-commerce-sdk";

import { parseMoneyInput } from "../attendance/model";
import { OPERATING_CURRENCY } from "../commerce/currency";
import { useI18n } from "../i18n";
import { secureIdempotencyKey, type IdempotencyKeyFactory } from "../inventory/idempotency";
import {
  Body,
  Divider,
  Notice,
  NumberField,
  PageHeader,
  PrimaryButton,
  ScrollScreen,
  SelectField,
  TextField,
} from "../ui/components";
import { useToast } from "../ui/Toast";
import { isPosPinFormat } from "./team-account";
import { StaffUnavailable } from "./StaffUnavailable";

export type AddStaffClient = Pick<
  TenantCommerceClient,
  | "createStaffWithoutLogin"
  | "createPosLogin"
  | "updateStaffProfile"
  | "setCompensation"
  | "listAssignableStaffRoles"
  | "listAssignableStaffScopes"
>;

export interface AddStaffFlowProps {
  client: AddStaffClient | null;
  onCreated: (membershipId: string) => void;
  onBack: () => void;
  generateIdempotencyKey?: IdempotencyKeyFactory;
}

export type StaffKind = "staff" | "pos";
type PosRole = "admin" | "cashier";
const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,30}$/;

/** POS admins get the role that can manage staff; cashiers the narrowest role that grants POS access. */
export function pickRoleFor(
  posRole: PosRole,
  roles: readonly AssignableStaffRole[],
): AssignableStaffRole | null {
  const hasPos = (role: AssignableStaffRole) =>
    role.permissionKeys.some((k) => k.startsWith("pos."));
  const manages = (role: AssignableStaffRole) => role.permissionKeys.includes("staff.manage");
  if (posRole === "admin") return roles.find(manages) ?? roles.find(hasPos) ?? roles[0] ?? null;
  return (
    roles.find((role) => hasPos(role) && !manages(role)) ?? roles.find(hasPos) ?? roles[0] ?? null
  );
}

export function pickTenantScope(
  scopes: readonly AssignableStaffScope[],
): AssignableStaffScope | null {
  return scopes.find((scope) => scope.scopeMode === "tenant") ?? scopes[0] ?? null;
}

/**
 * Add a staff member. There are exactly TWO kinds of staff, and neither has an email:
 *
 * - **Staff (no sign-in)** — `createStaffWithoutLogin`. Exists so the person can be clocked in/out and paid.
 * - **POS sign-in account** — `createPosLogin`: username + numeric PIN on the POS. The API role/scope binding
 *   is chosen automatically from the POS role (admin → staff-managing role, cashier → POS role; tenant scope).
 *
 * Every new member gets a monthly salary in the same pass (`setCompensation`, normal hours 0 = store default)
 * so they appear in payroll immediately. Each step has its own idempotency key and the created membership id
 * is remembered, so a retry after a partial failure finishes the remaining steps without creating a duplicate.
 */
export function AddStaffFlow({
  client,
  onCreated,
  onBack,
  generateIdempotencyKey,
}: AddStaffFlowProps) {
  if (!client) {
    return (
      <ScrollScreen>
        <StaffUnavailable title="Add staff" onBack={onBack} />
      </ScrollScreen>
    );
  }
  return (
    <AddStaffForm
      client={client}
      onCreated={onCreated}
      onBack={onBack}
      generateKey={generateIdempotencyKey ?? secureIdempotencyKey}
    />
  );
}

function AddStaffForm({
  client,
  onCreated,
  onBack,
  generateKey,
}: {
  client: AddStaffClient;
  onCreated: (membershipId: string) => void;
  onBack: () => void;
  generateKey: IdempotencyKeyFactory;
}) {
  const { t } = useI18n();
  const toast = useToast();

  const [kind, setKind] = useState<StaffKind>("staff");
  const [name, setName] = useState("");
  const [position, setPosition] = useState("");
  const [phone, setPhone] = useState("");
  const [username, setUsername] = useState("");
  const [pin, setPin] = useState("");
  const [posRole, setPosRole] = useState<PosRole>("cashier");
  const [salary, setSalary] = useState("");
  const [overtime, setOvertime] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const createKey = useRef<string>(generateKey());
  const profileKey = useRef<string>(generateKey());
  // The created membership id: once set, a retry only finishes the remaining steps (never re-creates).
  const [createdId, setCreatedId] = useState<string | null>(null);
  const created = createdId !== null;

  function changeKind(next: StaffKind) {
    if (created || next === kind) return;
    createKey.current = generateKey();
    setKind(next);
    setError(null);
  }

  async function submit() {
    if (busy) return;
    const displayName = name.trim();
    const user = username.trim().toLowerCase();
    if (displayName === "") return setError(t("addStaff.err.name"));
    if (kind === "pos" && !created) {
      if (!USERNAME_PATTERN.test(user)) return setError(t("posAccounts.err.username"));
      if (!isPosPinFormat(pin)) return setError(t("posAccounts.err.pin"));
    }
    if (salary.trim() === "") return setError(t("addStaff.err.salary"));
    const salaryParsed = parseMoneyInput(salary);
    if (!salaryParsed.ok) return setError(salaryParsed.error);
    const overtimeParsed =
      overtime.trim() === "" ? ({ ok: true, amountMinor: 0 } as const) : parseMoneyInput(overtime);
    if (!overtimeParsed.ok) return setError(overtimeParsed.error);

    setBusy(true);
    setError(null);
    let membershipId = createdId;
    try {
      if (membershipId === null) {
        if (kind === "staff") {
          const member = await client.createStaffWithoutLogin({
            idempotencyKey: createKey.current,
            displayName,
          });
          membershipId = member.membershipId;
        } else {
          const [roles, scopes] = await Promise.all([
            client.listAssignableStaffRoles({ limit: 100 }),
            client.listAssignableStaffScopes({ limit: 100 }),
          ]);
          const role = pickRoleFor(posRole, roles.items);
          const scope = pickTenantScope(scopes.items);
          if (!role || !scope) {
            setError(t("posAccounts.err.access"));
            return;
          }
          const member = await client.createPosLogin({
            idempotencyKey: createKey.current,
            username: user,
            pin,
            displayName,
            roleId: role.roleId,
            accessScopeId: scope.accessScopeId,
            posRole,
            posPermissions: [],
          });
          membershipId = member.membershipId;
          // The PIN has been sent once for server-side hashing; never keep it in memory longer than needed.
          setPin("");
        }
        setCreatedId(membershipId);
      }
      if (position.trim() !== "" || phone.trim() !== "") {
        await client.updateStaffProfile({
          idempotencyKey: profileKey.current,
          membershipId,
          displayName,
          position: position.trim() || null,
          phone: phone.trim() || null,
        });
      }
      await client.setCompensation({
        membershipId,
        baseSalaryMinor: salaryParsed.amountMinor,
        overtimeRateMinor: overtimeParsed.amountMinor,
        normalHours: 0,
        currency: OPERATING_CURRENCY,
      });
      toast.success(t("addStaff.addedBody", { name: displayName }), {
        title: t("addStaff.addedTitle"),
      });
      onCreated(membershipId);
    } catch (caught) {
      const code = caught instanceof ApiHttpError ? caught.code : undefined;
      const status = caught instanceof ApiHttpError ? caught.status : undefined;
      if (membershipId === null) setPin("");
      setError(
        code === "USERNAME_TAKEN" || (status === 409 && kind === "pos" && membershipId === null)
          ? t("posAccounts.err.taken")
          : status === 403
            ? t("posAccounts.err.denied")
            : membershipId !== null
              ? t("addStaff.err.partial")
              : caught instanceof Error
                ? caught.message
                : t("addStaff.err.save"),
      );
    } finally {
      setBusy(false);
    }
  }

  return (
    <ScrollScreen>
      <PageHeader eyebrow={t("staff.eyebrow")} title={t("addStaff.title")} onBack={onBack} />
      <Divider />
      <View style={{ gap: 12 }} testID="add-staff-form">
        <SelectField
          label={t("addStaff.kind")}
          options={[
            { value: "staff", label: t("addStaff.kind.staff") },
            { value: "pos", label: t("addStaff.kind.pos") },
          ]}
          selected={kind}
          onSelect={(value) => changeKind(value as StaffKind)}
          testIDPrefix="add-staff-kind"
        />
        <Body>{kind === "staff" ? t("addStaff.kind.staffHint") : t("addStaff.kind.posHint")}</Body>

        <TextField
          label={t("addStaff.name")}
          value={name}
          onChangeText={setName}
          testID="add-staff-name"
          required
        />

        {kind === "pos" && !created ? (
          <>
            <TextField
              label={t("posAccounts.field.username")}
              value={username}
              onChangeText={setUsername}
              autoCapitalize="none"
              testID="add-staff-username"
              required
            />
            <TextField
              label={t("posAccounts.field.pin")}
              value={pin}
              onChangeText={setPin}
              hint={t("posAccounts.pinRule")}
              secure
              numeric
              testID="add-staff-pin"
              required
            />
            <SelectField
              label={t("posAccounts.field.posRole")}
              options={[
                { value: "cashier", label: t("posAccounts.role.cashier") },
                { value: "admin", label: t("posAccounts.role.admin") },
              ]}
              selected={posRole}
              onSelect={(value) => setPosRole(value as PosRole)}
              testIDPrefix="add-staff-posrole"
            />
          </>
        ) : null}

        <TextField
          label={t("addStaff.position")}
          value={position}
          onChangeText={setPosition}
          testID="add-staff-position"
        />
        <TextField
          label={t("addStaff.phone")}
          value={phone}
          onChangeText={setPhone}
          testID="add-staff-phone"
        />
        <NumberField
          label={t("addStaff.salary", { currency: OPERATING_CURRENCY })}
          value={salary}
          onChangeText={setSalary}
          testID="add-staff-salary"
          required
        />
        <NumberField
          label={t("addStaff.overtime", { currency: OPERATING_CURRENCY })}
          value={overtime}
          onChangeText={setOvertime}
          hint={t("addStaff.overtimeHint")}
          testID="add-staff-overtime"
        />

        {error ? <Notice tone="danger" message={error} testID="add-staff-error" /> : null}

        <PrimaryButton
          label={
            busy ? t("addStaff.submitting") : created ? t("addStaff.finish") : t("addStaff.submit")
          }
          testID="add-staff-submit"
          disabled={busy}
          onPress={() => void submit()}
        />
      </View>
    </ScrollScreen>
  );
}
