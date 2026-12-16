import type { LicenseStatus } from "@shifted/clothing-commerce-sdk";
import { useCallback } from "react";
import { Text } from "react-native";

import { useI18n } from "../i18n";
import { formatDate } from "../i18n/format-date";
import { useSession } from "../session/SessionProvider";
import { Body, InfoRow, Notice, PrimaryButton, Screen, Title } from "../ui/components";
import { useAsync } from "../ui/useAsync";

/**
 * Licensing on Admin Mobile (SDK 0.72; per till since SDK 0.82, ADR-048). Keys are entered on each till's POS
 * (or, once, in this app's first setup step); here the owner sees whether the shop is activated (any till has
 * a good key), until when, and a notice near the end date. Phones never need a key of their own.
 */
function useLicenceStatus() {
  const { getLicenseStatus } = useSession();
  const produce = useCallback(() => getLicenseStatus(), [getLicenseStatus]);
  return useAsync<LicenseStatus>(produce);
}

/** The machine code to send to Shifted, selectable so it can be copied. */
export function MachineCodeRow() {
  const { t } = useI18n();
  const licence = useLicenceStatus();
  const code = licence.state.status === "success" ? licence.state.data.machineCode : "…";
  // ADR-048: the code belongs to a till; before any till has a key there is none to show here.
  if (code === "") return <Body>{t("licence.machineHint")}</Body>;
  return (
    <>
      <Body>{t("licence.machineCode")}</Body>
      <Text
        selectable
        testID="licence-machine-code"
        style={{ fontFamily: "monospace", fontSize: 20, letterSpacing: 1, fontWeight: "700" }}
      >
        {code}
      </Text>
      <Body>{t("licence.machineHint")}</Body>
    </>
  );
}

/** Signed out on a shop with no valid key (for example after moving to a new computer). */
export function NotActivatedScreen({
  status,
  onRetry,
}: {
  status: LicenseStatus;
  onRetry: () => void;
}) {
  const { t } = useI18n();
  return (
    <Screen>
      <Title>{t("licence.gateTitle")}</Title>
      <Body>{t("licence.gateBody")}</Body>
      {status.machineCode ? (
        <InfoRow
          label={t("licence.machineCode")}
          value={status.machineCode}
          testID="licence-gate-code"
        />
      ) : null}
      <PrimaryButton
        label={t("licence.check")}
        icon="refresh"
        testID="licence-retry"
        onPress={onRetry}
      />
    </Screen>
  );
}

/** Amber in the last 7 days before the end date, red once ended (the shop is then read-only). */
export function LicenceNotice() {
  const { t } = useI18n();
  const licence = useLicenceStatus();
  if (licence.state.status !== "success") return null;
  const status = licence.state.data;
  if (!status.activated || (!status.expired && !status.renewSoon)) return null;
  return (
    <Notice
      testID="licence-notice"
      tone={status.expired ? "danger" : "warning"}
      title={
        status.expired
          ? t("licence.endedTitle")
          : t("licence.soonTitle", { days: status.daysLeft ?? 0 })
      }
      message={
        status.expired
          ? t("licence.endedBody")
          : t("licence.soonBody", { date: formatDate(status.expiresAt ?? "") })
      }
    />
  );
}

/** Settings: who the shop is licensed to and until when. */
export function LicenceRows() {
  const { t } = useI18n();
  const licence = useLicenceStatus();
  if (licence.state.status !== "success") return null;
  const status = licence.state.data;
  return (
    <>
      <InfoRow
        label={t("licence.title")}
        value={
          !status.activated
            ? t("licence.notActivated")
            : status.expired
              ? t("licence.endedOn", { date: formatDate(status.expiresAt ?? "") })
              : status.expiresAt
                ? t("licence.endsOn", { date: formatDate(status.expiresAt ?? "") })
                : t("licence.noEnd")
        }
        testID="licence-status"
      />
      {status.licensedTo ? (
        <InfoRow label={t("licence.licensedToLabel")} value={status.licensedTo} />
      ) : null}
      {status.machineCode ? (
        <InfoRow label={t("licence.machineCode")} value={status.machineCode} />
      ) : null}
    </>
  );
}
