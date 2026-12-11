import {
  AccountPasswordSchema,
  ApiHttpError,
  type TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useState } from "react";

import { BiometricLockSetting } from "../auth/AppLock";
import { secureIdempotencyKey } from "../inventory/idempotency";
import { useI18n, type MessageKey } from "../i18n";
import { RecoveryCode } from "../onboarding/RecoveryCode";
import { isPosPinFormat } from "../staff/team-account";
import {
  Body,
  Checkbox,
  FormSection,
  Notice,
  PageHeader,
  PrimaryButton,
  ScrollScreen,
  TextField,
} from "../ui/components";

type Message = { tone: "success" | "danger"; key: MessageKey };

const failure = (error: unknown): Message => {
  const code = error instanceof ApiHttpError ? error.code : undefined;
  return {
    tone: "danger",
    key:
      code === "PASSWORD_INCORRECT"
        ? "account.currentWrong"
        : code === "WEAK_PASSWORD"
          ? "setup.err.password"
          : code === "ACCOUNT_LOCKED"
            ? "signIn.locked"
            : "account.failed",
  };
};

/**
 * The signed-in person's own password and recovery code (both need the current password) and, for people who
 * manage staff, their own till PIN. An owner's PIN can't be reset by a manager, so this is how they replace it.
 */
export function AccountScreen({
  client,
  pinMembershipId = null,
  generateKey = secureIdempotencyKey,
  onBack,
}: {
  client: Pick<TenantCommerceClient, "changePassword" | "createRecoveryCode" | "setPosLoginPin">;
  /** The caller's own membership, when they may change their till PIN here. */
  pinMembershipId?: string | null;
  generateKey?: () => string;
  onBack: () => void;
}) {
  const { t } = useI18n();
  const [current, setCurrent] = useState("");
  const [next, setNext] = useState("");
  const [again, setAgain] = useState("");
  const [show, setShow] = useState(false);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<Message | null>(null);
  const [code, setCode] = useState<string | null>(null);
  const [pin, setPin] = useState("");
  const [pinAgain, setPinAgain] = useState("");

  const run = async (work: () => Promise<Message | null>, needsPassword = true) => {
    if (busy) return;
    if (needsPassword && !current)
      return setMessage({ tone: "danger", key: "account.currentWrong" });
    setBusy(true);
    setMessage(null);
    try {
      setMessage(await work());
    } catch (error) {
      setMessage(failure(error));
    } finally {
      setBusy(false);
    }
  };
  const changePassword = () =>
    run(async () => {
      if (!AccountPasswordSchema.safeParse(next).success)
        return { tone: "danger", key: "setup.err.password" };
      if (next !== again) return { tone: "danger", key: "setup.err.match" };
      await client.changePassword({ currentPassword: current, newPassword: next });
      setCurrent("");
      setNext("");
      setAgain("");
      return { tone: "success", key: "account.passwordSaved" };
    });
  const newCode = () =>
    run(async () => {
      const result = await client.createRecoveryCode({ password: current });
      setCode(result.recoveryCode);
      setCurrent("");
      return null;
    });
  const changePin = (membershipId: string) =>
    run(async () => {
      if (!isPosPinFormat(pin)) return { tone: "danger", key: "setup.err.pin" };
      if (pin !== pinAgain) return { tone: "danger", key: "account.pinMismatch" };
      await client.setPosLoginPin({ membershipId, pin, idempotencyKey: generateKey() });
      setPin("");
      setPinAgain("");
      return { tone: "success", key: "account.pinSaved" };
    }, false);

  return (
    <ScrollScreen>
      <PageHeader title={t("account.title")} icon="account-key-outline" onBack={onBack} />
      {message ? (
        <Notice tone={message.tone} message={t(message.key)} testID="account-message" />
      ) : null}
      <BiometricLockSetting />
      <TextField
        label={t("account.current")}
        value={current}
        onChangeText={setCurrent}
        secure={!show}
        autoCapitalize="none"
        testID="account-current"
        required
      />
      <Checkbox label={t("setup.show")} checked={show} onChange={setShow} />
      <FormSection title={t("account.passwordSection")} icon="lock-outline">
        <TextField
          label={t("signIn.newPassword")}
          value={next}
          onChangeText={setNext}
          hint={t("setup.passwordHint")}
          secure={!show}
          autoCapitalize="none"
          testID="account-new"
        />
        <TextField
          label={t("setup.passwordAgain")}
          value={again}
          onChangeText={setAgain}
          secure={!show}
          autoCapitalize="none"
          testID="account-again"
        />
        <PrimaryButton
          label={t("account.savePassword")}
          disabled={busy}
          onPress={() => void changePassword()}
          testID="account-save"
        />
      </FormSection>
      <FormSection title={t("account.recoverySection")} icon="key-outline">
        <Body>{t("account.recoveryBody")}</Body>
        {code ? <RecoveryCode code={code} /> : null}
        <PrimaryButton
          label={t("account.newCode")}
          variant="secondary"
          disabled={busy}
          onPress={() => void newCode()}
          testID="account-new-code"
        />
      </FormSection>
      {pinMembershipId ? (
        <FormSection title={t("account.pinSection")} icon="dialpad">
          <Body>{t("account.pinBody")}</Body>
          <TextField
            label={t("account.newPin")}
            value={pin}
            onChangeText={setPin}
            numeric
            secure={!show}
            testID="account-pin"
          />
          <TextField
            label={t("account.newPinAgain")}
            value={pinAgain}
            onChangeText={setPinAgain}
            numeric
            secure={!show}
            testID="account-pin-again"
          />
          <PrimaryButton
            label={t("account.savePin")}
            variant="secondary"
            disabled={busy}
            onPress={() => void changePin(pinMembershipId)}
            testID="account-save-pin"
          />
        </FormSection>
      ) : null}
    </ScrollScreen>
  );
}
