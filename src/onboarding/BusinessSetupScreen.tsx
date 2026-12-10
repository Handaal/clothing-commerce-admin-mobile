import {
  AccountPasswordSchema,
  AccountUsernameSchema,
  CreateBusinessRequestSchema,
  type CreateBusinessRequest,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useState } from "react";

import { useI18n, type MessageKey } from "../i18n";
import { secureIdempotencyKey } from "../inventory/idempotency";
import { useSession } from "../session/SessionProvider";
import { isPosPinFormat } from "../staff/team-account";
import {
  Checkbox,
  Disclosure,
  FormSection,
  InfoRow,
  LoadingBlock,
  Notice,
  PrimaryButton,
  ScrollScreen,
  TextButton,
  TextField,
} from "../ui/components";
import { LanguageToggle } from "../ui/LanguageToggle";
import { useMutation } from "../ui/useMutation";
import { MachineCodeRow } from "../licence/Licence";
import { RecoveryCode } from "./RecoveryCode";
import { SetupProgressLine, SetupStage } from "./SetupProgressLine";
import { SETUP_REGION } from "./setup-steps";

type Draft = Required<CreateBusinessRequest> & { passwordAgain: string; pinAgain: string };
type Errors = Partial<Record<keyof Draft, MessageKey>>;

function detailErrors(draft: Draft): Errors {
  const email = CreateBusinessRequestSchema.shape.contactEmail.safeParse(draft.contactEmail.trim());
  return {
    ...(draft.activationKey.trim() ? {} : { activationKey: "setup.required" }),
    ...(draft.businessName.trim() ? {} : { businessName: "setup.required" }),
    ...(email.success ? {} : { contactEmail: "setup.err.email" }),
  };
}

function accountErrors(draft: Draft): Errors {
  const username = draft.username.trim().toLowerCase();
  const goodPassword =
    AccountPasswordSchema.safeParse(draft.password).success &&
    !(username && draft.password.toLowerCase().includes(username));
  return {
    ...(draft.ownerName.trim() ? {} : { ownerName: "setup.required" }),
    ...(AccountUsernameSchema.safeParse(username).success
      ? {}
      : { username: "setup.err.username" }),
    ...(goodPassword ? {} : { password: "setup.err.password" }),
    ...(draft.password === draft.passwordAgain ? {} : { passwordAgain: "setup.err.match" }),
    ...(isPosPinFormat(draft.pin) ? {} : { pin: "setup.err.pin" }),
    ...(draft.pin === draft.pinAgain ? {} : { pinAgain: "setup.err.match" }),
  };
}

const FAILURES: Partial<Record<string, MessageKey>> = {
  INVALID_ACTIVATION_KEY: "setup.err.code",
  BUSINESS_SETUP_COMPLETED: "setup.err.taken",
  INVALID_BUSINESS_SETUP: "setup.err.invalid",
};

/**
 * The first stage, before anyone has an account: business details, then the owner's own sign-in, then the
 * recovery code. `onExists` is called when another device created the business first.
 */
export function BusinessSetupScreen({ onExists }: { onExists: () => void }) {
  const { t, locale } = useI18n();
  const { createBusiness, reload } = useSession();
  const [page, setPage] = useState<"details" | "account">("details");
  const [errors, setErrors] = useState<Errors>({});
  const [show, setShow] = useState(false);
  const [codeSaved, setCodeSaved] = useState(false);
  const [draft, setDraft] = useState<Draft>({
    activationKey: "",
    businessName: "",
    legalName: "",
    contactPhone: "",
    contactEmail: "",
    taxIdentifier: "",
    ...SETUP_REGION,
    locale,
    ownerName: "",
    username: "",
    password: "",
    passwordAgain: "",
    pin: "",
    pinAgain: "",
  });
  const produce = useCallback(
    (input: CreateBusinessRequest, idempotencyKey: string) =>
      createBusiness({ ...input, idempotencyKey }),
    [createBusiness],
  );
  const mutation = useMutation(produce, secureIdempotencyKey);

  const set = (key: keyof Draft) => (value: string) => {
    setDraft((current) => ({ ...current, [key]: value }));
    setErrors((current) => ({ ...current, [key]: undefined }));
  };
  const field = (key: keyof Draft, label: MessageKey) => ({
    label: t(label),
    value: draft[key],
    onChangeText: set(key),
    error: errors[key] ? t(errors[key]) : null,
    testID: `setup-${key}`,
  });
  const next = () => {
    const found = detailErrors(draft);
    setErrors(found);
    if (Object.keys(found).length === 0) setPage("account");
  };
  const submit = () => {
    const found = accountErrors(draft);
    setErrors(found);
    if (Object.keys(found).length > 0) return;
    const request: CreateBusinessRequest & Partial<Draft> = { ...draft };
    delete request.passwordAgain;
    delete request.pinAgain;
    mutation.submit({
      ...request,
      activationKey: draft.activationKey.replace(/\s+/g, ""),
      businessName: draft.businessName.trim(),
      contactEmail: draft.contactEmail.trim(),
      ownerName: draft.ownerName.trim(),
      username: draft.username.trim().toLowerCase(),
      locale,
    });
  };

  const { state } = mutation;
  if (state.status === "success")
    return (
      <ScrollScreen fixedHeader={<SetupProgressLine active="business" done={["business"]} />}>
        <SetupStage
          key="recovery"
          id="business"
          title={t("setup.recoveryTitle")}
          description={t(state.data.recoveryCode ? "setup.recoveryBody" : "setup.recoveryMissing")}
        >
          {state.data.recoveryCode ? (
            <>
              <RecoveryCode code={state.data.recoveryCode} />
              <Checkbox
                label={t("setup.recoverySaved")}
                checked={codeSaved}
                onChange={setCodeSaved}
                testID="setup-code-saved"
              />
            </>
          ) : null}
          <PrimaryButton
            label={t("setup.recoveryContinue")}
            disabled={Boolean(state.data.recoveryCode) && !codeSaved}
            onPress={reload}
            testID="setup-after-code"
          />
        </SetupStage>
      </ScrollScreen>
    );

  const code = state.status === "error" ? state.error.code : undefined;
  // A certain refusal can be corrected. Anything uncertain repeats the same request, so it runs once.
  const correctable = code === "INVALID_ACTIVATION_KEY" || code === "INVALID_BUSINESS_SETUP";
  return (
    <ScrollScreen fixedHeader={<SetupProgressLine active="business" done={[]} />}>
      {state.status === "submitting" ? (
        <SetupStage key="creating" id="business">
          <LoadingBlock variant="page" label={t("setup.creating")} />
        </SetupStage>
      ) : state.status === "error" ? (
        <SetupStage key="failed" id="business">
          <Notice
            tone="danger"
            testID="setup-failed"
            message={t(
              FAILURES[code ?? ""] ??
                (state.error.kind === "validation" ? "setup.err.invalid" : "setup.err.failed"),
            )}
          />
          {code === "BUSINESS_SETUP_COMPLETED" ? (
            <PrimaryButton label={t("setup.goSignIn")} onPress={onExists} />
          ) : (
            <>
              {correctable ? null : (
                <PrimaryButton
                  label={t("setup.retry")}
                  onPress={mutation.retry}
                  testID="setup-retry"
                />
              )}
              {correctable || state.error.kind === "validation" || state.error.status === 503 ? (
                <PrimaryButton
                  label={t("setup.edit")}
                  variant={correctable ? "primary" : "secondary"}
                  testID="setup-edit"
                  onPress={() => {
                    setPage("details");
                    mutation.reset();
                  }}
                />
              ) : null}
            </>
          )}
        </SetupStage>
      ) : page === "details" ? (
        <SetupStage key="details" id="business">
          <FormSection title={t("setup.codeTitle")} icon="key-outline">
            <MachineCodeRow />
            <TextField
              {...field("activationKey", "setup.codeTitle")}
              hint={t("setup.codeHint")}
              autoCapitalize="none"
              multiline
              required
            />
          </FormSection>
          <FormSection title={t("setup.title.business")} icon="storefront-outline">
            <TextField
              {...field("businessName", "setup.businessName")}
              autoCapitalize="words"
              required
            />
            <TextField {...field("contactPhone", "setup.phone")} />
            <Disclosure
              key={errors.contactEmail ? "open" : "closed"}
              label={t("setup.optional")}
              defaultOpen={Boolean(errors.contactEmail)}
              testID="setup-more"
            >
              <TextField {...field("legalName", "setup.legalName")} autoCapitalize="words" />
              <TextField {...field("taxIdentifier", "setup.tax")} autoCapitalize="none" />
              <TextField {...field("contactEmail", "setup.email")} autoCapitalize="none" />
            </Disclosure>
          </FormSection>
          <InfoRow label={t("setup.regionTitle")} value={t("setup.regionValue")} />
          <PrimaryButton label={t("setup.next")} onPress={next} testID="setup-next" />
          <LanguageToggle />
        </SetupStage>
      ) : (
        <SetupStage
          key="account"
          id="business"
          title={t("setup.accountTitle")}
          description={t("setup.accountBody")}
        >
          <FormSection title={t("setup.accountTitle")} icon="account-outline">
            <TextField {...field("ownerName", "setup.ownerName")} autoCapitalize="words" required />
            <TextField
              {...field("username", "setup.username")}
              hint={t("setup.usernameHint")}
              autoCapitalize="none"
              required
            />
          </FormSection>
          <FormSection title={t("signIn.password")} icon="cellphone">
            <TextField
              {...field("password", "setup.password")}
              hint={t("setup.passwordHint")}
              secure={!show}
              autoCapitalize="none"
              required
            />
            <TextField
              {...field("passwordAgain", "setup.passwordAgain")}
              secure={!show}
              autoCapitalize="none"
              required
            />
          </FormSection>
          <FormSection title={t("setup.pin")} icon="cash-register">
            <TextField
              {...field("pin", "setup.pin")}
              hint={t("setup.pinHint")}
              secure={!show}
              numeric
              required
            />
            <TextField {...field("pinAgain", "setup.pinAgain")} secure={!show} numeric required />
          </FormSection>
          <Checkbox label={t("setup.show")} checked={show} onChange={setShow} testID="setup-show" />
          <PrimaryButton
            label={t("setup.create")}
            icon="storefront-outline"
            onPress={submit}
            testID="setup-create"
          />
          <TextButton
            label={t("setup.back")}
            icon="arrow-left"
            onPress={() => setPage("details")}
          />
        </SetupStage>
      )}
    </ScrollScreen>
  );
}
