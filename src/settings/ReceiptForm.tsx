import type { ReceiptDesign } from "@shifted/clothing-commerce-sdk";
import { useState } from "react";
import { View } from "react-native";

import { useI18n } from "../i18n";
import {
  FormSection,
  Notice,
  PrimaryButton,
  SelectField,
  TextField,
  Toggle,
  useUnsavedChangesBar,
} from "../ui/components";
import { useToast } from "../ui/Toast";
import { describeSettingsError } from "./errors";
import type { ReceiptSettings, ReceiptSettingsDraft, SettingsOption } from "./model";
import { ReceiptPreview } from "./ReceiptPreview";

const NOTES = ["headerNote", "headerNoteAr", "footerNote", "footerNoteAr"] as const;
const TOGGLES = [
  "showLogo",
  "showBranch",
  "showAddress",
  "showPhone",
  "showTaxNumber",
  "showOrderNumber",
  "showDateTime",
  "showCashier",
  "showCustomer",
  "showItemDetails",
  "showSku",
  "showBarcode",
] as const satisfies readonly (keyof ReceiptDesign)[];

function toDraft(value: ReceiptSettings): ReceiptSettingsDraft {
  const { design } = value;
  return {
    taxIdentifier: value.taxIdentifier,
    // A branch footer from before receipts could be designed shows up as the bottom line.
    design:
      !design.footerNote && !design.footerNoteAr && value.branchFooter
        ? { ...design, footerNote: value.branchFooter.slice(0, 300) }
        : design,
  };
}

/** The receipt every till prints: its lines, what appears on it, and a live preview. */
export function ReceiptForm({
  value,
  branchOptions = [],
  onBranchChange,
  onSave,
}: {
  value: ReceiptSettings;
  branchOptions?: SettingsOption[];
  /** Loads another branch's details for the preview only; the design is the same for every branch. */
  onBranchChange?: (branchId: string) => Promise<ReceiptSettings>;
  onSave: (draft: ReceiptSettingsDraft) => Promise<ReceiptSettings>;
}) {
  const { t } = useI18n();
  const toast = useToast();
  const [branch, setBranch] = useState(value);
  const [saved, setSaved] = useState(() => toDraft(value));
  const [draft, setDraft] = useState(saved);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<unknown>(null);
  const { design } = draft;
  const dirty = JSON.stringify(draft) !== JSON.stringify(saved);
  const setDesign = (patch: Partial<ReceiptDesign>) =>
    setDraft((current) => ({ ...current, design: { ...current.design, ...patch } }));

  const save = async () => {
    setBusy(true);
    setError(null);
    try {
      const next = toDraft({ ...(await onSave(draft)), branchFooter: "" });
      setSaved(next);
      setDraft(next);
      toast.success(t("receipt.saved"));
    } catch (failure) {
      setError(failure);
    } finally {
      setBusy(false);
    }
  };
  const failure = error ? describeSettingsError(error) : null;

  useUnsavedChangesBar({
    dirty,
    saving: busy,
    message: t("common.unsavedChanges"),
    saveLabel: t("receipt.save"),
    onSave: () => void save(),
  });

  return (
    <View style={{ gap: 16 }}>
      <FormSection title={t("receipt.preview")} icon="receipt-text-outline">
        {branchOptions.length > 1 && onBranchChange ? (
          <SelectField
            label={t("receipt.previewBranch")}
            options={branchOptions.map((option) => ({ value: option.id, label: option.label }))}
            selected={branch.branchId}
            onSelect={(branchId) => void onBranchChange(branchId).then(setBranch, setError)}
            testIDPrefix="receipt-branch"
          />
        ) : null}
        <ReceiptPreview design={design} settings={branch} taxIdentifier={draft.taxIdentifier} />
      </FormSection>
      <FormSection
        title={t("receipt.lines")}
        description={t("receipt.linesHint")}
        icon="pencil-outline"
        testID="receipt-lines"
      >
        {NOTES.map((key) => (
          <TextField
            key={key}
            label={t(`receipt.${key}`)}
            value={design[key]}
            onChangeText={(next) => setDesign({ [key]: next.slice(0, 300) })}
            testID={`receipt-${key}`}
            multiline
          />
        ))}
        <TextField
          label={t("receipt.taxNumber")}
          value={draft.taxIdentifier}
          onChangeText={(taxIdentifier) =>
            setDraft({ ...draft, taxIdentifier: taxIdentifier.slice(0, 100) })
          }
          testID="receipt-tax-id"
        />
      </FormSection>
      <FormSection title={t("receipt.content")} icon="format-list-checks">
        {TOGGLES.map((key) => (
          <Toggle
            key={key}
            label={t(`receipt.${key}`)}
            value={design[key]}
            onValueChange={(next) => setDesign({ [key]: next })}
            testID={`receipt-${key}`}
          />
        ))}
      </FormSection>
      <FormSection title={t("receipt.printing")} icon="printer-outline">
        <Toggle
          label={t("receipt.printOnSale")}
          description={t("receipt.printerNote")}
          value={design.printOnSale}
          onValueChange={(printOnSale) => setDesign({ printOnSale })}
          testID="receipt-printOnSale"
        />
      </FormSection>
      {failure ? (
        <Notice
          tone="danger"
          title={failure.heading}
          message={failure.message}
          testID={`settings-save-error-${failure.kind}`}
        />
      ) : null}
      <PrimaryButton
        label={t("receipt.save")}
        testID="save-receipt"
        disabled={!dirty || busy}
        onPress={() => void save()}
      />
    </View>
  );
}
