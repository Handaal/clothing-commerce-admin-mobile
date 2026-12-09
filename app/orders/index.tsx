import { Redirect, useLocalSearchParams, useRouter } from "expo-router";

import { goBackOrReplace } from "../../src/navigation/back";
import { OrdersListScreen, orderFilterFromParam } from "../../src/orders/OrdersListScreen";
import { useSession } from "../../src/session/SessionProvider";

// Route wrapper: keeps navigation concerns out of the screen component (which stays router-agnostic
// and directly unit-testable). Orders are only reachable from a fully resolved session.
// `?view=today` / `?view=to-ship` open the list behind the Home tiles.
export default function OrdersRoute() {
  const router = useRouter();
  const { state } = useSession();
  const { view } = useLocalSearchParams<{ view?: string }>();

  if (state.phase !== "ready") {
    return <Redirect href="/" />;
  }

  const initialFilter = orderFilterFromParam(view);
  return (
    <OrdersListScreen
      // A new `view` (another Home tile while this screen is mounted) starts on that list.
      key={initialFilter}
      tenantId={state.tenantId}
      context={state.context}
      initialFilter={initialFilter}
      onOpenOrder={(orderId) => router.push(`/orders/${orderId}`)}
      onBack={() => goBackOrReplace(router, "/")}
    />
  );
}
