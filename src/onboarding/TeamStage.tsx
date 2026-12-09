import {
  AccountPasswordSchema,
  AccountUsernameSchema,
  ApiHttpError,
  type AssignableStaffRole,
  type AssignableStaffScope,
  type ShopSetup,
  type TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useState } from "react";
import { View } from "react-native";

import { parseMoneyInput } from "../attendance/model";
import { useI18n, type MessageKey } from "../i18n";
import { secureIdempotencyKey } from "../inventory/idempotency";
import {
  createTeamAccount,
  isPosPinFormat,
  pickGuidedSetupRole,
  type PosRole,
} from "../staff/team-account";
import {
  Badge,
  Body,
  Checkbox,
  ErrorNotice,
  FormSection,
  InfoRow,
  Notice,
  NumberField,
  PrimaryButton,
  SelectField,
  TextButton,
  TextField,
  Toggle,
} from "../ui/components";
import { spacing } from "../ui/theme";

/** Everyone who can sign in, and a short form to add the next person. Optional beyond the owner. */
export function TeamStage({
  data,
  client,
  onChanged,
  onContinue,
  onFixAccount,
}: {
  data: ShopSetup;
  client: TenantCommerceClient;
  /** Re-reads the setup so the new person and their till access appear in the list. */
  onChanged: () => Promise<void>;
  onContinue: () => void;
  onFixAccount: (membershipId: string) => void;
}) {
  const { t } = useI18n();
  const [adding, setAdding] = useState(false);
  const [added, setAdded] = useState<string | null>(null);
  return (
    <>
      <FormSection title={t("setup.stage.team")} icon="account-group">
        {data.accounts.map((account) => (
          <View key={account.membershipId} style={{ gap: spacing.xs }}>
            <InfoRow
              label={account.displayName}
              value={t(account.isOwner ? "setup.owner" : `setup.role.${account.role}`)}
            />
            {/* Usernames are lowercase; a Badge would show them in capitals. */}
            {account.username ? <Body>{`@${account.username}`}</Body> : null}
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: spacing.sm }}>
              <Badge
                label={t(account.canSignInToTill ? "setup.accountReady" : "setup.accountBlocked")}
                tone={account.canSignInToTill ? "success" : "warning"}
              />
            </View>
            {account.issue ? (
              <>
                <Body>{t(`setup.issue.${account.issue}`)}</Body>
                <TextButton
                  label={t("setup.fixAccount")}
                  onPress={() => onFixAccount(account.membershipId)}
                />
              </>
            ) : null}
          </View>
        ))}
        {!adding ? (
          <TextButton
            label={t("setup.addPerson")}
            icon="account-plus-outline"
            testID="setup-add-person"
            onPress={() => {
              setAdded(null);
              setAdding(true);
            }}
          />
        ) : null}
      </FormSection>
      {added ? <Notice tone="success" message={t("setup.personAdded", { name: added })} /> : null}
      {adding ? (
        <PersonForm
          client={client}
          currency={data.business.defaultCurrency}
          onCancel={() => {
            setAdding(false);
            void onChanged();
          }}
          onAdded={async (name) => {
            await onChanged();
            setAdding(false);
            setAdded(name);
          }}
        />
      ) : (
        <>
          {data.accounts.length === 1 ? <Body>{t("setup.onlyYou")}</Body> : null}
          {!data.teamReady ? <Notice tone="warning" message={t("setup.teamNotReady")} /> : null}
          <PrimaryButton
            label={t("setup.teamContinue")}
            disabled={!data.teamReady}
            onPress={onContinue}
            testID="setup-save"
          />
        </>
      )}
    </>
  );
}

type Field = "name" | "username" | "pin" | "salary" | "password";

function PersonForm({
  client,
  currency,
  onCancel,
  onAdded,
}: {
  client: TenantCommerceClient;
  currency: string;
  onCancel: () => void;
  onAdded: (name: string) => Promise<void>;
}) {
  const { t } = useI18n();
  const [values, setValues] = useState<Record<Field, string>>({
    name: "",
    username: "",
    pin: "",
    salary: "",
    password: "",
  });
  const [posRole, setPosRole] = useState<PosRole>("cashier");
  const [appAccess, setAppAccess] = useState(false);
  const [show, setShow] = useState(false);
  const [errors, setErrors] = useState<Partial<Record<Field, string>>>({});
  const [failure, setFailure] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [key, setKey] = useState(secureIdempotencyKey);
  const [createdId, setCreatedId] = useState<string | null>(null);

  const set = (field: Field) => (value: string) => {
    setValues((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: undefined }));
  };
  const props = (field: Field, label: MessageKey) => ({
    label: t(label),
    value: values[field],
    onChangeText: set(field),
    error: errors[field] ?? null,
    testID: `setup-person-${field}`,
    required: true,
  });

  const access = useCallback(async () => {
    const [roles, scopes] = await Promise.all([
      client.listAssignableStaffRoles(),
      client.listAssignableStaffScopes(),
    ]);
    return {
      role: pickGuidedSetupRole(posRole, roles.items as readonly AssignableStaffRole[]),
      scope: (scopes.items as readonly AssignableStaffScope[]).find(
        (scope) => scope.scopeMode === "tenant",
      ),
    };
  }, [client, posRole]);

  const save = async () => {
    if (busy) return;
    const username = values.username.trim().toLowerCase();
    const salary = parseMoneyInput(values.salary);
    const found: Partial<Record<Field, string>> = {};
    if (!values.name.trim()) found.name = t("setup.required");
    if (!AccountUsernameSchema.safeParse(username).success)
      found.username = t("setup.err.username");
    if (!isPosPinFormat(values.pin)) found.pin = t("setup.err.pin");
    if (!values.salary.trim() || !salary.ok) found.salary = t("setup.err.salary");
    if (
      appAccess &&
      (!AccountPasswordSchema.safeParse(values.password).success ||
        (username && values.password.toLowerCase().includes(username)))
    )
      found.password = t("setup.err.password");
    setErrors(found);
    setFailure(null);
    if (Object.keys(found).length > 0 || !salary.ok) return;
    setBusy(true);
    const name = values.name.trim();
    let madeId = createdId;
    try {
      const { role, scope } = await access();
      if (!role || !scope) {
        setFailure(t("setup.err.person"));
        return;
      }
      await createTeamAccount(
        client,
        {
          displayName: name,
          username,
          pin: values.pin,
          password: appAccess ? values.password : null,
          posRole,
          roleId: role.roleId,
          accessScopeId: scope.accessScopeId,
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
      await onAdded(name);
    } catch (error) {
      const taken = error instanceof ApiHttpError && error.code === "USERNAME_TAKEN";
      // The service answered and created nobody, so corrected details are a new request.
      if (madeId === null && error instanceof ApiHttpError && error.status < 500)
        setKey(secureIdempotencyKey());
      if (taken) setErrors({ username: t("setup.err.usernameTaken") });
      else setFailure(t(madeId ? "setup.err.personPart" : "setup.err.person", { name }));
    } finally {
      setBusy(false);
    }
  };

  return (
    <FormSection title={t("setup.newPerson")} icon="account-plus-outline" testID="setup-person">
      <SelectField
        label={t("setup.personRole")}
        options={(["cashier", "admin"] as const).map((value) => ({
          value,
          label: t(`setup.role.${value}`),
        }))}
        selected={posRole}
        onSelect={(value) => setPosRole(value as PosRole)}
        variant="chips"
        testIDPrefix="setup-person-role"
      />
      <Body>{t(posRole === "admin" ? "setup.role.adminDetail" : "setup.role.cashierDetail")}</Body>
      <TextField {...props("name", "setup.personName")} autoCapitalize="words" />
      <TextField
        {...props("username", "setup.username")}
        hint={t("setup.usernameHint")}
        autoCapitalize="none"
      />
      <TextField {...props("pin", "setup.pin")} hint={t("setup.pinHint")} secure={!show} numeric />
      <NumberField {...props("salary", "setup.salary")} label={t("setup.salary", { currency })} />
      <Toggle
        label={t("setup.appAccess")}
        value={appAccess}
        onValueChange={setAppAccess}
        testID="setup-person-app"
      />
      {appAccess ? (
        <TextField
          {...props("password", "setup.password")}
          hint={t("setup.passwordHint")}
          secure={!show}
          autoCapitalize="none"
        />
      ) : null}
      <Checkbox label={t("setup.show")} checked={show} onChange={setShow} />
      {failure ? <ErrorNotice message={failure} testID="setup-person-failed" /> : null}
      <PrimaryButton
        label={t(busy ? "setup.saving" : "setup.savePerson")}
        disabled={busy}
        onPress={() => void save()}
        testID="setup-person-save"
      />
      {!busy ? <TextButton label={t("setup.cancel")} onPress={onCancel} /> : null}
    </FormSection>
  );
}
