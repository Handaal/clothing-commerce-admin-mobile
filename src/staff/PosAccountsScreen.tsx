import { useCallback, useEffect, useState } from "react";
import { View } from "react-native";

import type {
  AssignableStaffRole,
  AssignableStaffScope,
  PosLoginSummary,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { AccountPasswordSchema, ApiHttpError } from "@shifted/clothing-commerce-sdk";

import { parseMoneyInput } from "../attendance/model";
import { OPERATING_CURRENCY } from "../commerce/currency";
import { useI18n } from "../i18n";
import {
  Badge,
  Body,
  ConfirmButton,
  InfoRow,
  Notice,
  PageHeader,
  PrimaryButton,
  NumberField,
  ScrollScreen,
  SelectField,
  SkeletonRows,
  TextButton,
  TextField,
} from "../ui/components";
import { createTeamAccount, isPosPinFormat, type PosRole } from "./team-account";

/**
 * ADR-045: one account per person. A username and PIN for the tills, and optionally a password for Admin Mobile.
 * Everything goes through the authorized API (tenant-wide `staff.manage`, anti-escalation re-checked on the
 * server). Secrets are sent once for hashing and are never stored, logged or shown again.
 */
export type PosAccountsClient = Pick<
  TenantCommerceClient,
  | "listPosLogins"
  | "createPosLogin"
  | "listAssignableStaffRoles"
  | "listAssignableStaffScopes"
  | "setCompensation"
  | "setStaffPassword"
>;

const USERNAME_PATTERN = /^[a-z0-9][a-z0-9._-]{1,30}$/;

interface Draft {
  displayName: string;
  username: string;
  pin: string;
  posRole: PosRole;
  roleId: string | null;
  scopeId: string | null;
  /** Monthly salary (major units) — every staff member is created with one so payroll includes them. */
  salary: string;
  /** Empty = no Admin Mobile access. */
  password: string;
}
const EMPTY: Draft = {
  displayName: "",
  username: "",
  pin: "",
  posRole: "admin",
  roleId: null,
  scopeId: null,
  salary: "",
  password: "",
};

function newKey(): string {
  return globalThis.crypto?.randomUUID?.() ?? `pos-login-${Date.now()}-${Math.random()}`;
}

export interface PosAccountsScreenProps {
  currency?: string;
  generateIdempotencyKey?: () => string;
  client: PosAccountsClient | null;
  canManage: boolean;
  onBack: () => void;
}

export function PosAccountsScreen({
  client,
  canManage,
  onBack,
  generateIdempotencyKey = newKey,
  currency = OPERATING_CURRENCY,
}: PosAccountsScreenProps) {
  const { t } = useI18n();
  const [items, setItems] = useState<readonly PosLoginSummary[] | null>(null);
  const [roles, setRoles] = useState<readonly AssignableStaffRole[]>([]);
  const [scopes, setScopes] = useState<readonly AssignableStaffScope[]>([]);
  const [loadError, setLoadError] = useState(false);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "success" | "danger"; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  /** Set once the account exists, so a retry only finishes its salary and password. */
  const [createdId, setCreatedId] = useState<string | null>(null);
  const [key, setKey] = useState(generateIdempotencyKey);

  const load = useCallback(async () => {
    if (!client) return;
    setLoadError(false);
    try {
      const [logins, roleList, scopeList] = await Promise.all([
        client.listPosLogins(),
        client.listAssignableStaffRoles(),
        client.listAssignableStaffScopes(),
      ]);
      setItems(logins.items);
      setRoles(roleList.items);
      setScopes(scopeList.items);
    } catch {
      setLoadError(true);
    }
  }, [client]);

  useEffect(() => {
    // eslint-disable-next-line react-hooks/set-state-in-effect -- initial external read (server list)
    void load();
  }, [load]);

  const startCreate = () => {
    const tenantScope = scopes.find((scope) => scope.scopeMode === "tenant") ?? scopes[0] ?? null;
    const posRole: PosRole = (items ?? []).some((item) => item.posRole === "admin")
      ? "cashier"
      : "admin";
    const managerRole =
      roles.find((role) => role.permissionKeys.includes("staff.manage")) ?? roles[0] ?? null;
    setDraft({
      ...EMPTY,
      posRole,
      roleId: managerRole?.roleId ?? null,
      scopeId: tenantScope?.accessScopeId ?? null,
    });
    setKey(generateIdempotencyKey());
    setCreatedId(null);
    setFieldError(null);
    setNotice(null);
  };

  const save = async () => {
    if (!client || !draft || busy) return;
    const username = draft.username.trim().toLowerCase();
    if (draft.displayName.trim() === "") return setFieldError(t("posAccounts.err.name"));
    if (!USERNAME_PATTERN.test(username)) return setFieldError(t("posAccounts.err.username"));
    if (!isPosPinFormat(draft.pin)) return setFieldError(t("posAccounts.err.pin"));
    if (!draft.roleId || !draft.scopeId) return setFieldError(t("posAccounts.err.access"));
    if (draft.salary.trim() === "") return setFieldError(t("addStaff.err.salary"));
    const salary = parseMoneyInput(draft.salary);
    if (!salary.ok) return setFieldError(salary.error);
    const password = draft.password || null;
    if (
      password &&
      (!AccountPasswordSchema.safeParse(password).success ||
        password.toLowerCase().includes(username))
    )
      return setFieldError(t("setup.err.password"));
    setBusy(true);
    setFieldError(null);
    let madeId = createdId;
    try {
      await createTeamAccount(
        client,
        {
          displayName: draft.displayName.trim(),
          username,
          pin: draft.pin,
          password,
          posRole: draft.posRole,
          roleId: draft.roleId,
          accessScopeId: draft.scopeId,
          baseSalaryMinor: salary.amountMinor,
          currency,
        },
        {
          idempotencyKey: key,
          createdId,
          onCreated: (id) => {
            madeId = id;
            setCreatedId(id);
          },
        },
      );
      setDraft(null);
      setNotice({ tone: "success", text: t("posAccounts.created", { username }) });
      await load();
    } catch (error) {
      // The PIN is cleared on any failure and never echoed. Once the account exists it is no longer needed.
      if (madeId === null) setDraft((current) => (current ? { ...current, pin: "" } : current));
      const code = error instanceof ApiHttpError ? error.code : undefined;
      const status = error instanceof ApiHttpError ? error.status : undefined;
      setNotice({
        tone: "danger",
        text:
          madeId !== null
            ? t("setup.err.personPart", { name: draft.displayName.trim() })
            : code === "USERNAME_TAKEN" || status === 409
              ? t("posAccounts.err.taken")
              : status === 403
                ? t("posAccounts.err.denied")
                : status === 400
                  ? t("posAccounts.err.pin")
                  : t("posAccounts.err.save"),
      });
    } finally {
      setBusy(false);
    }
  };

  if (!client) {
    return (
      <ScrollScreen>
        <PageHeader title={t("posAccounts.title")} onBack={onBack} />
        <Notice tone="warning" message={t("posAccounts.unavailable")} />
      </ScrollScreen>
    );
  }

  return (
    <ScrollScreen>
      <PageHeader title={t("posAccounts.title")} icon="account-group" onBack={onBack} />
      {notice ? (
        <Notice tone={notice.tone} message={notice.text} testID="pos-accounts-notice" />
      ) : null}
      {loadError ? (
        <Notice
          tone="danger"
          message={t("posAccounts.loadError")}
          action={<TextButton label={t("posAccounts.retry")} onPress={() => void load()} />}
        />
      ) : items === null ? (
        <SkeletonRows rows={3} />
      ) : items.length === 0 ? (
        <Notice tone="info" message={t("posAccounts.empty")} testID="pos-accounts-empty" />
      ) : (
        <View>
          {items.map((item) => (
            <View key={item.membershipId} testID={`pos-account-${item.username}`}>
              <InfoRow label={item.displayName ?? item.username} value={`@${item.username}`} />
              <Badge
                label={t(
                  item.posRole === "admin" ? "posAccounts.role.admin" : "posAccounts.role.cashier",
                )}
                tone={item.status === "active" ? "success" : "neutral"}
              />
              {item.hasAppPassword ? (
                <Badge label={t("posAccounts.appAccess")} tone="brand" />
              ) : null}
              {canManage ? (
                <AppPasswordEditor
                  client={client}
                  item={item}
                  onSaved={() => {
                    setNotice({ tone: "success", text: t("posAccounts.passwordSaved") });
                    void load();
                  }}
                />
              ) : null}
            </View>
          ))}
        </View>
      )}

      {canManage && draft === null ? (
        <PrimaryButton
          label={t("posAccounts.add")}
          onPress={startCreate}
          testID="pos-accounts-add"
          disabled={items === null}
        />
      ) : null}
      {!canManage ? <Body>{t("posAccounts.readOnly")}</Body> : null}

      {draft ? (
        <View testID="pos-accounts-form">
          <TextField
            label={t("posAccounts.field.name")}
            value={draft.displayName}
            onChangeText={(displayName) => setDraft({ ...draft, displayName })}
            testID="pos-accounts-name"
            required
          />
          <TextField
            label={t("posAccounts.field.username")}
            value={draft.username}
            onChangeText={(username) => setDraft({ ...draft, username })}
            autoCapitalize="none"
            testID="pos-accounts-username"
            required
          />
          <TextField
            label={t("posAccounts.field.pin")}
            value={draft.pin}
            onChangeText={(pin) => setDraft({ ...draft, pin })}
            hint={t("posAccounts.pinRule")}
            secure
            numeric
            testID="pos-accounts-pin"
            required
          />
          <SelectField
            label={t("posAccounts.field.posRole")}
            options={[
              { value: "admin", label: t("posAccounts.role.admin") },
              { value: "cashier", label: t("posAccounts.role.cashier") },
            ]}
            selected={draft.posRole}
            onSelect={(value) =>
              setDraft({
                ...draft,
                posRole: value as PosRole,
              })
            }
            testIDPrefix="pos-accounts-posrole"
          />
          <SelectField
            label={t("posAccounts.field.apiRole")}
            options={roles.map((role) => ({ value: role.roleId, label: role.roleName }))}
            selected={draft.roleId}
            onSelect={(roleId) => setDraft({ ...draft, roleId })}
            testIDPrefix="pos-accounts-role"
          />
          <SelectField
            label={t("posAccounts.field.scope")}
            options={scopes.map((scope) => ({
              value: scope.accessScopeId,
              label: scope.scopeName,
            }))}
            selected={draft.scopeId}
            onSelect={(scopeId) => setDraft({ ...draft, scopeId })}
            testIDPrefix="pos-accounts-scope"
          />
          <NumberField
            label={t("addStaff.salary", { currency })}
            value={draft.salary}
            onChangeText={(salary) => setDraft({ ...draft, salary })}
            testID="pos-accounts-salary"
            required
          />
          <TextField
            label={t("posAccounts.field.password")}
            value={draft.password}
            onChangeText={(value) => setDraft({ ...draft, password: value })}
            hint={t("posAccounts.passwordHint")}
            secure
            autoCapitalize="none"
            testID="pos-accounts-password"
          />
          {fieldError ? (
            <Notice tone="danger" message={fieldError} testID="pos-accounts-error" />
          ) : null}
          <PrimaryButton
            label={busy ? t("posAccounts.saving") : t("posAccounts.create")}
            onPress={() => void save()}
            disabled={busy}
            testID="pos-accounts-save"
          />
          <TextButton label={t("posAccounts.cancel")} onPress={() => setDraft(null)} />
        </View>
      ) : null}
    </ScrollScreen>
  );
}

/** Gives someone a new Admin Mobile password (they forgot it, or never had one), or takes their access away. */
function AppPasswordEditor({
  client,
  item,
  onSaved,
}: {
  client: PosAccountsClient;
  item: PosLoginSummary;
  onSaved: () => void;
}) {
  const { t } = useI18n();
  const [open, setOpen] = useState(false);
  const [password, setPassword] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const save = async (next: string | null) => {
    if (busy) return;
    if (next !== null && !AccountPasswordSchema.safeParse(next).success)
      return setError(t("setup.err.password"));
    setBusy(true);
    setError(null);
    try {
      await client.setStaffPassword({ membershipId: item.membershipId, password: next });
      setOpen(false);
      setPassword("");
      onSaved();
    } catch (cause) {
      const code = cause instanceof ApiHttpError ? cause.code : undefined;
      setError(
        t(
          code === "CURRENT_PASSWORD_REQUIRED"
            ? "posAccounts.ownPassword"
            : code === "WEAK_PASSWORD"
              ? "setup.err.password"
              : code === "OWNER_REQUIRED"
                ? "posAccounts.ownerOnly"
                : code === "ACCOUNT_ESCALATION_DENIED"
                  ? "posAccounts.err.denied"
                  : "account.failed",
        ),
      );
    } finally {
      setBusy(false);
    }
  };
  if (!open)
    return (
      <TextButton
        label={t("posAccounts.setPassword")}
        icon="cellphone-key"
        onPress={() => setOpen(true)}
        testID={`pos-account-password-${item.username}`}
      />
    );
  return (
    <View>
      <TextField
        label={t("posAccounts.field.password")}
        value={password}
        onChangeText={setPassword}
        hint={t("posAccounts.passwordHint")}
        error={error}
        secure
        autoCapitalize="none"
        testID="pos-account-new-password"
      />
      <PrimaryButton
        label={t("posAccounts.setPassword")}
        disabled={busy}
        onPress={() => void save(password)}
        testID="pos-account-save-password"
      />
      {item.hasAppPassword ? (
        <ConfirmButton
          label={t("posAccounts.removePassword")}
          confirmLabel={t("posAccounts.removePassword")}
          onConfirm={() => void save(null)}
          disabled={busy}
        />
      ) : null}
      <TextButton
        label={t("posAccounts.cancel")}
        onPress={() => {
          setOpen(false);
          setPassword("");
          setError(null);
        }}
      />
    </View>
  );
}
