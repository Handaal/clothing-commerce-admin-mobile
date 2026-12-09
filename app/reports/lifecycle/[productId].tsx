import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { reportingCapabilities } from "../../../src/reporting/capabilities";
import { ProductLifecycleDetailScreen } from "../../../src/reporting/ProductLifecycleScreen";
import { useSession } from "../../../src/session/SessionProvider";

export default function ProductLifecycleDetailRoute() {
  const router = useRouter();
  const { productId } = useLocalSearchParams<{ productId: string }>();
  const { state, getTenantClient } = useSession();
  if (state.phase !== "ready") return <Redirect href="/" />;
  if (!productId) return <Redirect href="/reports/lifecycle" />;
  return (
    <ProductLifecycleDetailScreen
      client={getTenantClient(state.tenantId)}
      canRead={reportingCapabilities(state.context).canRead}
      productId={productId}
      onBack={() => router.back()}
    />
  );
}
