import {
  buildTranslationFields,
  isTranslationFormDirty,
  TRANSLATION_FIELDS,
  TRANSLATION_HINT,
  translationFormIssue,
  translationToForm,
  type StorefrontTranslationListResponse,
  type TenantCommerceClient,
  type TranslationEntityType,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useState } from "react";

import { useI18n } from "../i18n";
import { secureIdempotencyKey, type IdempotencyKeyFactory } from "../inventory/idempotency";
import { describePromotionWriteError } from "../promotions/write-errors";
import {
  FormSection,
  Notice,
  PrimaryButton,
  SkeletonRows,
  TextField,
  useUnsavedChangesBar,
} from "../ui/components";
import { useToast } from "../ui/Toast";
import { useAsync } from "../ui/useAsync";
import { useMutation } from "../ui/useMutation";

export type ArabicTextClient = Pick<
  TenantCommerceClient,
  "listStorefrontTranslations" | "updateStorefrontTranslation"
>;

/**
 * "Arabic (website)" boxes under an item's name and description (SDK 0.73). The Arabic website shows
 * them in place of the original text; a blank box keeps the original. Saved on its own (its own button),
 * so it never mixes with the item's main save. Fields, labels and limits come from the SDK, shared with
 * the POS. Hidden for roles without catalog.author (the API enforces it too).
 */
export function ArabicTextSection({
  client,
  canManage = true,
  ...rest
}: {
  /** A client without the SDK 0.73 methods (a narrow test fake) shows nothing. */
  client: Partial<ArabicTextClient>;
  entityType: TranslationEntityType;
  entityId: string;
  canManage?: boolean;
  generateIdempotencyKey?: IdempotencyKeyFactory;
}) {
  if (
    !canManage ||
    typeof client.listStorefrontTranslations !== "function" ||
    typeof client.updateStorefrontTranslation !== "function"
  ) {
    return null;
  }
  return <ArabicTextLoader client={client as ArabicTextClient} {...rest} />;
}

function ArabicTextLoader({
  client,
  entityType,
  entityId,
  generateIdempotencyKey = secureIdempotencyKey,
}: {
  client: ArabicTextClient;
  entityType: TranslationEntityType;
  entityId: string;
  generateIdempotencyKey?: IdempotencyKeyFactory;
}) {
  const load = useCallback(
    () => client.listStorefrontTranslations(entityType),
    [client, entityType],
  );
  const { state } = useAsync<StorefrontTranslationListResponse>(load);
  const { t, locale } = useI18n();
  const title = t("arabicText.title");
  if (state.status === "loading") {
    return (
      <FormSection title={title} icon="translate" testID={`arabic-text-${entityType}`}>
        <SkeletonRows rows={2} />
      </FormSection>
    );
  }
  if (state.status === "error") {
    return (
      <FormSection title={title} icon="translate" testID={`arabic-text-${entityType}`}>
        <Notice tone="warning" message={t("arabicText.loadFailed")} />
      </FormSection>
    );
  }
  const saved = state.data.translations.find(
    (row) => entityType === "home" || row.entityId === entityId,
  );
  return (
    <ArabicTextEditor
      // Re-mount when switching items so the boxes never show another item's text.
      key={`${entityType}:${entityId}`}
      client={client}
      entityType={entityType}
      entityId={entityId}
      initial={saved?.fields ?? null}
      hint={TRANSLATION_HINT[locale === "ar" ? "ar" : "en"]}
      generateIdempotencyKey={generateIdempotencyKey}
    />
  );
}

function ArabicTextEditor({
  client,
  entityType,
  entityId,
  initial,
  hint,
  generateIdempotencyKey,
}: {
  client: ArabicTextClient;
  entityType: TranslationEntityType;
  entityId: string;
  initial: Record<string, string> | null;
  hint: string;
  generateIdempotencyKey: IdempotencyKeyFactory;
}) {
  const { t, locale } = useI18n();
  const lang = locale === "ar" ? "ar" : "en";
  const toast = useToast();
  const [saved, setSaved] = useState(() => translationToForm(entityType, initial));
  const [form, setForm] = useState(saved);
  const [issue, setIssue] = useState<{ key: string; max: number } | null>(null);

  const producer = useCallback(
    (fields: Record<string, string | null>, idempotencyKey: string) =>
      client.updateStorefrontTranslation({ entityType, entityId, fields, idempotencyKey }),
    [client, entityType, entityId],
  );
  const mutation = useMutation(producer, generateIdempotencyKey, {
    onSuccess: (result) => {
      const next = translationToForm(entityType, result.translation?.fields ?? null);
      setSaved(next);
      setForm(next);
      toast.success(t("arabicText.saved"));
      mutation.reset();
    },
    onError: (error) => {
      const described = describePromotionWriteError(error);
      toast.error(described.message, { title: described.heading });
      mutation.reset();
    },
  });

  function save() {
    const found = translationFormIssue(entityType, form);
    setIssue(found);
    if (found) return;
    mutation.submit(buildTranslationFields(entityType, form));
  }

  const saving = mutation.state.status === "submitting";
  const dirty = isTranslationFormDirty(entityType, form, saved);
  useUnsavedChangesBar({
    dirty,
    saving,
    message: t("common.unsavedChanges"),
    saveLabel: t("arabicText.save"),
    onSave: save,
  });

  return (
    <FormSection
      title={t("arabicText.title")}
      description={hint}
      icon="translate"
      testID={`arabic-text-${entityType}`}
    >
      {TRANSLATION_FIELDS[entityType].map((def) => (
        <TextField
          key={def.key}
          label={def.label[lang]}
          value={form[def.key] ?? ""}
          onChangeText={(value) => {
            setForm((current) => ({ ...current, [def.key]: value }));
            setIssue(null);
          }}
          multiline={def.multiline}
          error={issue?.key === def.key ? t("arabicText.tooLong", { max: issue.max }) : null}
          testID={`arabic-text-${entityType}-${def.key}`}
        />
      ))}
      <PrimaryButton
        label={saving ? t("arabicText.saving") : t("arabicText.save")}
        icon="content-save-outline"
        disabled={saving || !dirty}
        onPress={save}
        testID={`arabic-text-${entityType}-save`}
      />
    </FormSection>
  );
}
