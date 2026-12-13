import {
  buildSiteTextDocument,
  defaultSiteTextList,
  hiddenSiteTextBoxes,
  isArabicWebsiteOn,
  isSiteTextSharedKey,
  SITE_TEXT_BOX_GROUP_ID,
  SITE_TEXT_BOXES,
  SITE_TEXT_FIELDS,
  SITE_TEXT_GROUPS,
  siteTextIssueMessage,
  siteTextPlaceholder,
  siteTextToForm,
  validateSiteTextForm,
  type SiteText,
  type SiteTextBoxId,
  type SiteTextFaqItem,
  type SiteTextForm,
  type SiteTextIssues,
  type SiteTextLanguage,
  type SiteTextListKey,
  type SiteTextSection,
  type SiteTextTextKey,
  type StorefrontSiteText,
  type TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";
import { useCallback, useState } from "react";
import { StyleSheet, Text, View } from "react-native";

import { useI18n } from "../i18n";
import { secureIdempotencyKey, type IdempotencyKeyFactory } from "../inventory/idempotency";
import { errorHeading, isRetryable } from "../products/display";
import { describePromotionWriteError } from "../promotions/write-errors";
import {
  FieldError,
  FormSection,
  LoadingBlock,
  Notice,
  PageHeader,
  PrimaryButton,
  ScrollScreen,
  TextButton,
  TextField,
  Toggle,
  UnsavedChangesBar,
} from "../ui/components";
import { RowMenu } from "../ui/RowMenu";
import { radius, spacing, typography } from "../ui/theme";
import { createThemedStyles } from "../ui/useTheme";
import { useToast } from "../ui/Toast";
import { useAsync } from "../ui/useAsync";
import { useMutation } from "../ui/useMutation";
import { PressableScale } from "../ui/PressableScale";

export type SiteTextClient = Pick<
  TenantCommerceClient,
  "getStorefrontSiteText" | "updateStorefrontSiteText"
>;

const GROUP_ICONS: Record<string, React.ComponentProps<typeof FormSection>["icon"]> = {
  identity: "storefront-outline",
  promo: "bullhorn-outline",
  home: "home-outline",
  promises: "shield-check-outline",
  brand: "text-box-outline",
  footer: "page-layout-footer",
  contact: "phone-outline",
  faq: "frequently-asked-questions",
  terms: "file-document-outline",
  shipping: "truck-delivery-outline",
};

/**
 * Site text (SDK 0.52): every piece of website copy outside the catalog and the home hero — promo bar,
 * home section titles, brand note, sign-up box, footer, search title/description, contact details and
 * the FAQ / Terms / Shipping & returns pages. The fields, their limits and their labels come from the
 * SDK (shared with the POS Website desk), so both apps edit exactly the same document. A blank field
 * shows (and keeps) the website's built-in text. Authorized by catalog.author (the API enforces it).
 */
export function SiteTextScreen({
  client,
  canManage,
  onBack,
  generateIdempotencyKey = secureIdempotencyKey,
}: {
  client: SiteTextClient;
  canManage: boolean;
  onBack: () => void;
  generateIdempotencyKey?: IdempotencyKeyFactory;
}) {
  const { t } = useI18n();
  const header = (
    <PageHeader
      eyebrow={t("storefront.title")}
      title={t("siteText.title")}
      icon="format-text"
      onBack={onBack}
    />
  );
  if (!canManage) {
    return (
      <ScrollScreen>
        {header}
        <Notice
          tone="warning"
          title={t("siteText.accessTitle")}
          message={t("siteText.accessBody")}
        />
      </ScrollScreen>
    );
  }
  return (
    <SiteTextLoader
      header={header}
      client={client}
      generateIdempotencyKey={generateIdempotencyKey}
    />
  );
}

/** Loads only once access is known, so a role without catalog access never calls the API. */
function SiteTextLoader({
  header,
  client,
  generateIdempotencyKey,
}: {
  header: React.ReactNode;
  client: SiteTextClient;
  generateIdempotencyKey: IdempotencyKeyFactory;
}) {
  const { t } = useI18n();
  const load = useCallback(() => client.getStorefrontSiteText(), [client]);
  const { state, reload } = useAsync<StorefrontSiteText>(load);

  if (state.status === "loading") {
    return (
      <ScrollScreen>
        {header}
        <LoadingBlock variant="detail" label={t("siteText.loading")} />
      </ScrollScreen>
    );
  }
  if (state.status === "error") {
    return (
      <ScrollScreen>
        {header}
        <Notice
          tone="danger"
          title={errorHeading(state.error.kind)}
          message={state.error.message}
          action={
            isRetryable(state.error.kind) ? (
              <TextButton label={t("common.tryAgain")} icon="refresh" onPress={reload} />
            ) : undefined
          }
        />
      </ScrollScreen>
    );
  }
  return (
    <SiteTextEditor
      header={header}
      initial={state.data.siteText}
      client={client}
      generateIdempotencyKey={generateIdempotencyKey}
    />
  );
}

function SiteTextEditor({
  header,
  initial,
  client,
  generateIdempotencyKey,
}: {
  header: React.ReactNode;
  initial: SiteText;
  client: SiteTextClient;
  generateIdempotencyKey: IdempotencyKeyFactory;
}) {
  const { t, locale } = useI18n();
  const { styles } = useStyles();
  const lang: SiteTextLanguage = locale === "ar" ? "ar" : "en";
  const toast = useToast();
  // SDK 0.73: one form per website language; both are saved together as one document.
  const [saved, setSaved] = useState<Forms>(() => toForms(initial));
  const [forms, setForms] = useState<Forms>(saved);
  const [editing, setEditing] = useState<SiteTextLanguage>("en");
  const [issues, setIssues] = useState<Record<SiteTextLanguage, SiteTextIssues>>({
    en: {},
    ar: {},
  });
  const form = forms[editing];
  const setForm = (update: (current: SiteTextForm) => SiteTextForm) =>
    setForms((current) => ({ ...current, [editing]: update(current[editing]) }));

  const producer = useCallback(
    (siteText: SiteText, idempotencyKey: string) =>
      client.updateStorefrontSiteText({ siteText, idempotencyKey }),
    [client],
  );
  const mutation = useMutation(producer, generateIdempotencyKey, {
    onSuccess: (result) => {
      const next = toForms(result.siteText);
      setSaved(next);
      setForms(next);
      toast.success(t("siteText.savedToast"), { title: t("siteText.savedTitle") });
      mutation.reset();
    },
    onError: (error) => {
      const described = describePromotionWriteError(error);
      toast.error(described.message, { title: described.heading });
    },
  });

  const clearIssue = (key: SiteTextTextKey | SiteTextListKey) =>
    setIssues((current) => ({ ...current, [editing]: { ...current[editing], [key]: undefined } }));
  function setText(key: SiteTextTextKey, value: string) {
    setForm((current) => ({ ...current, texts: { ...current.texts, [key]: value } }));
    clearIssue(key);
  }
  function setList<K extends SiteTextListKey>(key: K, value: SiteTextForm[K]) {
    setForm((current) => ({ ...current, [key]: value }));
    clearIssue(key);
  }

  // SDK 0.77: a promise box is on or off for both website languages.
  function setBoxShown(id: SiteTextBoxId, shown: boolean) {
    setForms((current) => ({
      ...current,
      hiddenBoxes: shown
        ? current.hiddenBoxes.filter((b) => b !== id)
        : [...current.hiddenBoxes, id],
    }));
  }

  function save() {
    const next = { en: validateSiteTextForm(forms.en), ar: validateSiteTextForm(forms.ar) };
    setIssues(next);
    const bad = (["en", "ar"] as const).find((l) => Object.values(next[l]).some(Boolean));
    if (bad) {
      setEditing(bad);
      toast.error(t("common.fixHighlightedSave"));
      return;
    }
    mutation.submit(toDocument(forms));
  }

  const saving = mutation.state.status === "submitting";
  const dirty = JSON.stringify(toDocument(forms)) !== JSON.stringify(toDocument(saved));
  const issueText = (key: SiteTextTextKey | SiteTextListKey) => {
    const issue = issues[editing][key];
    return issue ? siteTextIssueMessage(issue, lang) : null;
  };
  const placeholder = (key: SiteTextTextKey) =>
    editing === "ar"
      ? siteTextPlaceholder(key, forms.ar, forms.en)
      : siteTextPlaceholder(key, form);

  const renderField = (key: SiteTextTextKey | SiteTextListKey) => {
    const def = SITE_TEXT_FIELDS[key];
    // Email, WhatsApp and the link are the same on both websites: English tab only.
    if (editing === "ar" && isSiteTextSharedKey(key)) return null;
    if (def.kind === "messages" || def.kind === "faq" || def.kind === "sections") {
      const listKey = key as SiteTextListKey;
      return (
        <ListField
          key={key}
          fieldKey={listKey}
          label={def.label[lang]}
          hint={def.hint?.[lang]}
          value={form[listKey]}
          language={editing}
          onChange={(value) => setList(listKey, value as never)}
          error={issueText(listKey)}
        />
      );
    }
    const textKey = key as SiteTextTextKey;
    return (
      <TextField
        key={key}
        label={def.label[lang]}
        value={form.texts[textKey]}
        onChangeText={(value) => setText(textKey, value)}
        placeholder={placeholder(textKey) || undefined}
        // A long built-in default would be cut off in a one-line box; let it wrap instead.
        multiline={
          def.kind === "multiline" ||
          (def.kind === undefined || def.kind === "text"
            ? (placeholder(textKey)?.length ?? 0) > 32
            : false)
        }
        numeric={def.kind === "phone"}
        autoCapitalize={def.kind === "email" || def.kind === "link" ? "none" : undefined}
        hint={def.hint?.[lang]}
        error={issueText(textKey)}
        testID={editing === "ar" ? `site-text-ar-${key}` : `site-text-${key}`}
      />
    );
  };

  return (
    <ScrollScreen
      persistentAction={
        dirty ? (
          <UnsavedChangesBar
            testID="site-text-unsaved-bar"
            message={t("siteText.unsaved")}
            saveLabel={saving ? t("siteText.saving") : t("siteText.save")}
            saving={saving}
            onSave={save}
          />
        ) : undefined
      }
    >
      {header}
      {/* Languages card: the shopper-facing Arabic switch (SDK 0.75, off = English only) and which
          website's text is being edited below. */}
      <FormSection
        title={t("siteText.languagesTitle")}
        description={t("siteText.intro")}
        icon="translate"
        testID="site-text-languages"
      >
        <View style={styles.switchRow}>
          <Toggle
            value={forms.arabicWebsite}
            onValueChange={(arabicWebsite) =>
              setForms((current) => ({ ...current, arabicWebsite }))
            }
            label={t("siteText.arabicWebsiteToggle")}
            description={t(
              forms.arabicWebsite ? "siteText.arabicWebsiteOn" : "siteText.arabicWebsiteOff",
            )}
            testID="site-text-arabic-website"
          />
        </View>
        <View style={styles.editing}>
          <Text style={styles.editingLabel}>{t("siteText.editingLabel")}</Text>
          <View style={styles.segmented} accessibilityRole="radiogroup">
            {(["en", "ar"] as const).map((l) => {
              const active = editing === l;
              return (
                <PressableScale
                  key={l}
                  testID={`site-text-language-${l}`}
                  accessibilityRole="radio"
                  accessibilityState={{ checked: active }}
                  onPress={() => setEditing(l)}
                  style={({ pressed }) => [
                    styles.segment,
                    active && styles.segmentActive,
                    pressed && !active && styles.segmentPressed,
                  ]}
                >
                  <Text
                    numberOfLines={1}
                    style={[
                      styles.segmentText,
                      styles.segmentLabel,
                      active && styles.segmentTextActive,
                    ]}
                  >
                    {t(l === "en" ? "siteText.editEnglish" : "siteText.editArabic")}
                  </Text>
                  {l === "ar" && !forms.arabicWebsite ? (
                    <View style={styles.badge}>
                      <Text style={styles.badgeText}>{t("siteText.arabicHidden")}</Text>
                    </View>
                  ) : null}
                </PressableScale>
              );
            })}
          </View>
        </View>
        {editing === "ar" ? (
          <View style={styles.note}>
            <Text style={styles.noteText}>{t("siteText.arabicIntro")}</Text>
          </View>
        ) : null}
      </FormSection>

      {SITE_TEXT_GROUPS.map((group) => (
        <FormSection
          key={group.id}
          title={group.label[lang]}
          description={group.id === SITE_TEXT_BOX_GROUP_ID ? t("siteText.boxesIntro") : undefined}
          icon={GROUP_ICONS[group.id]}
          testID={`site-text-group-${group.id}`}
        >
          {group.id === SITE_TEXT_BOX_GROUP_ID
            ? SITE_TEXT_BOXES.map((box) => {
                const shown = !forms.hiddenBoxes.includes(box.id);
                return (
                  <View key={box.id} style={styles.item} testID={`site-text-box-${box.id}`}>
                    <Toggle
                      value={shown}
                      onValueChange={(value) => setBoxShown(box.id, value)}
                      label={box.label[lang]}
                      description={t(shown ? "siteText.boxShown" : "siteText.boxHidden")}
                      testID={`site-text-box-${box.id}-shown`}
                    />
                    {box.fields.map(renderField)}
                  </View>
                );
              })
            : group.fields.map(renderField)}
        </FormSection>
      ))}

      <PrimaryButton
        label={saving ? t("siteText.saving") : t("siteText.save")}
        icon="content-save-outline"
        disabled={saving || !dirty}
        testID="site-text-save"
        onPress={save}
      />
      {dirty ? <Text style={plain.unsaved}>{t("siteText.unsaved")}</Text> : null}
    </ScrollScreen>
  );
}

interface Forms {
  en: SiteTextForm;
  ar: SiteTextForm;
  arabicWebsite: boolean;
  hiddenBoxes: SiteTextBoxId[];
}
const toForms = (document: SiteText): Forms => ({
  en: siteTextToForm(document),
  ar: siteTextToForm(document, "ar"),
  arabicWebsite: isArabicWebsiteOn(document),
  hiddenBoxes: hiddenSiteTextBoxes(document),
});
const toDocument = (forms: Forms): SiteText =>
  buildSiteTextDocument(forms.en, forms.ar, forms.arabicWebsite, forms.hiddenBoxes);

type ListValue = string[] | SiteTextFaqItem[] | SiteTextSection[] | null;

/** A list field: "built-in" until the owner chooses to customize; then add / edit / reorder / remove. */
function ListField({
  fieldKey,
  label,
  hint,
  value,
  language,
  onChange,
  error,
}: {
  fieldKey: SiteTextListKey;
  label: string;
  hint?: string | undefined;
  value: ListValue;
  language: SiteTextLanguage;
  onChange: (value: ListValue) => void;
  error: string | null;
}) {
  const { t } = useI18n();
  const { styles } = useStyles();
  const kind = SITE_TEXT_FIELDS[fieldKey].kind;
  const max = SITE_TEXT_FIELDS[fieldKey].max;

  if (value === null) {
    return (
      <View style={styles.list} testID={`site-text-${fieldKey}`}>
        <Text style={styles.listLabel}>{label}</Text>
        <Text style={styles.listHint}>{t("siteText.usingBuiltIn")}</Text>
        {hint ? <Text style={styles.listHint}>{hint}</Text> : null}
        <TextButton
          label={t("siteText.customize")}
          icon="pencil-outline"
          testID={`site-text-${fieldKey}-customize`}
          onPress={() => onChange(defaultSiteTextList(fieldKey, language) as ListValue)}
        />
      </View>
    );
  }

  const items = value as unknown[];
  const replace = (index: number, item: unknown) =>
    onChange(items.map((current, i) => (i === index ? item : current)) as ListValue);
  const move = (index: number, delta: number) => {
    const next = [...items];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    onChange(next as ListValue);
  };
  const remove = (index: number) => onChange(items.filter((_, i) => i !== index) as ListValue);
  const add = () =>
    onChange([
      ...items,
      kind === "messages"
        ? ""
        : kind === "faq"
          ? { question: "", answer: "" }
          : { heading: "", body: "" },
    ] as ListValue);

  return (
    <View style={styles.list} testID={`site-text-${fieldKey}`}>
      <Text style={styles.listLabel}>{label}</Text>
      {hint ? <Text style={styles.listHint}>{hint}</Text> : null}
      {items.length === 0 ? (
        <Text style={styles.listHint}>
          {kind === "messages" ? t("siteText.emptyPromo") : t("siteText.emptyList")}
        </Text>
      ) : null}
      {items.map((item, index) => (
        <View key={index} style={styles.item} testID={`site-text-${fieldKey}-item-${index}`}>
          {kind === "messages" ? (
            <TextField
              label={t("siteText.message", { n: index + 1 })}
              value={item as string}
              onChangeText={(v) => replace(index, v)}
              testID={`site-text-${fieldKey}-${index}`}
            />
          ) : kind === "faq" ? (
            <>
              <TextField
                label={t("siteText.question", { n: index + 1 })}
                value={(item as SiteTextFaqItem).question}
                onChangeText={(v) => replace(index, { ...(item as SiteTextFaqItem), question: v })}
                testID={`site-text-${fieldKey}-${index}-a`}
              />
              <TextField
                label={t("siteText.answer")}
                value={(item as SiteTextFaqItem).answer}
                onChangeText={(v) => replace(index, { ...(item as SiteTextFaqItem), answer: v })}
                multiline
                testID={`site-text-${fieldKey}-${index}-b`}
              />
            </>
          ) : (
            <>
              <TextField
                label={t("siteText.heading", { n: index + 1 })}
                value={(item as SiteTextSection).heading}
                onChangeText={(v) => replace(index, { ...(item as SiteTextSection), heading: v })}
                testID={`site-text-${fieldKey}-${index}-a`}
              />
              <TextField
                label={t("siteText.body")}
                value={(item as SiteTextSection).body}
                onChangeText={(v) => replace(index, { ...(item as SiteTextSection), body: v })}
                multiline
                testID={`site-text-${fieldKey}-${index}-b`}
              />
            </>
          )}
          <View style={[styles.itemActions, { justifyContent: "flex-end" }]}>
            <RowMenu
              testID={`site-text-${fieldKey}-${index}-menu`}
              items={[
                {
                  key: "up",
                  label: t("siteText.moveUp"),
                  icon: "arrow-up",
                  onPress: () => move(index, -1),
                  testID: `site-text-${fieldKey}-${index}-up`,
                },
                {
                  key: "down",
                  label: t("siteText.moveDown"),
                  icon: "arrow-down",
                  onPress: () => move(index, 1),
                  testID: `site-text-${fieldKey}-${index}-down`,
                },
                {
                  key: "remove",
                  label: t("siteText.remove"),
                  icon: "trash-can-outline",
                  danger: true,
                  onPress: () => remove(index),
                  testID: `site-text-${fieldKey}-${index}-remove`,
                },
              ]}
            />
          </View>
        </View>
      ))}
      <FieldError message={error} testID={`site-text-${fieldKey}-error`} />
      <View style={styles.itemActions}>
        {items.length < max ? (
          <TextButton
            variant="outline"
            label={t("siteText.add")}
            icon="plus"
            onPress={add}
            testID={`site-text-${fieldKey}-add`}
          />
        ) : null}
        <TextButton
          variant="outline"
          label={t("siteText.useBuiltIn")}
          icon="restore"
          onPress={() => onChange(null)}
          testID={`site-text-${fieldKey}-reset`}
        />
      </View>
    </View>
  );
}

const plain = StyleSheet.create({
  unsaved: { ...typography.caption, textAlign: "center", marginTop: spacing.sm, opacity: 0.7 },
});

const useStyles = createThemedStyles((colors) => {
  const styles = StyleSheet.create({
    list: { gap: spacing.sm, paddingVertical: spacing.sm },
    listLabel: { ...typography.label, color: colors.ink },
    listHint: { ...typography.caption, color: colors.inkMuted },
    item: {
      gap: spacing.xs,
      padding: spacing.md,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
    },
    itemActions: { flexDirection: "row", flexWrap: "wrap", gap: spacing.sm },
    // Website languages card
    switchRow: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    editing: { gap: spacing.xs },
    editingLabel: { ...typography.caption, color: colors.inkMuted, fontWeight: "700" },
    segmented: {
      flexDirection: "row",
      gap: 2,
      padding: 3,
      borderRadius: radius.md,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.border,
      backgroundColor: colors.surfaceMuted,
    },
    segment: {
      flexGrow: 1,
      flexBasis: "auto",
      flexDirection: "row",
      alignItems: "center",
      justifyContent: "center",
      gap: spacing.xs,
      minHeight: 40,
      paddingHorizontal: spacing.sm,
      borderRadius: radius.sm,
    },
    segmentLabel: { flexShrink: 1 },
    segmentActive: { backgroundColor: colors.brand },
    segmentPressed: { opacity: 0.7 },
    segmentText: { fontSize: 14, color: colors.inkMuted, fontWeight: "700" },
    segmentTextActive: { color: colors.onBrand },
    badge: {
      paddingHorizontal: 6,
      paddingVertical: 1,
      borderRadius: radius.pill,
      borderWidth: StyleSheet.hairlineWidth,
      borderColor: colors.warningBorder,
      backgroundColor: colors.warningSoft,
    },
    badgeText: { fontSize: 10, fontWeight: "800", color: colors.warning },
    note: {
      paddingHorizontal: spacing.md,
      paddingVertical: spacing.sm,
      borderRadius: radius.sm,
      borderStartWidth: 3,
      borderStartColor: colors.brand,
      backgroundColor: colors.brandSoft,
    },
    noteText: { ...typography.caption, color: colors.inkMuted },
  });
  return { colors, styles };
});
