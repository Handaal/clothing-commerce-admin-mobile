import { Redirect } from "expo-router";
import { useSession } from "../src/session/SessionProvider";
import { ShopSetupWizard } from "../src/onboarding/ShopSetupWizard";
import { canRunShopSetup } from "../src/onboarding/setup-steps";
import { LoadingBlock, Screen } from "../src/ui/components";
import { useI18n } from "../src/i18n";
export default function SetupRoute() {
  const { state, getTenantClient } = useSession();
  const { t } = useI18n();
  if (state.phase === "signed-out" || state.phase === "no-access") return <Redirect href="/" />;
  if (state.phase !== "ready")
    return (
      <Screen>
        <LoadingBlock variant="page" label={t("setup.loading")} />
      </Screen>
    );
  if (!canRunShopSetup(state.context)) return <Redirect href="/" />;
  return <ShopSetupWizard key={state.tenantId} client={getTenantClient(state.tenantId)} />;
}
