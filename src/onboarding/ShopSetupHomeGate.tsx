import { useCallback, type ReactNode } from "react";
import { Redirect } from "expo-router";
import type { MeContextResponse, TenantCommerceClient } from "@shifted/clothing-commerce-sdk";
import { useI18n } from "../i18n";
import { LoadingBlock, Notice, PrimaryButton, ScrollScreen } from "../ui/components";
import { useAsync } from "../ui/useAsync";
import { canRunShopSetup } from "./setup-steps";
export function ShopSetupHomeGate({
  client,
  context,
  children,
}: {
  client: TenantCommerceClient;
  context: MeContextResponse;
  children: ReactNode;
}) {
  if (!canRunShopSetup(context) || typeof client.getShopSetup !== "function") return children;
  return <SetupStatusGate client={client}>{children}</SetupStatusGate>;
}
function SetupStatusGate({
  client,
  children,
}: {
  client: TenantCommerceClient;
  children: ReactNode;
}) {
  const { t } = useI18n();
  const producer = useCallback(() => client.getShopSetup(), [client]);
  const { state, reload } = useAsync(producer);
  if (state.status === "success")
    return state.data.completed ? children : <Redirect href="/setup" />;
  return (
    <ScrollScreen>
      {state.status === "error" ? (
        <>
          <Notice tone="danger" message={state.error.message} />
          <PrimaryButton label={t("common.retry")} onPress={reload} />
        </>
      ) : (
        <LoadingBlock variant="page" label={t("setup.loading")} />
      )}
    </ScrollScreen>
  );
}
