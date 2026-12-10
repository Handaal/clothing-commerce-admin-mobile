import { useCallback, useEffect, useRef, useState } from "react";
import { View } from "react-native";
import { useRouter } from "expo-router";
import type {
  SaveShopSetupStepRequest,
  ShopSetup,
  ShopSetupStepId,
  TenantCommerceClient,
} from "@shifted/clothing-commerce-sdk";

import { useI18n } from "../i18n";
import { secureIdempotencyKey } from "../inventory/idempotency";
import { useSession } from "../session/SessionProvider";
import {
  Body,
  Divider,
  FormSection,
  InfoRow,
  LoadingBlock,
  Notice,
  PrimaryButton,
  ScrollScreen,
  TextButton,
  Title,
} from "../ui/components";
import { AppIcon, type AppIconName } from "../ui/Icon";
import { SuccessMark } from "../ui/animated";
import { spacing } from "../ui/theme";
import { useAsync } from "../ui/useAsync";
import { useMutation } from "../ui/useMutation";
import { useTheme } from "../ui/useTheme";
import { SetupProgressLine, SetupStage } from "./SetupProgressLine";
import { BusinessStage, ShopStage, TillsStage } from "./SetupStages";
import { TeamStage } from "./TeamStage";
import { firstUnfinishedStage, savedStages, SETUP_STAGES } from "./setup-steps";

/** Continues the one-time setup. Every stage is saved on the server, so either app can pick it up. */
export function ShopSetupWizard({ client }: { client: TenantCommerceClient }) {
  const { t } = useI18n();
  const { colors } = useTheme();
  const router = useRouter();
  const session = useSession();
  const producer = useCallback(() => client.getShopSetup(), [client]);
  const read = useAsync(producer);
  const [snapshot, setSnapshot] = useState<ShopSetup | null>(null);
  const [selected, setSelected] = useState<ShopSetupStepId | null>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  const saveProducer = useCallback(
    (input: SaveShopSetupStepRequest, idempotencyKey: string) =>
      client.saveShopSetupStep({ ...input, idempotencyKey }),
    [client],
  );
  const finishProducer = useCallback(
    (_input: null, idempotencyKey: string) => client.completeShopSetup({ idempotencyKey }),
    [client],
  );
  const save = useMutation(saveProducer, secureIdempotencyKey, {
    onSuccess: (result) => {
      if (!alive.current) return;
      setSnapshot(result);
      setSelected(firstUnfinishedStage(result));
      save.reset();
    },
  });
  const finish = useMutation(finishProducer, secureIdempotencyKey, {
    onSuccess: (result) => {
      if (!alive.current) return;
      setSnapshot(result);
      finish.reset();
    },
  });

  const data = read.state.status === "success" ? (snapshot ?? read.state.data) : null;
  const active = selected ?? (data ? firstUnfinishedStage(data) : "business");
  // Which way the owner moved, so the next stage slides in from ahead (or back from behind).
  const activeIndex = SETUP_STAGES.indexOf(active);
  const [travel, setTravel] = useState({ index: activeIndex, forward: true });
  if (travel.index !== activeIndex)
    setTravel({ index: activeIndex, forward: activeIndex > travel.index });
  const busy = save.state.status === "submitting" || finish.state.status === "submitting";
  const error =
    save.state.status === "error"
      ? save.state.error
      : finish.state.status === "error"
        ? finish.state.error
        : null;
  const refresh = () => {
    save.reset();
    finish.reset();
    setSnapshot(null);
    setSelected(null);
    read.reload();
  };
  const openBusiness = () => {
    session.reload();
    router.replace("/");
  };

  const line = (
    <SetupProgressLine
      active={active}
      done={data ? (data.completed ? SETUP_STAGES : savedStages(data)) : []}
      onSelect={busy || error || data?.completed ? undefined : setSelected}
    />
  );

  if (!data)
    return (
      <ScrollScreen fixedHeader={line}>
        {read.state.status === "error" ? (
          <>
            <Notice tone="danger" message={read.state.error.message} />
            <PrimaryButton label={t("common.retry")} onPress={refresh} />
          </>
        ) : (
          <LoadingBlock variant="page" label={t("setup.loading")} />
        )}
      </ScrollScreen>
    );

  if (data.completed)
    return (
      <ScrollScreen fixedHeader={line}>
        <View style={{ alignItems: "center", padding: spacing.lg }}>
          <SuccessMark
            testID="setup-done-mark"
            color={colors.success}
            softColor={colors.successSoft}
            tickColor={colors.onBrand}
          />
        </View>
        <Title testID="setup-done">{t("setup.doneTitle")}</Title>
        <Body>{t("setup.doneBody")}</Body>
        <NextStep icon="package-variant-plus" text={t("setup.doneStock")} />
        <NextStep icon="cash-register" text={t("setup.donePos")} />
        <PrimaryButton label={t("setup.open")} onPress={openBusiness} testID="setup-open" />
      </ScrollScreen>
    );

  const stage = { data, onSave: save.submit };
  const index = SETUP_STAGES.indexOf(active);
  return (
    <ScrollScreen fixedHeader={line}>
      <SetupStage key={active} id={active} forward={travel.forward}>
        {busy ? (
          <LoadingBlock variant="page" label={t("setup.saving")} />
        ) : error ? (
          <>
            <Notice
              tone="danger"
              testID="setup-failed"
              message={error.status === 409 ? t("setup.conflict") : error.message}
            />
            {error.status === 409 ? (
              <PrimaryButton label={t("setup.refresh")} onPress={refresh} testID="setup-refresh" />
            ) : error.kind === "validation" ? (
              <PrimaryButton
                label={t("setup.edit")}
                testID="setup-edit"
                onPress={() => {
                  save.reset();
                  finish.reset();
                }}
              />
            ) : (
              <>
                <PrimaryButton
                  label={t("setup.retry")}
                  testID="setup-retry"
                  onPress={save.state.status === "error" ? save.retry : finish.retry}
                />
                <TextButton label={t("setup.refresh")} onPress={refresh} />
              </>
            )}
          </>
        ) : (
          <>
            {active === "business" ? <BusinessStage {...stage} /> : null}
            {active === "shop" ? <ShopStage {...stage} /> : null}
            {active === "tills" ? <TillsStage {...stage} /> : null}
            {active === "team" ? (
              <TeamStage
                data={data}
                client={client}
                onChanged={async () => {
                  try {
                    const latest = await client.getShopSetup();
                    if (alive.current) setSnapshot(latest);
                  } catch {
                    // The list refreshes on the next save or reload; the person was already added.
                  }
                }}
                onContinue={() => save.submit({ step: "team", expectedVersion: data.version })}
                onFixAccount={(membershipId) => router.push(`/staff/${membershipId}`)}
              />
            ) : null}
            {active === "review" ? (
              <ReviewStage
                data={data}
                onChange={setSelected}
                onFinish={() => finish.submit(null)}
              />
            ) : null}
            {index > 0 ? (
              <TextButton
                label={t("setup.back")}
                icon="arrow-left"
                testID="setup-back"
                onPress={() => setSelected(SETUP_STAGES[index - 1]!)}
              />
            ) : null}
            <Divider />
            <Body>{t("setup.savedHint")}</Body>
            <TextButton
              label={t("common.signOut")}
              icon="logout"
              onPress={() => void session.signOut()}
            />
          </>
        )}
      </SetupStage>
    </ScrollScreen>
  );
}

function NextStep({ icon, text }: { icon: AppIconName; text: string }) {
  return (
    <View style={{ flexDirection: "row", alignItems: "center", gap: spacing.md }}>
      <AppIcon name={icon} size={24} />
      <View style={{ flex: 1 }}>
        <Body>{text}</Body>
      </View>
    </View>
  );
}

function ReviewStage({
  data,
  onChange,
  onFinish,
}: {
  data: ShopSetup;
  onChange: (id: ShopSetupStepId) => void;
  onFinish: () => void;
}) {
  const { t, isRTL } = useI18n();
  const comma = isRTL ? "، " : ", ";
  const sections: {
    id: Exclude<ShopSetupStepId, "review">;
    icon: AppIconName;
    rows: [string, string][];
  }[] = [
    {
      id: "business",
      icon: "storefront-outline",
      rows: [
        [t("setup.businessName"), data.business.displayName],
        [t("setup.phone"), data.business.contactPhone || "—"],
        [t("setup.regionTitle"), t("setup.regionValue")],
      ],
    },
    {
      id: "shop",
      icon: "store-outline",
      rows: [
        [t("setup.shopName"), data.shop?.displayName ?? "—"],
        [t("setup.brandName"), data.brand?.displayName ?? "—"],
        [
          t("setup.address"),
          [data.shop?.addressLine1, data.shop?.city].filter(Boolean).join(comma) || "—",
        ],
        ...(data.warehouse
          ? [[t("setup.warehouseLabel"), data.warehouse.displayName] as [string, string]]
          : []),
      ],
    },
    {
      id: "tills",
      icon: "cash-register",
      rows: [
        [t("setup.tillsSection"), data.tills.map((till) => till.displayName).join(comma) || "—"],
        [
          t("setup.returnsLabel"),
          data.returns.enabled
            ? t("setup.returnsValue", { days: data.returns.windowDays ?? 0 })
            : t("setup.returnsOff"),
        ],
      ],
    },
    {
      id: "team",
      icon: "account-group",
      rows: data.accounts.map((account) => [
        account.displayName,
        t(account.isOwner ? "setup.owner" : `setup.role.${account.role}`),
      ]),
    },
  ];
  return (
    <>
      {sections.map((section) => (
        <FormSection
          key={section.id}
          title={t(`setup.stage.${section.id}`)}
          icon={section.icon}
          testID={`setup-review-${section.id}`}
        >
          {section.rows.map(([label, value], position) => (
            <InfoRow key={`${label}-${position}`} label={label} value={value} />
          ))}
          <TextButton
            label={t("setup.change")}
            icon="pencil-outline"
            onPress={() => onChange(section.id)}
            testID={`setup-change-${section.id}`}
          />
        </FormSection>
      ))}
      {!data.readyToFinish ? <Notice tone="warning" message={t("setup.missing")} /> : null}
      <Body>{t("setup.once")}</Body>
      <PrimaryButton
        label={t("setup.finish")}
        icon="check"
        disabled={!data.readyToFinish}
        onPress={onFinish}
        testID="setup-finish"
      />
    </>
  );
}
