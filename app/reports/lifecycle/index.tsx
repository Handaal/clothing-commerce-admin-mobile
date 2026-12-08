import { Redirect, useRouter } from "expo-router";

import { reportingCapabilities } from "../../../src/reporting/capabilities";
import { ProductLifecycleListScreen } from "../../../src/reporting/ProductLifecycleScreen";
import { useSession } from "../../../src/session/SessionProvider";

export default function ProductLifecycleListRoute() {
  const router = useRouter();
  const { state, getTenantClient } = useSession();
  if (state.phase !== "ready") return <Redirect href="/" />;
  return (
    <ProductLifecycleListScreen
      client={getTenantClient(state.tenantId)}
      canRead={reportingCapabilities(state.context).canRead}
      onOpen={(productId) => router.push(`/reports/lifecycle/${productId}`)}
      onBack={() => router.back()}
    />
  );
}
