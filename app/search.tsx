import { Redirect, useRouter } from "expo-router";

import { goBackOrReplace } from "../src/navigation/back";
import { GlobalSearchScreen } from "../src/search/GlobalSearchScreen";
import { useSession } from "../src/session/SessionProvider";

export default function SearchRoute() {
  const router = useRouter();
  const { state, getTenantClient } = useSession();

  if (state.phase !== "ready") {
    return <Redirect href="/" />;
  }

  return (
    <GlobalSearchScreen
      client={getTenantClient(state.tenantId)}
      context={state.context}
      onOpenOrder={(orderId) => router.push(`/orders/${orderId}`)}
      onOpenProduct={(productId) => router.push(`/products/${productId}`)}
      onOpenCustomer={(customerId) => router.push(`/customers/${customerId}`)}
      onBack={() => goBackOrReplace(router, "/")}
    />
  );
}
