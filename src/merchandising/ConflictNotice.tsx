import { useI18n } from "../i18n";
import { Notice, PrimaryButton } from "../ui/components";
import { conflictNames, type Conflict } from "./conflicts";

/**
 * Warning shown when an offer or sale would overlap one that is already running. The manager can
 * change the form (which clears it) or continue with `onProceed`.
 */
export function ConflictNotice({
  kind,
  conflicts,
  proceedLabel,
  onProceed,
  disabled,
  testID,
}: {
  kind: "offer" | "sale";
  conflicts: Conflict[];
  proceedLabel: string;
  onProceed: () => void;
  disabled?: boolean;
  testID?: string;
}) {
  const { t } = useI18n();
  if (conflicts.length === 0) return null;
  const names = conflictNames(conflicts, t("conflict.and"), (count) =>
    t("conflict.more", { count }),
  );
  const certain = conflicts.some((conflict) => conflict.certain);
  return (
    <Notice
      tone="warning"
      testID={testID}
      title={kind === "offer" ? t("conflict.offerTitle") : t("conflict.saleTitle")}
      message={
        kind === "offer"
          ? t("conflict.offerBody", { names })
          : certain
            ? t("conflict.saleBody", { names })
            : t("conflict.saleMaybeBody", { names })
      }
      action={
        <PrimaryButton
          label={proceedLabel}
          icon="alert-outline"
          variant="secondary"
          disabled={disabled}
          testID={testID ? `${testID}-proceed` : undefined}
          onPress={onProceed}
        />
      }
    />
  );
}

/** One-line toast copy pointing at the warning. */
export function conflictToast(kind: "offer" | "sale", t: ReturnType<typeof useI18n>["t"]) {
  return kind === "offer" ? t("conflict.offerToast") : t("conflict.saleToast");
}
